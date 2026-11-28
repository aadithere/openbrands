import { randomUUID } from 'node:crypto';
import { db } from './context.js';
import { env } from './env.js';
import { nowIso, parseJson } from './db/store.js';
import { emitEvent } from './audit.js';

export interface TaskRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  workflow_run_id: string | null;
  parent_task_id: string | null;
  title: string;
  description: string;
  status: string;
  priority: number;
  assigned_agent: string;
  depends_on: string;
  input: string;
  output: string;
  attempts: number;
  max_attempts: number;
  idempotency_key: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  available_at: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export function serializeTask(row: TaskRow) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    workflowRunId: row.workflow_run_id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assignedAgent: row.assigned_agent,
    dependsOn: parseJson<string[]>(row.depends_on, []),
    input: parseJson<Record<string, unknown>>(row.input, {}),
    output: parseJson<Record<string, unknown>>(row.output, {}),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    error: row.error,
    leaseExpiresAt: row.lease_expires_at,
    availableAt: row.available_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export interface CreateTaskInput {
  workspaceId: string;
  title: string;
  description?: string;
  agentKey: string;
  projectId?: string | null;
  workflowRunId?: string | null;
  dependsOn?: string[];
  input?: Record<string, unknown>;
  priority?: number;
  idempotencyKey?: string;
  status?: 'pending' | 'queued';
  maxAttempts?: number;
}

