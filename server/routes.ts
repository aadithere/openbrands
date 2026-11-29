import { Router, type Request } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { db } from './context.js';
import { nowIso, parseJson } from './db/store.js';
import { env } from './env.js';
import { clearSessionCookie, createSession, currentUser, ensureLocalOwner, requireMembership, requireUser, revokeSession, setSessionCookie } from './auth.js';
import { HttpError, NotFoundError } from './lib/errors.js';
import { createWorkspace, getWorkspaceRow, listWorkspacesForUser, parseSettings, setAutomationPaused, updateWorkspace } from './workspaces/service.js';
import { createProject, getProject, listProjects, serializeProject } from './projects/service.js';
import { submitCommand, serializeWorkflow } from './orchestrator/commands.js';
import { cancelTask, createTask, listTasks, refreshWorkflow, resumeTaskAfterApproval, serializeTask } from './queue.js';
import { runOnce } from './orchestrator/runner.js';
import { decideApproval, getApproval, listApprovals, serializeApproval } from './approvals/service.js';
import { executeApproval } from './actions/executor.js';
import { agentRegistry, getAgentDefinition } from './agents/registry.js';
import { checkIntegration } from './integrations/health.js';
import { connectLocalRuntimes } from './integrations/autodetect.js';
import { importNotionPage } from './integrations/notion.js';
import {
  disconnectIntegration,
  integrationRows,
  parseIntegration,
  saveIntegrationCredentials,
  workspaceCredentials,
} from './integrations/credentials.js';
import { providerSummary, providerBudget, routeModel, type ModelProvider } from './models/router.js';
import { createLead, getLead, listLeads, pipelineCounts, serializeLead, updateLead } from './leads/service.js';
import { addSuppression, isSuppressed, listSuppression, normalizeAddress } from './outreach/suppression.js';
import { artifactPathFor, listArtifacts, projectRoot, serializeArtifact } from './artifacts.js';
import { audit, listAudit, listEvents } from './audit.js';
import { createApproval } from './approvals/service.js';
import { usageSummary } from './usage.js';
import { createPairingCode, listWorkers, pairWorker, authenticateWorker, claimJob, completeJob, revokeWorker, workerJobSummary, enqueueJob } from './workers/service.js';
import { createAuthorisation, listAuthorisations, listFindings, runPassiveChecks } from './security/service.js';
import {
  commandCreateSchema,
  integrationCredentialSchema,
  leadCreateSchema,
  leadUpdateSchema,
  outreachDraftSchema,
  projectCreateSchema,
  questionnaireCreateSchema,
  questionnaireResponseSchema,
  securityAuthorisationSchema,
  securityScanSchema,
  suppressionSchema,
  taskCreateSchema,
  videoReviewSchema,
  workerPairSchema,
  workerResultSchema,
  workspaceCreateSchema,
  workspaceUpdateSchema,
  approvalDecisionSchema,
  approvalExecuteSchema,
} from '../shared/schemas.js';

export const api = Router();

function ws(req: Request, minimum: 'viewer' | 'member' | 'admin' | 'owner' = 'viewer') {
  const user = requireUser(req);
  const workspaceId = String(req.params.workspaceId);
  requireMembership(user.id, workspaceId, minimum);
  const workspace = getWorkspaceRow(workspaceId);
  if (!workspace) throw new NotFoundError('Workspace not found.');
  return { user, workspaceId, workspace };
}

function isLoopback(req: Request): boolean {
  const address = req.socket.remoteAddress ?? '';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
}

/* ------------------------------------------------------------------------ auth */
api.post('/auth/local', (req, res) => {
  if (!env.localMode) throw new HttpError(403, 'Local sessions are disabled on this deployment.', 'local_mode_disabled');
  if (!isLoopback(req)) throw new HttpError(403, 'Local owner sessions are only available from this computer.', 'loopback_required');
  const owner = ensureLocalOwner();
  const session = createSession(owner.id);
  setSessionCookie(res, session.token, session.expiresAt);
  res.json({ user: owner, expiresAt: session.expiresAt, localMode: true });
});

api.post('/auth/logout', (req, res) => {
  revokeSession(req);
  clearSessionCookie(res);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in', code: 'unauthenticated' });
  return res.json({ user, localMode: user.source === 'local' });
});

