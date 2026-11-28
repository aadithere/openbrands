import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { call, createUserWithWorkspace, startServer, stopServer, type TestIdentity, type TestServer } from './helpers.js';
import { db } from '../../server/context.js';
import { runOnce } from '../../server/orchestrator/runner.js';
import { createApproval } from '../../server/approvals/service.js';
import { addSuppression } from '../../server/outreach/suppression.js';
import { createPairingCode } from '../../server/workers/service.js';

let server: TestServer;
let owner: TestIdentity;
let other: TestIdentity;

before(async () => {
  server = await startServer();
  owner = createUserWithWorkspace('Build Brand', 'brand', 'start-brand');
  other = createUserWithWorkspace('Other Co', 'freelance', 'own-freelance');
});

after(async () => {
  if (server) await stopServer(server.server);
});

test('anonymous requests are rejected', async () => {
  const response = await call(server.base, '/api/workspaces');
  assert.equal(response.status, 401);
});

test('all four onboarding paths create isolated workspaces', async () => {
  const paths = [
    ['own-freelance', 'freelance'],
    ['own-brand', 'brand'],
    ['start-freelancing', 'freelance'],
    ['start-brand', 'brand'],
  ] as const;
  for (const [entryPath, mode] of paths) {
    const response = await call(server.base, '/api/workspaces', owner.token, {
      method: 'POST',
      body: { name: `Path ${entryPath}`, mode, entryPath, themeId: 'minimal' },
    });
    assert.equal(response.status, 201);
    const body = await response.json() as { workspace: { entry_path: string; mode: string; theme_id: string } };
    assert.equal(body.workspace.entry_path, entryPath);
    assert.equal(body.workspace.mode, mode);
    assert.equal(body.workspace.theme_id, 'minimal');
  }
});

test('a user cannot read another workspace', async () => {
  const summary = await call(server.base, `/api/workspaces/${owner.workspace.id}/summary`, other.token);
  assert.equal(summary.status, 403);
  const projects = await call(server.base, `/api/workspaces/${owner.workspace.id}/projects`, other.token);
  assert.equal(projects.status, 403);
});

test('a build command executes a real plan end to end', async () => {
  const command = await call(server.base, `/api/workspaces/${owner.workspace.id}/commands`, owner.token, {
    method: 'POST',
    body: { message: 'Build a website landing page for my studio', projectName: 'Site QA run' },
  });
  assert.equal(command.status, 202);
  const created = await command.json() as { workflow: { id: string; projectId: string | null; tasks: unknown[] } };
  assert.equal(created.workflow.tasks.length, 4);
  assert.ok(created.workflow.projectId, 'a project sandbox must exist for the build');

  for (let index = 0; index < 15; index += 1) {
    const outcome = await runOnce('test-runner');
    if (!outcome) break;
  }

  const workflowResponse = await call(server.base, `/api/workspaces/${owner.workspace.id}/workflows/${created.workflow.id}`, owner.token);
  assert.equal(workflowResponse.status, 200);
  const workflow = (await workflowResponse.json() as { workflow: { status: string; tasks: Array<{ status: string; output: Record<string, unknown> }> } }).workflow;
  assert.equal(workflow.status, 'completed', JSON.stringify(workflow.tasks.map((task) => task.output)));
  assert.ok(workflow.tasks.every((task) => task.status === 'completed'));

  const artifactResponse = await call(server.base, `/api/workspaces/${owner.workspace.id}/artifacts`, owner.token);
  const artifacts = await artifactResponse.json() as { items: Array<{ name: string; artifactType: string }> };
  const names = artifacts.items.map((artifact) => artifact.name);
  for (const expected of ['research-scope.md', 'design.md', 'tokens.css', 'index.html', 'styles.css', 'script.js', 'qa-report.md']) {
    assert.ok(names.includes(expected), `missing artifact ${expected}; got ${names.join(', ')}`);
  }

  const site = await call(server.base, `/api/workspaces/${owner.workspace.id}/projects/${created.workflow.projectId}/site`, owner.token);
  assert.equal(site.status, 200);
  const html = await site.text();
  assert.match(html, /<main id="main">/);
  assert.match(html, /<h1/);
});

test('lead creation deduplicates by company and domain', async () => {
  const lead = {
    companyName: 'Northstar Wellness',
    contactName: 'Asha Rao',
    role: 'Founder',
    email: 'asha@northstar.test',
    website: 'https://northstar.test',
    sourceUrl: 'https://northstar.test/contact',
    notes: 'Published business contact page.',
    evidence: ['Website lists a studio address and business email.'],
    permissionBasis: 'Published business contact address',
  };
  const first = await call(server.base, `/api/workspaces/${owner.workspace.id}/leads`, owner.token, { method: 'POST', body: lead });
  assert.equal(first.status, 201);
  const firstBody = await first.json() as { lead: { fitScore: number; fitRationale: { factors: unknown[] } }; created: boolean };
  assert.equal(firstBody.created, true);
  assert.ok(firstBody.lead.fitRationale.factors.length >= 4);

  const second = await call(server.base, `/api/workspaces/${owner.workspace.id}/leads`, owner.token, { method: 'POST', body: lead });
  assert.equal(second.status, 200);
  const secondBody = await second.json() as { created: boolean };
  assert.equal(secondBody.created, false);

  const list = await call(server.base, `/api/workspaces/${owner.workspace.id}/leads`, owner.token);
  const body = await list.json() as { items: unknown[] };
  assert.equal(body.items.length, 1);
});