export function createTask(input: CreateTaskInput): TaskRow {
  if (input.idempotencyKey) {
    const existing = db().get<TaskRow>(
      'SELECT * FROM tasks WHERE workspace_id = ? AND idempotency_key = ?',
      input.workspaceId,
      input.idempotencyKey,
    );
    if (existing) return existing;
  }
  const id = randomUUID();
  const timestamp = nowIso();
  db().run(
    `INSERT INTO tasks (id, workspace_id, project_id, workflow_run_id, title, description, status, priority, assigned_agent,
      depends_on, input, attempts, max_attempts, idempotency_key, available_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
    id,
    input.workspaceId,
    input.projectId ?? null,
    input.workflowRunId ?? null,
    input.title,
    input.description ?? '',
    input.status ?? 'queued',
    input.priority ?? 3,
    input.agentKey,
    JSON.stringify(input.dependsOn ?? []),
    JSON.stringify(input.input ?? {}),
    input.maxAttempts ?? env.maxTaskAttempts,
    input.idempotencyKey ?? null,
    timestamp,
    timestamp,
    timestamp,
  );
  emitEvent(input.workspaceId, 'task.created', { taskId: id, title: input.title, agentKey: input.agentKey }, {
    taskId: id,
    workflowRunId: input.workflowRunId ?? null,
    projectId: input.projectId ?? null,
  });
  return db().get<TaskRow>('SELECT * FROM tasks WHERE id = ?', id)!;
}

function dependenciesResolved(row: TaskRow): boolean {
  const dependencies = parseJson<string[]>(row.depends_on, []);
  if (dependencies.length === 0) return true;
  for (const dependencyId of dependencies) {
    const dependency = db().get<{ status: string }>('SELECT status FROM tasks WHERE id = ? AND workspace_id = ?', dependencyId, row.workspace_id);
    if (!dependency || dependency.status !== 'completed') return false;
  }
  return true;
}

function workflowRunnable(workflowRunId: string | null): boolean {
  if (!workflowRunId) return true;
  const workflow = db().get<{ status: string; paused: number }>('SELECT status, paused FROM workflow_runs WHERE id = ?', workflowRunId);
  if (!workflow) return false;
  if (workflow.paused) return false;
  return !['paused', 'cancelled', 'failed', 'completed'].includes(workflow.status);
}

/**
 * Atomically claim the next runnable task. SQLite's synchronous single-writer
 * model plus a conditional UPDATE makes the claim safe across processes.
 */
export function claimTask(owner: string): TaskRow | null {
  const timestamp = nowIso();
  const lease = new Date(Date.now() + env.taskLeaseSeconds * 1000).toISOString();
  const candidates = db().all<TaskRow>(
    `SELECT * FROM tasks
      WHERE status IN ('queued','pending')
        AND (available_at IS NULL OR available_at <= ?)
      ORDER BY priority ASC, created_at ASC
      LIMIT 40`,
    timestamp,
  );
  for (const candidate of candidates) {
    if (!workflowRunnable(candidate.workflow_run_id)) continue;
    if (!dependenciesResolved(candidate)) continue;
    const claimed = db().get<TaskRow>(
      `UPDATE tasks SET status = 'running', lease_owner = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ?
        WHERE id = ? AND status IN ('queued','pending')
        RETURNING *`,
      owner,
      lease,
      timestamp,
      candidate.id,
    );
    if (claimed) {
      emitEvent(claimed.workspace_id, 'task.started', { taskId: claimed.id, agentKey: claimed.assigned_agent }, {
        taskId: claimed.id,
        workflowRunId: claimed.workflow_run_id,
        projectId: claimed.project_id,
      });
      if (claimed.workflow_run_id) {
        db().run(
          "UPDATE workflow_runs SET status = 'running', updated_at = ? WHERE id = ? AND status IN ('queued','draft','running')",
          timestamp,
          claimed.workflow_run_id,
        );
      }
      return claimed;
    }
  }
  return null;
}

export function completeTask(taskId: string, output: Record<string, unknown>): void {
  const timestamp = nowIso();
  const row = db().get<TaskRow>('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!row) return;
  db().run(
    `UPDATE tasks SET status = 'completed', output = ?, error = NULL, lease_owner = NULL, lease_expires_at = NULL,
      completed_at = ?, updated_at = ? WHERE id = ?`,
    JSON.stringify(output),
    timestamp,
    timestamp,
    taskId,
  );
  emitEvent(row.workspace_id, 'task.completed', { taskId, title: row.title }, {
    taskId,
    workflowRunId: row.workflow_run_id,
    projectId: row.project_id,
  });
  refreshWorkflow(row.workflow_run_id);
}

export function failTask(taskId: string, error: string, retryable = true): void {
  const row = db().get<TaskRow>('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!row) return;
  const timestamp = nowIso();
  const shouldRetry = retryable && row.attempts < row.max_attempts;
  if (shouldRetry) {
    const backoffMs = Math.min(60_000, 2 ** row.attempts * 1000);
    db().run(
      `UPDATE tasks SET status = 'queued', error = ?, lease_owner = NULL, lease_expires_at = NULL,
        available_at = ?, updated_at = ? WHERE id = ?`,
      error,
      new Date(Date.now() + backoffMs).toISOString(),
      timestamp,
      taskId,
    );
    emitEvent(row.workspace_id, 'task.retrying', { taskId, attempt: row.attempts, error }, { taskId, workflowRunId: row.workflow_run_id });
  } else {
    db().run(
      `UPDATE tasks SET status = 'failed', error = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`,
      error,
      timestamp,
      taskId,
    );
    emitEvent(row.workspace_id, 'task.failed', { taskId, error }, { taskId, workflowRunId: row.workflow_run_id });
    if (row.workflow_run_id) {
      db().run("UPDATE workflow_runs SET status = 'failed', updated_at = ?, completed_at = ? WHERE id = ?", timestamp, timestamp, row.workflow_run_id);
    }
  }
}

export function waitForApproval(taskId: string, approvalId: string, note: string): void {
  const row = db().get<TaskRow>('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!row) return;
  const timestamp = nowIso();
  db().run(
    `UPDATE tasks SET status = 'waiting_approval', output = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`,
    JSON.stringify({ approvalId, note }),
    timestamp,
    taskId,
  );
  if (row.workflow_run_id) {
    db().run("UPDATE workflow_runs SET status = 'waiting_approval', updated_at = ? WHERE id = ?", timestamp, row.workflow_run_id);
  }
  emitEvent(row.workspace_id, 'task.waiting_approval', { taskId, approvalId }, { taskId, workflowRunId: row.workflow_run_id });
}

export function resumeTaskAfterApproval(approvalId: string, approved: boolean): void {
  const rows = db().all<TaskRow>(
    "SELECT * FROM tasks WHERE status = 'waiting_approval' AND output LIKE ?",
    `%${approvalId}%`,
  );
  const timestamp = nowIso();
  for (const row of rows) {
    const output = parseJson<{ approvalId?: string }>(row.output, {});
    if (output.approvalId !== approvalId) continue;
    if (approved) {
      db().run(
        "UPDATE tasks SET status = 'queued', available_at = ?, updated_at = ?, input = ? WHERE id = ?",
        timestamp,
        timestamp,
        JSON.stringify({ ...parseJson<Record<string, unknown>>(row.input, {}), executedApprovalId: approvalId }),
        row.id,
      );
      if (row.workflow_run_id) {
        db().run("UPDATE workflow_runs SET status = 'running', updated_at = ? WHERE id = ?", timestamp, row.workflow_run_id);
      }
    } else {
      db().run("UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ?", timestamp, row.id);
      emitEvent(row.workspace_id, 'task.cancelled', { taskId: row.id, reason: 'approval_rejected' }, { taskId: row.id, workflowRunId: row.workflow_run_id });
    }
  }
}

export function heartbeatTask(taskId: string, owner: string): void {
  const lease = new Date(Date.now() + env.taskLeaseSeconds * 1000).toISOString();
  db().run(
    "UPDATE tasks SET lease_expires_at = ?, updated_at = ? WHERE id = ? AND lease_owner = ? AND status = 'running'",
    lease,
    nowIso(),
    taskId,
    owner,
  );
}

/** Recover tasks whose worker died mid-run. Called before each claim. */
export function requeueExpiredLeases(): number {
  const timestamp = nowIso();
  const expired = db().all<TaskRow>(
    "SELECT * FROM tasks WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?",
    timestamp,
  );
  for (const row of expired) {
    if (row.attempts >= row.max_attempts) {
      db().run("UPDATE tasks SET status = 'failed', error = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?", 'Lease expired; maximum attempts reached.', timestamp, row.id);
      if (row.workflow_run_id) {
        db().run("UPDATE workflow_runs SET status = 'failed', updated_at = ? WHERE id = ?", timestamp, row.workflow_run_id);
      }
    } else {
      db().run(
        "UPDATE tasks SET status = 'queued', error = ?, lease_owner = NULL, lease_expires_at = NULL, available_at = ?, updated_at = ? WHERE id = ?",
        'Recovered after lease expiry.',
        timestamp,
        timestamp,
        row.id,
      );
    }
  }
  return expired.length;
}

export function cancelTask(workspaceId: string, taskId: string, actorId: string): void {
  const timestamp = nowIso();
  const row = db().get<TaskRow>('SELECT * FROM tasks WHERE id = ? AND workspace_id = ?', taskId, workspaceId);
  if (!row) return;
  db().run("UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ?", timestamp, taskId);
  emitEvent(workspaceId, 'task.cancelled', { taskId, actorId }, { taskId, workflowRunId: row.workflow_run_id });
}

export function listTasks(workspaceId: string, limit = 100): TaskRow[] {
  return db().all<TaskRow>('SELECT * FROM tasks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?', workspaceId, limit);
}

export function refreshWorkflow(workflowRunId: string | null): void {
  if (!workflowRunId) return;
  const tasks = db().all<{ status: string }>('SELECT status FROM tasks WHERE workflow_run_id = ?', workflowRunId);
  if (tasks.length === 0) return;
  const timestamp = nowIso();
  const statuses = tasks.map((task) => task.status);
  if (statuses.every((status) => status === 'completed')) {
    db().run("UPDATE workflow_runs SET status = 'completed', updated_at = ?, completed_at = ? WHERE id = ?", timestamp, timestamp, workflowRunId);
    emitEvent(
      db().get<{ workspace_id: string }>('SELECT workspace_id FROM workflow_runs WHERE id = ?', workflowRunId)?.workspace_id ?? '',
      'workflow.completed',
      { workflowRunId },
      { workflowRunId },
    );
    return;
  }
  if (statuses.some((status) => status === 'failed')) {
    db().run("UPDATE workflow_runs SET status = 'failed', updated_at = ? WHERE id = ?", timestamp, workflowRunId);
  } else if (statuses.some((status) => status === 'waiting_approval')) {
    db().run("UPDATE workflow_runs SET status = 'waiting_approval', updated_at = ? WHERE id = ?", timestamp, workflowRunId);
  }
}
