import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso } from '../db/store.js';
import type { OutreachChannel } from '../../shared/schemas.js';

export function normalizeAddress(channel: OutreachChannel, address: string): string {
  if (channel === 'email') return address.trim().toLowerCase();
  return address.replace(/[^\d+]/g, '').replace(/^\+?/, '+');
}

export function isSuppressed(workspaceId: string, channel: OutreachChannel, address: string): boolean {
  const normalized = normalizeAddress(channel, address);
  if (!normalized) return false;
  const row = db().get<{ id: string }>(
    'SELECT id FROM suppression_entries WHERE channel = ? AND address_normalized = ? AND workspace_id IN (?, ?)',
    channel,
    normalized,
    workspaceId,
    '',
  );
  return Boolean(row);
}

export function addSuppression(input: {
  workspaceId: string;
  channel: OutreachChannel;
  address: string;
  reason: string;
  actorId?: string;
  global?: boolean;
}) {
  const normalized = normalizeAddress(input.channel, input.address);
  if (!normalized) throw new Error('A valid address or number is required.');
  const id = randomUUID();
  db().run(
    `INSERT INTO suppression_entries (id, workspace_id, channel, address_normalized, reason, created_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, channel, address_normalized) DO UPDATE SET reason = excluded.reason`,
    id,
    input.global ? '' : input.workspaceId,
    input.channel,
    normalized,
    input.reason,
    nowIso(),
    input.actorId ?? null,
  );
  db().run("UPDATE leads SET opted_out = 1, stage = 'suppressed', updated_at = ? WHERE workspace_id = ? AND lower(email) = ?", nowIso(), input.workspaceId, normalized);
  return { id, channel: input.channel, address: normalized, reason: input.reason, createdAt: nowIso() };
}

export function listSuppression(workspaceId: string) {
  return db().all<{ id: string; channel: string; address_normalized: string; reason: string; created_at: string }>(
    'SELECT id, channel, address_normalized, reason, created_at FROM suppression_entries WHERE workspace_id IN (?, ?) ORDER BY created_at DESC',
    workspaceId,
    '',
  ).map((row) => ({
    id: row.id,
    channel: row.channel,
    address: row.address_normalized,
    reason: row.reason,
    createdAt: row.created_at,
  }));
}
