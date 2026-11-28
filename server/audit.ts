import { randomUUID } from 'node:crypto';
import { db } from './context.js';
import { nowIso, parseJson } from './db/store.js';

export type AuditActor = { type: 'user' | 'agent' | 'worker' | 'system'; id?: string };

export function audit(
  workspaceId: string,
  actor: AuditActor,
  eventType: string,
  resourceType: string,
  resourceId: string | null,
  details: Record<string, unknown> = {},
): void {
  db().run(
    `INSERT INTO audit_events (id, workspace_id, actor_type, actor_id, event_type, resource_type, resource_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    workspaceId,
    actor.type,
    actor.id ?? null,
    eventType,
    resourceType,
    resourceId,
    JSON.stringify(details),
    nowIso(),
  );
}

export interface EventRefs {
  projectId?: string | null;
  workflowRunId?: string | null;
  taskId?: string | null;
  agentRunId?: string | null;
  workerId?: string | null;
  traceId?: string | null;
}

export function emitEvent(workspaceId: string, type: string, payload: Record<string, unknown>, refs: EventRefs = {}): void {
  db().run(
    `INSERT INTO events (id, workspace_id, type, project_id, workflow_run_id, task_id, agent_run_id, worker_id, trace_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    workspaceId,
    type,
    refs.projectId ?? null,
    refs.workflowRunId ?? null,
    refs.taskId ?? null,
    refs.agentRunId ?? null,
    refs.workerId ?? null,
    refs.traceId ?? randomUUID(),
    JSON.stringify(payload),
    nowIso(),
  );
}

export function listEvents(workspaceId: string, limit = 50, after?: string): Array<Record<string, unknown>> {
  const rows = after
    ? db().all<Record<string, unknown>>('SELECT * FROM events WHERE workspace_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT ?', workspaceId, after, limit)
    : db().all<Record<string, unknown>>('SELECT * FROM events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?', workspaceId, limit);
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    occurredAt: row.created_at,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    workflowRunId: row.workflow_run_id,
    taskId: row.task_id,
    agentRunId: row.agent_run_id,
    workerId: row.worker_id,
    traceId: row.trace_id,
    payload: parseJson(String(row.payload ?? '{}'), {}),
  }));
}

export function listAudit(workspaceId: string, limit = 100): Array<Record<string, unknown>> {
  const rows = db().all<Record<string, unknown>>(
    'SELECT * FROM audit_events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?',
    workspaceId,
    limit,
  );
  return rows.map((row) => ({
    id: row.id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    eventType: row.event_type,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    details: parseJson(String(row.details ?? '{}'), {}),
    createdAt: row.created_at,
  }));
}