/* ---------------------------------------------------------------------- health */
api.get('/health', async (_req, res) => {
  const counts = db().get<{ workspaces: number; tasks: number; approvals: number }>(
    'SELECT (SELECT COUNT(*) FROM workspaces) AS workspaces, (SELECT COUNT(*) FROM tasks) AS tasks, (SELECT COUNT(*) FROM approvals) AS approvals',
  );
  res.json({
    ok: true,
    service: 'openbrands-api',
    version: '0.3.0',
    database: 'sqlite',
    localMode: env.localMode,
    runnerEnabled: env.runnerEnabled,
    workspaces: counts?.workspaces ?? 0,
    tasks: counts?.tasks ?? 0,
    approvals: counts?.approvals ?? 0,
    providers: {
      openai: Boolean(env.nodeEnv && process.env.OPENAI_API_KEY),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
      gemini: Boolean(process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      nvidia: Boolean(process.env.NVIDIA_API_KEY || process.env.NVIDIA_NIM_API_KEY),
      ollama: true,
      apollo: Boolean(process.env.APOLLO_API_KEY),
      email: Boolean(process.env.RESEND_API_KEY),
    },
  });
});

/* ------------------------------------------------------------------ workspaces */
api.get('/workspaces', (req, res) => {
  const user = requireUser(req);
  res.json({ items: listWorkspacesForUser(user.id).map((row) => ({ ...row, settings: parseSettings(row.settings) })) });
});

api.post('/workspaces', async (req, res) => {
  const user = requireUser(req);
  const input = workspaceCreateSchema.parse(req.body);
  const row = createWorkspace({
    ownerId: user.id,
    name: input.name,
    mode: input.mode,
    entryPath: input.entryPath,
    niche: input.niche,
    website: input.website,
    themeId: input.themeId,
  });
  // A local runtime that is already running should be usable in a new workspace
  // right away; a missing daemon must never block creation.
  try {
    await connectLocalRuntimes(row.id);
  } catch {
    /* Local daemon unavailable: the workspace still gets created. */
  }
  res.status(201).json({ workspace: { ...row, settings: parseSettings(row.settings) } });
});

api.get('/workspaces/:workspaceId', (req, res) => {
  const { workspace } = ws(req);
  res.json({ workspace: { ...workspace, settings: parseSettings(workspace.settings) } });
});

api.patch('/workspaces/:workspaceId', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  const input = workspaceUpdateSchema.parse(req.body);
  const updated = updateWorkspace(workspaceId, {
    name: input.name,
    niche: input.niche,
    website: input.website,
    theme_id: input.themeId,
  }, user.id);
  res.json({ workspace: { ...updated, settings: parseSettings(updated.settings) } });
});

api.post('/workspaces/:workspaceId/automation', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  const { paused } = z.object({ paused: z.boolean() }).parse(req.body);
  const settings = setAutomationPaused(workspaceId, paused, user.id);
  res.json({ settings });
});

api.post('/workspaces/:workspaceId/models/budget', (req, res) => {
  const { workspace, workspaceId } = ws(req, 'admin');
  const { monthlyBudgetUsd } = z.object({ monthlyBudgetUsd: z.number().min(0).max(1000) }).parse(req.body);
  const settings = { ...parseSettings(workspace.settings), monthly_budget_usd: monthlyBudgetUsd };
  db().run('UPDATE workspaces SET settings = ?, updated_at = ? WHERE id = ?', JSON.stringify(settings), nowIso(), workspaceId);
  res.json({ settings, budget: providerBudget(workspaceId) });
});

api.get('/workspaces/:workspaceId/summary', (req, res) => {
  const { workspaceId, workspace } = ws(req);
  const taskCounts = db().all<{ status: string; count: number }>('SELECT status, COUNT(*) AS count FROM tasks WHERE workspace_id = ? GROUP BY status', workspaceId);
  const approvalCount = db().get<{ count: number }>("SELECT COUNT(*) AS count FROM approvals WHERE workspace_id = ? AND status = 'pending'", workspaceId);
  const projectCount = db().get<{ count: number }>('SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ?', workspaceId);
  const artifactCount = db().get<{ count: number }>('SELECT COUNT(*) AS count FROM artifacts WHERE workspace_id = ?', workspaceId);
  const contentCount = db().get<{ count: number }>("SELECT COUNT(*) AS count FROM content_items WHERE workspace_id = ? AND status = 'idea'", workspaceId);
  const workers = listWorkers(workspaceId);
  res.json({
    workspace: { ...workspace, settings: parseSettings(workspace.settings) },
    counts: {
      tasks: Object.fromEntries(taskCounts.map((row) => [row.status, Number(row.count)])),
      pendingApprovals: Number(approvalCount?.count ?? 0),
      projects: Number(projectCount?.count ?? 0),
      artifacts: Number(artifactCount?.count ?? 0),
      draftContent: Number(contentCount?.count ?? 0),
      workersOnline: workers.filter((worker) => worker.online).length,
    },
    pipeline: pipelineCounts(workspaceId),
    usage: usageSummary(workspaceId),
    models: providerSummary(workspaceId),
    workers,
    recentTasks: listTasks(workspaceId, 6).map(serializeTask),
    recentApprovals: listApprovals(workspaceId, 'pending').slice(0, 5),
    integrations: integrationRows(workspaceId).map((row) => parseIntegration(row, row.provider)),
  });
});

