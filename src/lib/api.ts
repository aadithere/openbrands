export type BusinessMode = 'brand' | 'freelance';

export interface Workspace {
  id: string;
  name: string;
  mode: 'brand' | 'freelance';
  entry_path: string;
  niche: string;
  website: string;
  theme_id: string;
  settings: { approval_mode: boolean; automation_paused: boolean; monthly_budget_usd?: number };
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: string;
  assignedAgent: string;
  dependsOn: string[];
  output: Record<string, unknown>;
  error: string | null;
  projectId: string | null;
  workflowRunId: string | null;
  attempts: number;
  createdAt: string;
}

export interface Approval {
  id: string;
  actionType: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  target: string;
  sideEffect: string;
  cost: { amount: number; currency: string };
  dataCategories: string[];
  reason: string;
  risk: string;
  highFriction: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';
  expiresAt: string;
  createdAt: string;
  executedAt: string | null;
  executionResult: Record<string, unknown> | null;
}

export interface UsageSummary {
  since: string;
  totalUsd: number;
  byModel: Array<{ provider: string; model: string; inputTokens: number; outputTokens: number; costUsd: number; calls: number }>;
}

export interface ModelProvider {
  provider: string;
  model: string;
  configured: boolean;
  verified: boolean;
  status: string;
  lastError: string | null;
  free: boolean;
  budget: { spendUsd: number; capUsd: number; capSet: boolean };
}

export interface Worker {
  id: string;
  name: string;
  platform: string;
  version: string;
  capabilities: string[];
  online: boolean;
  revoked: boolean;
  lastHeartbeat: string | null;
  pairedAt: string;
}

export interface Summary {
  workspace: Workspace;
  counts: {
    tasks: Record<string, number>;
    pendingApprovals: number;
    projects: number;
    artifacts: number;
    draftContent: number;
    workersOnline: number;
  };
  pipeline: Record<string, number>;
  usage: UsageSummary;
  models: ModelProvider[];
  workers: Worker[];
  recentTasks: Task[];
  recentApprovals: Approval[];
  integrations: Array<{ provider: string; status: string; accountLabel: string; lastCheckedAt: string | null; lastError: string | null; configured: boolean }>;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  type: string;
  status: string;
  themeId: string | null;
  createdAt: string;
  taskCounts: { total: number; completed: number; waitingApproval: number; failed: number };
}

export interface Workflow {
  id: string;
  workflowKey: string;
  status: string;
  objective: string;
  plan: { objective: string; steps: Array<{ title: string; agentKey: string; description: string; dependsOn: number[] }>; notes: string };
  note: string;
  projectId: string | null;
  paused: boolean;
  createdAt: string;
  tasks: Task[];
}

export interface AgentDefinition {
  key: string;
  label: string;
  version: number;
  description: string;
  allowedTools: string[];
  maxSteps: number;
  maxRuntimeSeconds: number;
  canRequestExternalAction: boolean;
}

