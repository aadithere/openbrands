import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { env } from '../env.js';
import { nowIso, parseJson } from '../db/store.js';
import { hashToken, randomToken } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { audit, emitEvent } from '../audit.js';

export interface WorkerRow {
  id: string;
  workspace_id: string;
  name: string;
  platform: string;
  version: string;
  capabilities: string;
  token_hash: string;
  status: string;
  last_heartbeat: string | null;
  paired_at: string;
  revoked_at: string | null;
}

export interface JobRow {
  id: string;
  workspace_id: string;
  worker_id: string | null;
  task_id: string | null;
  kind: string;
  payload: string;
  status: string;
  lease_expires_at: string | null;
  result: string | null;
  error: string | null;
  logs: string;
  created_at: string;
  updated_at: string;
}

function codeFor(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

export function createPairingCode(workspaceId: string, userId: string): { code: string; expiresAt: string } {
  const code = codeFor();
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  db().run(
    'INSERT INTO pairing_codes (id, workspace_id, code_hash, expires_at, used_at, created_by, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
    randomUUID(),
    workspaceId,
    hashToken(code),
    expiresAt,
    userId,
    nowIso(),
  );
  audit(workspaceId, { type: 'user', id: userId }, 'worker.pairing_code_created', 'worker', null, { expiresAt });
  return { code, expiresAt };
}

export function pairWorker(input: { code: string; name: string; platform: string; version?: string; capabilities?: string[] }) {
  const hash = hashToken(input.code.trim().toUpperCase());
  const pairing = db().get<{ id: string; workspace_id: string; expires_at: string; used_at: string | null }>(
    'SELECT id, workspace_id, expires_at, used_at FROM pairing_codes WHERE code_hash = ?',
    hash,
  );
  if (!pairing) throw new HttpError(401, 'Pairing code is invalid.', 'invalid_pairing_code');
  if (pairing.used_at) throw new HttpError(409, 'Pairing code has already been used.', 'pairing_code_used');
  if (pairing.expires_at <= nowIso()) throw new HttpError(410, 'Pairing code has expired. Generate a new one.', 'pairing_code_expired');

  const workerId = randomUUID();
  const token = randomToken(48);
  const timestamp = nowIso();
  db().transaction(() => {
    db().run(
      `INSERT INTO workers (id, workspace_id, name, platform, version, capabilities, token_hash, status, last_heartbeat, paired_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'online', ?, ?)`,
      workerId,
      pairing.workspace_id,
      input.name,
      input.platform,
      input.version ?? '',
      JSON.stringify(input.capabilities ?? []),
      hashToken(token),
      timestamp,
      timestamp,
    );
    db().run('UPDATE pairing_codes SET used_at = ? WHERE id = ?', timestamp, pairing.id);
  });
  audit(pairing.workspace_id, { type: 'worker', id: workerId }, 'worker.paired', 'worker', workerId, { name: input.name, platform: input.platform });
  emitEvent(pairing.workspace_id, 'worker.paired', { workerId, name: input.name }, { workerId });
  return { workerId, token, workspaceId: pairing.workspace_id };
}

export function authenticateWorker(token: string): WorkerRow {
  const worker = db().get<WorkerRow>('SELECT * FROM workers WHERE token_hash = ?', hashToken(token));
  if (!worker) throw new HttpError(401, 'Worker token is invalid.', 'invalid_worker_token');
  if (worker.revoked_at) throw new HttpError(403, 'This worker has been revoked. Pair it again to reconnect.', 'worker_revoked');
  const timestamp = nowIso();
  db().run("UPDATE workers SET last_heartbeat = ?, status = 'online' WHERE id = ?", timestamp, worker.id);
  return { ...worker, last_heartbeat: timestamp };
}

export function enqueueJob(input: { workspaceId: string; kind: string; payload: Record<string, unknown>; taskId?: string | null }): JobRow {
  const id = randomUUID();
  const timestamp = nowIso();
  db().run(
    `INSERT INTO worker_jobs (id, workspace_id, worker_id, task_id, kind, payload, status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, ?, 'queued', ?, ?)`,
    id,
    input.workspaceId,
    input.taskId ?? null,
    input.kind,
    JSON.stringify(input.payload),
    timestamp,
    timestamp,
  );
  emitEvent(input.workspaceId, 'worker.job_queued', { jobId: id, kind: input.kind }, { taskId: input.taskId ?? null });
  return db().get<JobRow>('SELECT * FROM worker_jobs WHERE id = ?', id)!;
}

export function claimJob(worker: WorkerRow): JobRow | null {
  const timestamp = nowIso();
  const lease = new Date(Date.now() + env.workerJobLeaseSeconds * 1000).toISOString();
  const job = db().get<JobRow>(
    `UPDATE worker_jobs SET status = 'running', worker_id = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = (SELECT id FROM worker_jobs WHERE workspace_id = ? AND status = 'queued' ORDER BY created_at LIMIT 1)
      RETURNING *`,
    worker.id,
    lease,
    timestamp,
    worker.workspace_id,
  );
  return job ?? null;
}

export function completeJob(workerId: string, jobId: string, result: unknown, error?: string, logs?: string[]): void {
  const job = db().get<JobRow>('SELECT * FROM worker_jobs WHERE id = ? AND worker_id = ?', jobId, workerId);
  if (!job) throw new HttpError(404, 'Job not found for this worker.', 'job_not_found');
  const timestamp = nowIso();
  db().run(
    'UPDATE worker_jobs SET status = ?, result = ?, error = ?, logs = ?, lease_expires_at = NULL, updated_at = ? WHERE id = ?',
    error ? 'failed' : 'succeeded',
    JSON.stringify(result ?? null),
    error ?? null,
    JSON.stringify(logs ?? []),
    timestamp,
    jobId,
  );
  emitEvent(job.workspace_id, error ? 'worker.job_failed' : 'worker.job_completed', { jobId, kind: job.kind, error: error ?? null }, {
    workerId,
    taskId: job.task_id,
  });
}

export function releaseExpiredJobs(): void {
  db().run(
    "UPDATE worker_jobs SET status = 'queued', worker_id = NULL, lease_expires_at = NULL, updated_at = ? WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < ?",
    nowIso(),
    nowIso(),
  );
}

export function listWorkers(workspaceId: string) {
  const rows = db().all<WorkerRow>('SELECT * FROM workers WHERE workspace_id = ? ORDER BY paired_at DESC', workspaceId);
  const onlineCutoff = Date.now() - 90_000;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    platform: row.platform,
    version: row.version,
    capabilities: parseJson<string[]>(row.capabilities, []),
    revoked: Boolean(row.revoked_at),
    online: !row.revoked_at && Boolean(row.last_heartbeat && Date.parse(row.last_heartbeat) > onlineCutoff),
    lastHeartbeat: row.last_heartbeat,
    pairedAt: row.paired_at,
  }));
}

export function revokeWorker(workspaceId: string, workerId: string, userId: string): void {
  const worker = db().get<WorkerRow>('SELECT * FROM workers WHERE id = ? AND workspace_id = ?', workerId, workspaceId);
  if (!worker) throw new HttpError(404, 'Worker not found.', 'worker_not_found');
  const timestamp = nowIso();
  db().run("UPDATE workers SET revoked_at = ?, status = 'revoked', token_hash = ? WHERE id = ?", timestamp, hashToken(randomToken(24)), workerId);
  db().run("UPDATE worker_jobs SET status = 'queued', worker_id = NULL, lease_expires_at = NULL WHERE worker_id = ? AND status = 'running'", workerId);
  audit(workspaceId, { type: 'user', id: userId }, 'worker.revoked', 'worker', workerId, { name: worker.name });
  emitEvent(workspaceId, 'worker.revoked', { workerId }, { workerId });
}

export function workerJobSummary(workspaceId: string) {
  return db().all<JobRow>('SELECT * FROM worker_jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 30', workspaceId).map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    workerId: row.worker_id,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}