/* -------------------------------------------------------------------- projects */
api.get('/workspaces/:workspaceId/projects', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listProjects(workspaceId).map(serializeProject) });
});

api.post('/workspaces/:workspaceId/projects', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = projectCreateSchema.parse(req.body);
  const project = createProject({
    workspaceId,
    name: input.name,
    description: input.description,
    type: input.type,
    themeId: input.themeId ?? null,
    deadline: input.deadline ?? null,
  });
  res.status(201).json({ project: serializeProject(project) });
});

api.get('/workspaces/:workspaceId/projects/:projectId', (req, res) => {
  const { workspaceId } = ws(req);
  const project = getProject(workspaceId, String(req.params.projectId));
  if (!project) throw new NotFoundError('Project not found.');
  res.json({ project: serializeProject(project), artifacts: listArtifacts(workspaceId, project.id).map(serializeArtifact) });
});

api.get('/workspaces/:workspaceId/projects/:projectId/site', (req, res) => {
  const { workspaceId } = ws(req);
  const project = getProject(workspaceId, String(req.params.projectId));
  if (!project) throw new NotFoundError('Project not found.');
  const filePath = path.join(projectRoot(workspaceId, project.id), 'site', 'index.html');
  if (!fs.existsSync(filePath)) throw new NotFoundError('No generated site exists for this project yet.');
  res.type('html').send(fs.readFileSync(filePath));
});

api.get('/workspaces/:workspaceId/projects/:projectId/site/:file', (req, res) => {
  const { workspaceId } = ws(req);
  const project = getProject(workspaceId, String(req.params.projectId));
  if (!project) throw new NotFoundError('Project not found.');
  const file = String(req.params.file);
  if (!/^[A-Za-z0-9._-]+$/.test(file)) throw new HttpError(400, 'Invalid file name.', 'invalid_file');
  const root = path.join(projectRoot(workspaceId, project.id), 'site');
  const target = path.resolve(root, file);
  if (!target.startsWith(path.resolve(root) + path.sep)) throw new HttpError(403, 'Path escapes the site sandbox.', 'path_escape');
  if (!fs.existsSync(target)) throw new NotFoundError('File not found.');
  const ext = path.extname(file);
  const type = ext === '.css' ? 'text/css' : ext === '.js' ? 'text/javascript' : ext === '.html' ? 'text/html' : 'text/plain';
  res.type(type).send(fs.readFileSync(target));
});

/* ---------------------------------------------------------- commands/workflows */
api.post('/workspaces/:workspaceId/commands', async (req, res) => {
  const { user, workspace, workspaceId } = ws(req, 'member');
  const input = commandCreateSchema.parse(req.body);
  const settings = parseSettings(workspace.settings);
  if (settings.automation_paused) throw new HttpError(423, 'Automation is paused. Resume it before submitting new work.', 'automation_paused');
  const workflow = await submitCommand({
    workspace,
    userId: user.id,
    message: input.message,
    projectId: input.projectId,
    projectName: input.projectName,
    themeId: input.themeId,
  });
  res.status(202).json({ workflow, workspaceId });
});

api.get('/workspaces/:workspaceId/tasks', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listTasks(workspaceId, 200).map(serializeTask) });
});

api.post('/workspaces/:workspaceId/tasks', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = taskCreateSchema.parse(req.body);
  const task = createTask({
    workspaceId,
    title: input.title,
    description: input.description,
    agentKey: input.assignedAgent,
    projectId: input.projectId ?? null,
    priority: input.priority,
  });
  res.status(201).json({ task: serializeTask(task) });
});

api.post('/workspaces/:workspaceId/tasks/:taskId/cancel', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  cancelTask(workspaceId, String(req.params.taskId), user.id);
  res.json({ ok: true });
});

api.get('/workspaces/:workspaceId/workflows', (req, res) => {
  const { workspaceId } = ws(req);
  const rows = db().all<Record<string, unknown>>('SELECT * FROM workflow_runs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50', workspaceId);
  res.json({ items: rows.map((row) => serializeWorkflow(row)) });
});

api.get('/workspaces/:workspaceId/workflows/:runId', (req, res) => {
  const { workspaceId } = ws(req);
  const row = db().get<Record<string, unknown>>('SELECT * FROM workflow_runs WHERE workspace_id = ? AND id = ?', workspaceId, String(req.params.runId));
  if (!row) throw new NotFoundError('Workflow run not found.');
  res.json({ workflow: serializeWorkflow(row) });
});