export interface AgentRun {
  id: string;
  agentKey: string;
  status: string;
  taskId: string | null;
  provider: string | null;
  model: string | null;
  output: Record<string, unknown>;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Lead {
  id: string;
  companyName: string;
  contactName: string;
  role: string;
  website: string;
  email: string;
  stage: string;
  fitScore: number | null;
  fitRationale: { factors?: Array<{ factor: string; points: number; max: number; reason: string }>; uncertainty?: string };
  notes: string;
  source: string;
  sourceUrl: string;
  retrievedAt: string;
  permissionBasis: string;
  optedOut: boolean;
}

export interface ContentItem {
  id: string;
  title: string;
  contentType: string;
  channel: string;
  status: string;
  caption: string;
  scheduledAt: string | null;
  createdAt: string;
}

export interface OutreachDraft {
  id: string;
  leadId: string | null;
  channel: string;
  subject: string;
  body: string;
  status: string;
  approvalId: string | null;
  createdAt: string;
}

export interface Artifact {
  id: string;
  name: string;
  artifactType: string;
  projectId: string | null;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface Integration {
  provider: string;
  accountLabel: string;
  status: string;
  scopes: string[];
  lastCheckedAt: string | null;
  lastError: string | null;
  configured: boolean;
}

export interface SecurityAuthorisation {
  id: string;
  authorisingPerson: string;
  authorisationReference: string;
  exactHosts: string[];
  permittedMethods: string[];
  validUntil: string;
}

export interface DashboardData {
  summary: Summary;
  tasks: Task[];
  approvals: Approval[];
  agents: { agents: AgentDefinition[]; runs: AgentRun[]; toolCalls: Array<Record<string, unknown>> };
  activity: { events: Array<{ id: string; type: string; occurredAt: string; payload: Record<string, unknown> }>; audit: Array<Record<string, unknown>> };
  projects: Project[];
  artifacts: Artifact[];
  leads: Lead[];
  drafts: OutreachDraft[];
  content: { items: ContentItem[]; queue: Array<Record<string, unknown>> };
  workers: { items: Worker[]; jobs: Array<Record<string, unknown>> };
  integrations: Integration[];
  security: { items: SecurityAuthorisation[]; findings: Array<Record<string, unknown>> };
  workflows: Workflow[];
  questionnaires: Array<{ id: string; title: string; questions: string[]; status: string; responseCount: number }>;
  videoReviews: Array<Record<string, unknown>>;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code = 'error') {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const errorBody = (body ?? {}) as { error?: string; code?: string };
    throw new ApiError(response.status, errorBody.error ?? `Request failed (${response.status})`, errorBody.code ?? 'error');
  }
  return body as T;
}

const post = <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

export const api = {
  me: () => request<{ user: { id: string; displayName: string; email: string | null; source: string } }>('/auth/me'),
  localLogin: () => post<{ user: { id: string; displayName: string } }>('/auth/local'),
  logout: () => post<{ ok: boolean }>('/auth/logout'),
  health: () => request<{ ok: boolean; version: string; localMode: boolean; runnerEnabled: boolean }>('/health'),

  workspaces: () => request<{ items: Workspace[] }>('/workspaces'),
  createWorkspace: (body: unknown) => post<{ workspace: Workspace }>('/workspaces', body),
  updateWorkspace: (id: string, body: unknown) => patch<{ workspace: Workspace }>(`/workspaces/${id}`, body),
  setAutomation: (id: string, paused: boolean) => post<{ settings: Workspace['settings'] }>(`/workspaces/${id}/automation`, { paused }),
  setBudget: (id: string, monthlyBudgetUsd: number) => post<{ settings: Workspace['settings'] }>(`/workspaces/${id}/models/budget`, { monthlyBudgetUsd }),
  summary: (id: string) => request<Summary>(`/workspaces/${id}/summary`),

  projects: (id: string) => request<{ items: Project[] }>(`/workspaces/${id}/projects`),
  createProject: (id: string, body: unknown) => post<{ project: Project }>(`/workspaces/${id}/projects`, body),
  workflows: (id: string) => request<{ items: Workflow[] }>(`/workspaces/${id}/workflows`),
  workflowAction: (id: string, runId: string, action: 'pause' | 'resume' | 'cancel') =>
    post<{ workflow: Workflow }>(`/workspaces/${id}/workflows/${runId}/${action}`),

  tasks: (id: string) => request<{ items: Task[] }>(`/workspaces/${id}/tasks`),
  cancelTask: (id: string, taskId: string) => post<{ ok: boolean }>(`/workspaces/${id}/tasks/${taskId}/cancel`),
  command: (id: string, body: { message: string; projectId?: string; projectName?: string; themeId?: string }) =>
    post<{ workflow: Workflow }>(`/workspaces/${id}/commands`, body),

  approvals: (id: string) => request<{ items: Approval[] }>(`/workspaces/${id}/approvals`),
  decideApproval: (id: string, approvalId: string, decision: 'approve' | 'reject', note?: string) =>
    post<{ approval: Approval }>(`/workspaces/${id}/approvals/${approvalId}/decision`, { decision, note }),
  executeApproval: (id: string, approvalId: string) =>
    post<{ result: { status: string; detail: string; providerRef?: string } }>(`/workspaces/${id}/approvals/${approvalId}/execute`, {}),

  agents: (id: string) => request<DashboardData['agents']>(`/workspaces/${id}/agents`),
  activity: (id: string) => request<DashboardData['activity']>(`/workspaces/${id}/activity`),
  artifacts: (id: string) => request<{ items: Artifact[] }>(`/workspaces/${id}/artifacts`),
  artifactContent: (id: string, artifactId: string) => request<{ name: string; content: string }>(`/workspaces/${id}/artifacts/${artifactId}`),

  integrations: (id: string) => request<{ items: Integration[]; models: ModelProvider[] }>(`/workspaces/${id}/integrations`),
  testModel: (id: string, body: { provider?: string; prompt?: string } = {}) =>
    post<{
      result: { provider: string; model: string; text: string; usage: { inputTokens: number; outputTokens: number }; costUsd: number };
    }>(`/workspaces/${id}/models/test`, body),
  saveIntegration: (id: string, body: { provider: string; accountLabel?: string; credentials: Record<string, string> }) =>
    post<{ integration: { state: string; message: string } }>(`/workspaces/${id}/integrations`, body),
  checkIntegration: (id: string, provider: string) =>
    post<{ integration: { state: string; message: string } }>(`/workspaces/${id}/integrations/${provider}/check`),
  disconnectIntegration: (id: string, provider: string) => del<{ ok: boolean }>(`/workspaces/${id}/integrations/${provider}`),
  importNotionPage: (id: string, page: string) =>
    post<{ import: { artifactId: string; name: string; markdown: string; url: string } }>(
      `/workspaces/${id}/integrations/notion/import`,
      { page },
    ),
  scanLocalRuntimes: (id: string) =>
    post<{ scan: { connected: boolean; checkedAt: string; ollama: { reachable: boolean; baseUrl: string; models: string[]; message: string } } }>(
      `/workspaces/${id}/integrations/local/scan`,
    ),

  leads: (id: string) => request<{ items: Lead[]; pipeline: Record<string, number> }>(`/workspaces/${id}/leads`),
  createLead: (id: string, body: unknown) => post<{ lead: Lead; created: boolean }>(`/workspaces/${id}/leads`, body),
  updateLead: (id: string, leadId: string, body: unknown) => patch<{ lead: Lead }>(`/workspaces/${id}/leads/${leadId}`, body),
  suppression: (id: string) => request<{ items: Array<{ id: string; channel: string; address: string; reason: string }> }>(`/workspaces/${id}/suppression`),
  addSuppression: (id: string, body: { channel: string; address: string; reason: string }) => post<{ entry: unknown }>(`/workspaces/${id}/suppression`, body),
  drafts: (id: string) => request<{ items: OutreachDraft[] }>(`/workspaces/${id}/outreach-drafts`),
  createDraft: (id: string, body: unknown) => post<{ draftId: string }>(`/workspaces/${id}/outreach-drafts`, body),
  requestDraftApproval: (id: string, draftId: string) => post<{ approval: { id: string } }>(`/workspaces/${id}/outreach-drafts/${draftId}/request-approval`),

  content: (id: string) => request<DashboardData['content']>(`/workspaces/${id}/content`),
  queueContent: (id: string, itemId: string, body: { mediaUrl?: string; provider?: string }) =>
    post<{ queueId: string; approval: { id: string } }>(`/workspaces/${id}/content/${itemId}/queue`, body),
  videoReview: (id: string, body: { path: string; maxRevisions?: number; brief?: string }) =>
    post<{ task: Task }>(`/workspaces/${id}/video-reviews`, body),

  questionnaires: (id: string) => request<{ items: DashboardData['questionnaires'] }>(`/workspaces/${id}/questionnaires`),
  createQuestionnaire: (id: string, body: unknown) => post<{ questionnaireId: string }>(`/workspaces/${id}/questionnaires`, body),

  workers: (id: string) => request<DashboardData['workers']>(`/workspaces/${id}/workers`),
  pairingCode: (id: string) => post<{ code: string; expiresAt: string }>(`/workspaces/${id}/workers/pairing-code`),
  revokeWorker: (id: string, workerId: string) => del<{ ok: boolean }>(`/workspaces/${id}/workers/${workerId}`),
  enqueueJob: (id: string, kind: string, payload: Record<string, unknown>) =>
    post<{ job: { id: string } }>(`/workspaces/${id}/worker-jobs`, { kind, payload }),

  security: (id: string) => request<DashboardData['security']>(`/workspaces/${id}/security/authorisations`),
  addAuthorisation: (id: string, body: unknown) => post<{ authorisation: SecurityAuthorisation }>(`/workspaces/${id}/security/authorisations`, body),
  runScan: (id: string, body: unknown) => post<{ result?: Record<string, unknown>; approval?: { id: string }; jobId?: string; note?: string }>(`/workspaces/${id}/security/scans`, body),
};

export async function loadDashboard(workspaceId: string): Promise<DashboardData> {
  const [summary, tasks, approvals, agents, activity, projects, artifacts, leads, drafts, content, workers, integrations, security, workflows, questionnaires] = await Promise.all([
    api.summary(workspaceId),
    api.tasks(workspaceId),
    api.approvals(workspaceId),
    api.agents(workspaceId),
    api.activity(workspaceId),
    api.projects(workspaceId),
    api.artifacts(workspaceId),
    api.leads(workspaceId),
    api.drafts(workspaceId),
    api.content(workspaceId),
    api.workers(workspaceId),
    api.integrations(workspaceId),
    api.security(workspaceId),
    api.workflows(workspaceId),
    api.questionnaires(workspaceId),
  ]);
  return {
    summary,
    tasks: tasks.items,
    approvals: approvals.items,
    agents,
    activity,
    projects: projects.items,
    artifacts: artifacts.items,
    leads: leads.items,
    drafts: drafts.items,
    content,
    workers,
    integrations: integrations.items,
    security,
    workflows: workflows.items,
    questionnaires: questionnaires.items,
    videoReviews: [],
  };
}