test('an approved action cannot execute without a provider, and is recorded as failed', async () => {
  const approval = createApproval({
    workspaceId: owner.workspace.id,
    actionType: 'email.send',
    payload: { channel: 'email', to: 'buyer@example.com', subject: 'Hello', body: 'A real approved message.' },
    target: 'buyer@example.com',
    sideEffect: 'Sends one email through Resend.',
  });
  const decision = await call(server.base, `/api/workspaces/${owner.workspace.id}/approvals/${approval.id}/decision`, owner.token, {
    method: 'POST',
    body: { decision: 'approve' },
  });
  assert.equal(decision.status, 200);

  const execution = await call(server.base, `/api/workspaces/${owner.workspace.id}/approvals/${approval.id}/execute`, owner.token, {
    method: 'POST',
    body: {},
  });
  assert.equal(execution.status, 502);
  const result = await execution.json() as { result: { status: string; detail: string } };
  assert.equal(result.result.status, 'failed');
  assert.match(result.result.detail, /Resend|configured/i);

  const recorded = db().get<{ status: string }>('SELECT status FROM external_actions WHERE approval_id = ?', approval.id);
  assert.equal(recorded?.status, 'failed');
});

test('suppressed recipients are blocked at execution time', async () => {
  addSuppression({ workspaceId: owner.workspace.id, channel: 'email', address: 'blocked@example.com', reason: 'opt-out test' });
  const approval = createApproval({
    workspaceId: owner.workspace.id,
    actionType: 'outreach.send',
    payload: { channel: 'email', to: 'blocked@example.com', subject: 'Hello', body: 'Should not send.' },
    target: 'blocked@example.com',
    sideEffect: 'Sends one email.',
  });
  await call(server.base, `/api/workspaces/${owner.workspace.id}/approvals/${approval.id}/decision`, owner.token, {
    method: 'POST',
    body: { decision: 'approve' },
  });
  const execution = await call(server.base, `/api/workspaces/${owner.workspace.id}/approvals/${approval.id}/execute`, owner.token, {
    method: 'POST',
    body: {},
  });
  assert.equal(execution.status, 409);
  const result = await execution.json() as { result: { status: string; detail: string } };
  assert.equal(result.result.status, 'blocked');
  assert.match(result.result.detail, /suppression/i);
});

test('integrations report honest unconfigured states without network calls', async () => {
  const response = await call(server.base, `/api/workspaces/${owner.workspace.id}/integrations`, owner.token);
  assert.equal(response.status, 200);
  const body = await response.json() as { items: Array<{ provider: string; status: string; configured: boolean }> };
  const openai = body.items.find((item) => item.provider === 'openai');
  assert.equal(openai?.configured, false);
  assert.equal(openai?.status, 'not_configured');

  const check = await call(server.base, `/api/workspaces/${owner.workspace.id}/integrations/openai/check`, owner.token, { method: 'POST' });
  assert.equal(check.status, 200);
  const checked = await check.json() as { integration: { state: string } };
  assert.equal(checked.integration.state, 'not_configured');
});

test('invalid commands and unauthorised worker pairing are rejected', async () => {
  const empty = await call(server.base, `/api/workspaces/${owner.workspace.id}/commands`, owner.token, {
    method: 'POST',
    body: { message: '   ' },
  });
  assert.equal(empty.status, 400);

  const invalidPair = await call(server.base, '/api/workers/pair', undefined, {
    method: 'POST',
    body: { code: 'BADCODE1', name: 'x', platform: 'win32-x64' },
  });
  assert.equal(invalidPair.status, 401);
});

test('worker pairing over the API issues a usable token', async () => {
  const { code } = createPairingCode(owner.workspace.id, owner.userId);
  const paired = await call(server.base, '/api/workers/pair', undefined, {
    method: 'POST',
    body: { code, name: 'API worker', platform: 'win32-x64', capabilities: ['filesystem'] },
  });
  assert.equal(paired.status, 201);
  const body = await paired.json() as { token: string; workerId: string };

  const heartbeat = await fetch(`${server.base}/api/workers/heartbeat`, {
    method: 'POST',
    headers: { authorization: `Bearer ${body.token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(heartbeat.status, 200);
  const claim = await fetch(`${server.base}/api/workers/claim`, {
    method: 'POST',
    headers: { authorization: `Bearer ${body.token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(claim.status, 204);
});

test('summary reports execution, usage and provider state', async () => {
  const response = await call(server.base, `/api/workspaces/${owner.workspace.id}/summary`, owner.token);
  assert.equal(response.status, 200);
  const summary = await response.json() as {
    counts: { tasks: Record<string, number>; pendingApprovals: number; artifacts: number };
    models: Array<{ provider: string; configured: boolean }>;
    usage: { totalUsd: number; byModel: unknown[] };
  };
  assert.equal(summary.counts.artifacts > 0, true);
  assert.deepEqual(
    summary.models.map((model) => model.provider),
    ['ollama', 'gemini', 'openai', 'anthropic', 'openrouter', 'nvidia', 'claude_code', 'codex'],
  );
  // Hosted providers need a key; the CLI providers depend on what is installed.
  assert.equal(
    summary.models
      .filter((model) => !['claude_code', 'codex'].includes(model.provider))
      .every((model) => model.configured === false),
    true,
  );
  assert.equal(summary.usage.totalUsd, 0);
});