api.post('/workspaces/:workspaceId/workflows/:runId/:action', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const runId = String(req.params.runId);
  const action = String(req.params.action);
  if (!['pause', 'resume', 'cancel'].includes(action)) throw new HttpError(400, 'Unknown workflow action.', 'invalid_action');
  const row = db().get<Record<string, unknown>>('SELECT * FROM workflow_runs WHERE workspace_id = ? AND id = ?', workspaceId, runId);
  if (!row) throw new NotFoundError('Workflow not found.');
  if (action === 'pause') {
    db().run("UPDATE workflow_runs SET paused = 1, status = 'paused', updated_at = ? WHERE id = ?", nowIso(), runId);
  } else if (action === 'resume') {
    db().run("UPDATE workflow_runs SET paused = 0, status = 'running', updated_at = ? WHERE id = ?", nowIso(), runId);
    void runOnce();
  } else {
    db().run("UPDATE workflow_runs SET status = 'cancelled', paused = 1, updated_at = ? WHERE id = ?", nowIso(), runId);
    db().run("UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE workflow_run_id = ? AND status IN ('queued','pending','running')", nowIso(), runId);
  }
  refreshWorkflow(runId);
  res.json({ workflow: serializeWorkflow(db().get<Record<string, unknown>>('SELECT * FROM workflow_runs WHERE id = ?', runId)!) });
});

/* -------------------------------------------------------------------- agents */
api.get('/workspaces/:workspaceId/agents', (req, res) => {
  const { workspaceId } = ws(req);
  const runs = db().all<Record<string, unknown>>('SELECT * FROM agent_runs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 40', workspaceId);
  res.json({
    agents: agentRegistry,
    runs: runs.map((row) => ({
      id: row.id,
      agentKey: row.agent_key,
      status: row.status,
      taskId: row.task_id,
      provider: row.provider,
      model: row.model,
      output: parseJson<Record<string, unknown>>(String(row.output ?? '{}'), {}),
      error: row.error,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      createdAt: row.created_at,
    })),
    toolCalls: db().all<Record<string, unknown>>('SELECT id, tool_name, risk, error, duration_ms, created_at FROM tool_calls WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 30', workspaceId),
  });
});

api.get('/workspaces/:workspaceId/agents/:agentKey', (req, res) => {
  const { workspaceId } = ws(req);
  const definition = getAgentDefinition(String(req.params.agentKey));
  if (!definition) throw new NotFoundError('Agent not found.');
  const runs = db().all<Record<string, unknown>>('SELECT * FROM agent_runs WHERE workspace_id = ? AND agent_key = ? ORDER BY created_at DESC LIMIT 20', workspaceId, definition.key);
  res.json({ agent: definition, runs });
});

/* ----------------------------------------------------------------- approvals */
api.get('/workspaces/:workspaceId/approvals', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listApprovals(workspaceId, typeof req.query.status === 'string' ? req.query.status : undefined) });
});

api.post('/workspaces/:workspaceId/approvals/:approvalId/decision', (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const input = approvalDecisionSchema.parse(req.body);
  const approval = decideApproval({
    workspaceId,
    approvalId: String(req.params.approvalId),
    userId: user.id,
    decision: input.decision,
    note: input.note,
  });
  resumeTaskAfterApproval(String(req.params.approvalId), input.decision === 'approve');
  if (input.decision === 'approve') void runOnce();
  res.json({ approval });
});

api.post('/workspaces/:workspaceId/approvals/:approvalId/execute', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const input = approvalExecuteSchema.parse(req.body ?? {});
  const result = await executeApproval({
    workspaceId,
    approvalId: String(req.params.approvalId),
    userId: user.id,
    idempotencyKey: input.idempotencyKey,
  });
  const status = result.status === 'succeeded' ? 200 : result.status === 'blocked' ? 409 : 502;
  res.status(status).json({ result, approval: serializeApproval(getApproval(workspaceId, String(req.params.approvalId))) });
});

/* --------------------------------------------------------------- integrations */
api.get('/workspaces/:workspaceId/integrations', (req, res) => {
  const { workspaceId } = ws(req);
  const rows = integrationRows(workspaceId);
  const providers = [
    'openai',
    'anthropic',
    'gemini',
    'ollama',
    'openrouter',
    'nvidia',
    'claude_code',
    'codex',
    'notion',
    'apollo',
    'meta',
    'instagram',
    'whatsapp',
    'resend',
    'supabase',
  ] as const;
  res.json({
    items: providers.map((provider) => ({
      ...parseIntegration(rows.find((row) => row.provider === provider), provider),
      configured: Boolean(workspaceCredentials(workspaceId, provider)),
    })),
    models: providerSummary(workspaceId),
  });
});

