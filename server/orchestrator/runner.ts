import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { claimTask, completeTask, failTask, heartbeatTask, requeueExpiredLeases, waitForApproval, type TaskRow } from '../queue.js';
import { getHandler, type AgentContext } from '../agents/impl.js';
import { getAgentDefinition } from '../agents/registry.js';
import type { WorkspaceRow } from '../workspaces/service.js';
import { audit, emitEvent } from '../audit.js';
import { releaseExpiredJobs } from '../workers/service.js';
import { env } from '../env.js';
import { HttpError } from '../lib/errors.js';

export interface RunOutcome {
  taskId: string;
  agentKey: string;
  status: 'completed' | 'failed' | 'waiting_approval' | 'skipped';
  summary: string;
  approvalId?: string;
}

function withTimeout<T>(promise: Promise<T>, seconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new HttpError(408, message, 'agent_timeout')), Math.max(1, seconds) * 1000);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function executeTask(task: TaskRow): Promise<RunOutcome> {
  const workspace = db().get<WorkspaceRow>('SELECT * FROM workspaces WHERE id = ?', task.workspace_id);
  if (!workspace) return { taskId: task.id, agentKey: task.assigned_agent, status: 'failed', summary: 'Workspace not found.' };

  const definition = getAgentDefinition(task.assigned_agent);
  const runId = randomUUID();
  const startedAt = nowIso();
  db().run(
    `INSERT INTO agent_runs (id, workspace_id, task_id, workflow_run_id, agent_key, status, input, started_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
    runId,
    task.workspace_id,
    task.id,
    task.workflow_run_id,
    task.assigned_agent,
    JSON.stringify(task.input),
    startedAt,
    startedAt,
  );
  emitEvent(task.workspace_id, 'agent.started', { agentRunId: runId, agentKey: task.assigned_agent, taskId: task.id }, {
    taskId: task.id,
    agentRunId: runId,
    workflowRunId: task.workflow_run_id,
    projectId: task.project_id,
  });

  const project = task.project_id
    ? db().get<{ theme_id: string | null }>('SELECT theme_id FROM projects WHERE id = ? AND workspace_id = ?', task.project_id, task.workspace_id)
    : null;
  const input = parseJson<Record<string, unknown>>(task.input, {});
  const inputWorkspace = (input.workspace as Record<string, unknown> | undefined) ?? {};
  const themeId = project?.theme_id ?? (inputWorkspace.themeId as string | undefined) ?? workspace.theme_id;

  const context: AgentContext = {
    workspaceId: task.workspace_id,
    workspace,
    projectId: task.project_id,
    taskId: task.id,
    runId,
    agentKey: task.assigned_agent,
    objective: String(input.objective ?? workspace.name),
    planStep: String(input.planStep ?? task.description ?? ''),
    input,
    themeId,
  };

  const heartbeat = setInterval(() => {
    try {
      heartbeatTask(task.id, task.lease_owner ?? 'cloud-runner');
    } catch {
      // Heartbeat failure is surfaced through lease expiry recovery.
    }
  }, 15_000);

  try {
    const handler = getHandler(task.assigned_agent);
    const outcome = await withTimeout(
      handler(context),
      definition?.maxRuntimeSeconds ?? 300,
      `Agent ${task.assigned_agent} exceeded its runtime budget.`,
    );

    if (outcome.status === 'waiting_approval' && outcome.approvalId) {
      db().run(
        "UPDATE agent_runs SET status = 'waiting_approval', output = ?, completed_at = ? WHERE id = ?",
        JSON.stringify({ summary: outcome.summary, ...(outcome.output ?? {}) }),
        nowIso(),
        runId,
      );
      waitForApproval(task.id, outcome.approvalId, outcome.summary);
      return { taskId: task.id, agentKey: task.assigned_agent, status: 'waiting_approval', summary: outcome.summary, approvalId: outcome.approvalId };
    }

    if (outcome.status === 'failed') {
      db().run(
        "UPDATE agent_runs SET status = 'failed', output = ?, error = ?, completed_at = ? WHERE id = ?",
        JSON.stringify(outcome.output ?? {}),
        outcome.summary,
        nowIso(),
        runId,
      );
      failTask(task.id, outcome.summary, false);
      return { taskId: task.id, agentKey: task.assigned_agent, status: 'failed', summary: outcome.summary };
    }

    db().run(
      "UPDATE agent_runs SET status = 'completed', output = ?, completed_at = ? WHERE id = ?",
      JSON.stringify({ summary: outcome.summary, ...(outcome.output ?? {}) }),
      nowIso(),
      runId,
    );
    completeTask(task.id, { summary: outcome.summary, ...(outcome.output ?? {}) });
    audit(task.workspace_id, { type: 'agent', id: runId }, 'agent.completed', 'task', task.id, { agentKey: task.assigned_agent });
    return { taskId: task.id, agentKey: task.assigned_agent, status: 'completed', summary: outcome.summary };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    db().run(
      "UPDATE agent_runs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?",
      message,
      nowIso(),
      runId,
    );
    failTask(task.id, message, !(error instanceof HttpError));
    audit(task.workspace_id, { type: 'agent', id: runId }, 'agent.failed', 'task', task.id, { agentKey: task.assigned_agent, error: message });
    return { taskId: task.id, agentKey: task.assigned_agent, status: 'failed', summary: message };
  } finally {
    clearInterval(heartbeat);
  }
}

/** One scheduler tick. Exposed for deterministic tests. */
export async function runOnce(owner = 'cloud-runner'): Promise<RunOutcome | null> {
  requeueExpiredLeases();
  releaseExpiredJobs();
  const task = claimTask(owner);
  if (!task) return null;
  return executeTask(task);
}

let timer: NodeJS.Timeout | null = null;
let running = false;

export function startRunner(): void {
  if (timer || !env.runnerEnabled) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      for (let index = 0; index < 3; index += 1) {
        const outcome = await runOnce();
        if (!outcome) break;
      }
    } catch (error) {
      console.error('[runner] tick failed:', (error as Error).message);
    } finally {
      running = false;
    }
  }, Math.max(500, env.runnerIntervalMs));
  timer.unref?.();
}

export function stopRunner(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