api.post('/workspaces/:workspaceId/integrations', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const input = integrationCredentialSchema.parse(req.body);
  saveIntegrationCredentials({
    workspaceId,
    provider: input.provider,
    accountLabel: input.accountLabel,
    credentials: input.credentials,
  });
  const health = await checkIntegration(workspaceId, input.provider);
  audit(workspaceId, { type: 'user', id: user.id }, 'integration.credentials_saved', 'integration', input.provider, { state: health.state });
  res.json({ integration: health });
});

api.post('/workspaces/:workspaceId/models/test', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const body = (req.body ?? {}) as { prompt?: unknown; provider?: unknown };
  const prompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim().slice(0, 2000) : 'Reply with the single word: ok.';
  const result = await routeModel({
    workspaceId,
    prompt,
    // A connection test needs a few tokens, not a paragraph: large local models
    // generate slowly and a long reply makes the check look hung.
    maxTokens: 16,
    preferredProvider: typeof body.provider === 'string' ? (body.provider as ModelProvider) : undefined,
  });
  audit(workspaceId, { type: 'user', id: user.id }, 'model.test_call', 'model', result.provider, { model: result.model });
  res.json({ result });
});

api.post('/workspaces/:workspaceId/integrations/notion/import', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const credentials = workspaceCredentials(workspaceId, 'notion');
  if (!credentials?.token) {
    throw new HttpError(412, 'Connect Notion first: save an integration token in Integrations.', 'notion_not_connected');
  }
  const target = typeof req.body?.page === 'string' ? req.body.page : '';
  if (!target.trim()) {
    throw new HttpError(400, 'Give a Notion page URL or id to import.', 'missing_notion_page');
  }
  const imported = await importNotionPage({ workspaceId, token: credentials.token, target });
  audit(workspaceId, { type: 'user', id: user.id }, 'notion.page_imported', 'artifact', imported.artifactId, { url: imported.url });
  res.status(201).json({ import: imported });
});

api.post('/workspaces/:workspaceId/integrations/local/scan', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const scan = await connectLocalRuntimes(workspaceId);
  audit(workspaceId, { type: 'user', id: user.id }, 'integration.local_scan', 'integration', 'ollama', {
    connected: scan.connected,
    models: scan.ollama.models.length,
  });
  res.json({ scan });
});

api.post('/workspaces/:workspaceId/integrations/:provider/check', async (req, res) => {
  const { workspaceId } = ws(req, 'admin');
  const provider = integrationCredentialSchema.shape.provider.parse(String(req.params.provider));
  const health = await checkIntegration(workspaceId, provider);
  res.json({ integration: health });
});

api.delete('/workspaces/:workspaceId/integrations/:provider', (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const provider = integrationCredentialSchema.shape.provider.parse(String(req.params.provider));
  disconnectIntegration(workspaceId, provider);
  audit(workspaceId, { type: 'user', id: user.id }, 'integration.disconnected', 'integration', provider, {});
  res.json({ ok: true });
});

/* ------------------------------------------------------------- leads & outreach */
api.get('/workspaces/:workspaceId/leads', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listLeads(workspaceId).map(serializeLead), pipeline: pipelineCounts(workspaceId) });
});

api.post('/workspaces/:workspaceId/leads', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = leadCreateSchema.parse(req.body);
  const result = createLead(workspaceId, input, 'manual');
  res.status(result.created ? 201 : 200).json({ lead: serializeLead(result.lead), created: result.created });
});

api.patch('/workspaces/:workspaceId/leads/:leadId', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  const input = leadUpdateSchema.parse(req.body);
  const lead = updateLead(workspaceId, String(req.params.leadId), input, user.id);
  if (!lead) throw new NotFoundError('Lead not found.');
  res.json({ lead: serializeLead(lead) });
});

api.get('/workspaces/:workspaceId/suppression', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listSuppression(workspaceId) });
});

api.post('/workspaces/:workspaceId/suppression', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  const input = suppressionSchema.parse(req.body);
  const entry = addSuppression({ workspaceId, channel: input.channel, address: input.address, reason: input.reason, actorId: user.id });
  audit(workspaceId, { type: 'user', id: user.id }, 'outreach.suppressed', 'suppression', entry.id, { address: entry.address });
  res.status(201).json({ entry });
});

api.get('/workspaces/:workspaceId/outreach-drafts', (req, res) => {
  const { workspaceId } = ws(req);
  const rows = db().all<Record<string, unknown>>('SELECT * FROM outreach_drafts WHERE workspace_id = ? ORDER BY created_at DESC', workspaceId);
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      channel: row.channel,
      subject: row.subject,
      body: row.body,
      status: row.status,
      approvalId: row.approval_id,
      createdAt: row.created_at,
    })),
  });
});

api.post('/workspaces/:workspaceId/outreach-drafts', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = outreachDraftSchema.parse(req.body);
  const lead = getLead(workspaceId, input.leadId);
  if (!lead) throw new NotFoundError('Lead not found.');
  if (lead.opted_out) throw new HttpError(409, 'This lead has opted out. Drafts are blocked.', 'lead_suppressed');
  if (isSuppressed(workspaceId, input.channel, input.channel === 'email' ? (lead.email || '') : (lead.email || ''))) {
    throw new HttpError(409, 'The contact is on the suppression list.', 'suppressed');
  }
  const id = crypto.randomUUID();
  const timestamp = nowIso();
  db().run(
    `INSERT INTO outreach_drafts (id, workspace_id, lead_id, channel, subject, body, status, permission_basis, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
    id,
    workspaceId,
    input.leadId,
    input.channel,
    input.subject,
    input.body,
    input.permissionBasis,
    timestamp,
    timestamp,
  );
  db().run("UPDATE leads SET stage = 'draft_ready', updated_at = ? WHERE id = ?", timestamp, input.leadId);
  audit(workspaceId, { type: 'user' }, 'outreach.draft_created', 'outreach_draft', id, { leadId: input.leadId, channel: input.channel });
  res.status(201).json({ draftId: id });
});

api.post('/workspaces/:workspaceId/outreach-drafts/:draftId/request-approval', (req, res) => {
  const { workspaceId } = ws(req, 'admin');
  const draftId = String(req.params.draftId);
  const draft = db().get<Record<string, unknown>>('SELECT * FROM outreach_drafts WHERE workspace_id = ? AND id = ?', workspaceId, draftId);
  if (!draft) throw new NotFoundError('Draft not found.');
  const lead = draft.lead_id ? getLead(workspaceId, String(draft.lead_id)) : undefined;
  if (!lead) throw new NotFoundError('Lead not found.');
  const to = lead.email;
  if (!to) throw new HttpError(400, 'This lead has no email address recorded.', 'missing_recipient');
  if (isSuppressed(workspaceId, String(draft.channel) as 'email', to)) throw new HttpError(409, 'Recipient is suppressed.', 'suppressed');
  const approval = createApproval({
    workspaceId,
    actionType: 'outreach.send',
    payload: { draftId, leadId: lead.id, channel: draft.channel, to, subject: draft.subject, body: draft.body },
    target: to,
    sideEffect: `Sends one ${draft.channel} message to ${lead.company_name}.`,
    reason: 'Outbound contact requires the owner to approve the exact recipient and message.',
  });
  db().run("UPDATE outreach_drafts SET status = 'pending_approval', updated_at = ? WHERE id = ?", nowIso(), draftId);
  res.status(201).json({ approval });
});

/* ------------------------------------------------------------- artifacts/usage */
api.get('/workspaces/:workspaceId/artifacts', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listArtifacts(workspaceId).map(serializeArtifact) });
});

api.get('/workspaces/:workspaceId/artifacts/:artifactId', (req, res) => {
  const { workspaceId } = ws(req);
  const target = artifactPathFor(workspaceId, String(req.params.artifactId));
  if (!target) throw new NotFoundError('Artifact not found.');
  const row = db().get<{ mime_type: string; name: string }>('SELECT mime_type, name FROM artifacts WHERE id = ?', String(req.params.artifactId));
  const content = fs.readFileSync(target, 'utf8');
  if (row?.mime_type && !row.mime_type.startsWith('text/')) {
    res.type(row.mime_type).send(fs.readFileSync(target));
    return;
  }
  res.json({ name: row?.name, mimeType: row?.mime_type ?? 'text/plain', content });
});

api.get('/workspaces/:workspaceId/usage', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ usage: usageSummary(workspaceId), budget: providerBudget(workspaceId) });
});

api.get('/workspaces/:workspaceId/activity', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ events: listEvents(workspaceId, 60), audit: listAudit(workspaceId, 60) });
});

/* --------------------------------------------------------------------- content */
api.get('/workspaces/:workspaceId/content', (req, res) => {
  const { workspaceId } = ws(req);
  const items = db().all<Record<string, unknown>>('SELECT * FROM content_items WHERE workspace_id = ? ORDER BY COALESCE(scheduled_at, created_at) DESC LIMIT 100', workspaceId);
  res.json({ items: items.map(mapContent), queue: db().all<Record<string, unknown>>('SELECT * FROM publishing_queue WHERE workspace_id = ? ORDER BY created_at DESC', workspaceId).map((row) => ({ id: row.id, status: row.status, provider: row.provider, caption: row.caption, approvalId: row.approval_id, providerPostId: row.provider_post_id, error: row.error })) });
});

function mapContent(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    contentType: row.content_type,
    channel: row.channel,
    status: row.status,
    caption: row.caption,
    script: row.script,
    scheduledAt: row.scheduled_at,
    createdAt: row.created_at,
  };
}

api.post('/workspaces/:workspaceId/content/:itemId/queue', (req, res) => {
  const { user, workspaceId } = ws(req, 'member');
  const itemId = String(req.params.itemId);
  const item = db().get<Record<string, unknown>>('SELECT * FROM content_items WHERE workspace_id = ? AND id = ?', workspaceId, itemId);
  if (!item) throw new NotFoundError('Content item not found.');
  const body = z.object({ mediaUrl: z.string().url().optional(), provider: z.enum(['instagram']).default('instagram') }).parse(req.body ?? {});
  if (!body.mediaUrl) throw new HttpError(400, 'A public HTTPS media URL is required before a post can be queued for Instagram.', 'missing_media');
  const queueId = crypto.randomUUID();
  db().run(
    `INSERT INTO publishing_queue (id, workspace_id, content_item_id, provider, caption, media_ref, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?)`,
    queueId,
    workspaceId,
    itemId,
    body.provider,
    String(item.caption ?? ''),
    body.mediaUrl,
    nowIso(),
    nowIso(),
  );
  const approval = createApproval({
    workspaceId,
    actionType: 'social.publish',
    payload: { queueId, provider: body.provider, caption: item.caption, mediaUrl: body.mediaUrl },
    target: `${body.provider}: publish`,
    sideEffect: 'Publishes one post to the connected professional account.',
    reason: 'Publishing to a public account requires the owner to approve the exact post.',
  });
  db().run("UPDATE publishing_queue SET approval_id = ?, updated_at = ? WHERE id = ?", approval.id, nowIso(), queueId);
  audit(workspaceId, { type: 'user', id: user.id }, 'content.queued_for_approval', 'content_item', itemId, { queueId });
  res.status(201).json({ queueId, approval });
});

/* -------------------------------------------------------------- questionnaires */
api.get('/workspaces/:workspaceId/questionnaires', (req, res) => {
  const { workspaceId } = ws(req);
  const rows = db().all<Record<string, unknown>>('SELECT * FROM questionnaires WHERE workspace_id = ? ORDER BY created_at DESC', workspaceId);
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      questions: parseJson<string[]>(String(row.questions ?? '[]'), []),
      status: row.status,
      projectId: row.project_id,
      createdAt: row.created_at,
      responseCount: db().get<{ count: number }>('SELECT COUNT(*) AS count FROM questionnaire_responses WHERE questionnaire_id = ?', String(row.id))?.count ?? 0,
    })),
  });
});

api.post('/workspaces/:workspaceId/questionnaires', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = questionnaireCreateSchema.parse(req.body);
  const id = crypto.randomUUID();
  db().run(
    'INSERT INTO questionnaires (id, workspace_id, project_id, title, questions, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    workspaceId,
    input.projectId ?? null,
    input.title,
    JSON.stringify(input.questions),
    'draft',
    nowIso(),
  );
  res.status(201).json({ questionnaireId: id });
});

api.post('/workspaces/:workspaceId/questionnaires/:questionnaireId/responses', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = questionnaireResponseSchema.parse(req.body);
  const questionnaireId = String(req.params.questionnaireId);
  const existing = db().get<{ id: string }>('SELECT id FROM questionnaires WHERE workspace_id = ? AND id = ?', workspaceId, questionnaireId);
  if (!existing) throw new NotFoundError('Questionnaire not found.');
  db().run('INSERT INTO questionnaire_responses (id, workspace_id, questionnaire_id, answers, submitted_at) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), workspaceId, questionnaireId, JSON.stringify(input.answers), nowIso());
  res.status(201).json({ ok: true });
});

/* -------------------------------------------------------------------- workers */
api.get('/workspaces/:workspaceId/workers', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listWorkers(workspaceId), jobs: workerJobSummary(workspaceId) });
});

api.post('/workspaces/:workspaceId/workers/pairing-code', (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  res.status(201).json(createPairingCode(workspaceId, user.id));
});

api.delete('/workspaces/:workspaceId/workers/:workerId', (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  revokeWorker(workspaceId, String(req.params.workerId), user.id);
  res.json({ ok: true });
});

api.post('/workspaces/:workspaceId/worker-jobs', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const kind = z.enum(['browser.capture', 'playwright.flow']).parse(req.body?.kind);
  const payload = z.record(z.unknown()).parse(req.body?.payload ?? {});
  const job = enqueueJob({ workspaceId, kind, payload: { kind, ...payload } });
  res.status(202).json({ job });
});

/* Worker endpoints authenticate with a worker token, never a browser session. */
api.post('/workers/pair', (req, res) => {
  const input = workerPairSchema.parse(req.body);
  const paired = pairWorker(input);
  res.status(201).json(paired);
});

api.post('/workers/heartbeat', (req, res) => {
  const worker = authenticateWorker(bearerOf(req));
  res.json({ workerId: worker.id, workspaceId: worker.workspace_id, serverTime: nowIso() });
});

api.post('/workers/claim', (req, res) => {
  const worker = authenticateWorker(bearerOf(req));
  const job = claimJob(worker);
  if (!job) return res.status(204).end();
  return res.json({
    job: {
      id: job.id,
      kind: job.kind,
      payload: parseJson<Record<string, unknown>>(job.payload, {}),
      createdAt: job.created_at,
    },
  });
});

api.post('/workers/jobs/:jobId/complete', (req, res) => {
  const worker = authenticateWorker(bearerOf(req));
  const input = workerResultSchema.parse(req.body);
  completeJob(worker.id, String(req.params.jobId), input.result, input.error, input.logs);
  res.json({ ok: true });
});

function bearerOf(req: Request): string {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Worker token required.', 'worker_auth_required');
  return header.slice(7).trim();
}

/* ------------------------------------------------------------------- security */
api.get('/workspaces/:workspaceId/security/authorisations', (req, res) => {
  const { workspaceId } = ws(req);
  res.json({ items: listAuthorisations(workspaceId), findings: listFindings(workspaceId) });
});

api.post('/workspaces/:workspaceId/security/authorisations', (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const input = securityAuthorisationSchema.parse(req.body);
  const authorisation = createAuthorisation(workspaceId, user.id, input);
  res.status(201).json({ authorisation });
});

api.post('/workspaces/:workspaceId/security/scans', async (req, res) => {
  const { user, workspaceId } = ws(req, 'admin');
  const input = securityScanSchema.parse(req.body);
  if (input.scanType === 'passive') {
    const result = await runPassiveChecks(workspaceId, input.authorisationId, input.targetUrl, user.id);
    return res.json({ result });
  }
  if (input.scanType === 'active') {
    const approval = createApproval({
      workspaceId,
      actionType: 'security.active_scan',
      payload: { authorisationId: input.authorisationId, targetUrl: input.targetUrl, scanType: 'active' },
      target: input.targetUrl,
      sideEffect: 'Runs active checks against the authorised target within the recorded rate limit.',
      reason: 'Active security testing needs a scoped approval with written authorisation on file.',
    });
    return res.status(202).json({ approval, note: 'Active scanning is approval-gated and no scan has started.' });
  }
  const host = new URL(input.targetUrl).hostname;
  const job = enqueueJob({
    workspaceId,
    kind: 'playwright.flow',
    payload: {
      kind: 'playwright.flow',
      url: input.targetUrl,
      allowedDomains: [host],
      viewport: 'desktop',
      checks: ['status', 'title', 'main_landmark', 'console_errors', 'horizontal_overflow', 'links'],
    },
  });
  return res.status(202).json({ jobId: job.id, note: 'User-flow test queued for the paired local worker.' });
});

/* ------------------------------------------------------------------ video QA */
api.post('/workspaces/:workspaceId/video-reviews', (req, res) => {
  const { workspaceId } = ws(req, 'member');
  const input = videoReviewSchema.parse(req.body);
  const task = createTask({
    workspaceId,
    title: `Review video ${path.basename(input.path)}`,
    description: 'FFmpeg technical and rubric review inside the project sandbox.',
    agentKey: 'video_reviewer',
    input: { path: input.path, maxRevisions: input.maxRevisions, brief: input.brief },
    priority: 2,
  });
  void runOnce();
  res.status(202).json({ task: serializeTask(task) });
});

/* ------------------------------------------------------------ policy utilities */
api.post('/policies/outreach-check', (req, res) => {
  const schema = z.object({
    channel: z.enum(['email', 'instagram', 'whatsapp']),
    hasPermission: z.boolean(),
    optedOut: z.boolean().default(false),
    approvalGranted: z.boolean().default(false),
    messageType: z.enum(['service', 'marketing', 'sales']).default('sales'),
  });
  const parsed = schema.parse(req.body);
  if (parsed.optedOut) return res.status(403).json({ allowed: false, reason: 'Recipient has opted out. Suppress all further outreach.' });
  if (!parsed.hasPermission) return res.status(403).json({ allowed: false, reason: 'No documented permission or lawful basis is recorded.' });
  if (!parsed.approvalGranted) return res.status(403).json({ allowed: false, reason: 'A human must approve the exact message and recipient.' });
  return res.json({ allowed: true, reason: 'Policy checks passed. Sending still requires an approved execution action.' });
});

export { normalizeAddress };
