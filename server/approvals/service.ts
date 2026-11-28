import { randomUUID } from 'node:crypto';
import type { ActionType } from '../../shared/schemas.js';
import { db } from '../context.js';
import { hashApprovalPayload, stableStringify } from '../lib/crypto.js';
import { ApprovalRequiredError, HttpError, NotFoundError } from '../lib/errors.js';
import { nowIso, parseJson } from '../db/store.js';
import { policyFor } from './policy.js';
import { audit, emitEvent } from '../audit.js';
import { parseSettings } from '../workspaces/service.js';

export interface ApprovalRow {
  id: string;
  workspace_id: string;
  agent_run_id: string | null;
  action_type: ActionType;
  action_payload: string;
  payload_hash: string;
  target: string;
  side_effect: string;
  cost_amount: number;
  cost_currency: string;
  data_categories: string;
  reason: string;
  risk: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';
  reviewed_by: string | null;
  reviewed_at: string | null;
  note: string | null;
  expires_at: string;
  created_at: string;
  executed_at: string | null;
  execution_result: string | null;
}

export function serializeApproval(row: ApprovalRow) {
  const payload = parseJson<Record<string, unknown>>(row.action_payload, {});
  const policy = policyFor(row.action_type);
  return {
    id: row.id,
    actionType: row.action_type,
    payload,
    payloadHash: row.payload_hash,
    target: row.target,
    sideEffect: row.side_effect,
    cost: { amount: row.cost_amount, currency: row.cost_currency },
    dataCategories: parseJson<string[]>(row.data_categories, policy.dataCategories),
    reason: row.reason,
    risk: row.risk,
    highFriction: policy.highFriction,
    status: row.status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    note: row.note,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    executedAt: row.executed_at,
    executionResult: parseJson<Record<string, unknown> | null>(row.execution_result, null),
  };
}

export interface CreateApprovalInput {
  workspaceId: string;
  actionType: ActionType;
  payload: Record<string, unknown>;
  target: string;
  sideEffect: string;
  reason?: string;
  agentRunId?: string;
  costAmount?: number;
  costCurrency?: string;
  expiresMinutes?: number;
}

export function createApproval(input: CreateApprovalInput): { id: string; payloadHash: string; expiresAt: string; policy: ReturnType<typeof policyFor> } {
  const policy = policyFor(input.actionType);
  const payloadHash = hashApprovalPayload(input.payload);
  const expiresAt = new Date(Date.now() + (input.expiresMinutes ?? policy.expiryMinutes) * 60_000).toISOString();
  const id = randomUUID();
  db().run(
    `INSERT INTO approvals (id, workspace_id, agent_run_id, action_type, action_payload, payload_hash, target, side_effect,
      cost_amount, cost_currency, data_categories, reason, risk, status, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    id,
    input.workspaceId,
    input.agentRunId ?? null,
    input.actionType,
    stableStringify(input.payload),
    payloadHash,
    input.target,
    input.sideEffect,
    input.costAmount ?? 0,
    input.costCurrency ?? 'USD',
    JSON.stringify(policy.dataCategories),
    input.reason ?? policy.reason,
    policy.risk,
    expiresAt,
    nowIso(),
  );
  audit(input.workspaceId, { type: 'agent', id: input.agentRunId }, 'approval.requested', 'approval', id, {
    actionType: input.actionType,
    target: input.target,
    payloadHash,
  });
  emitEvent(input.workspaceId, 'approval.requested', { approvalId: id, actionType: input.actionType, target: input.target });
  return { id, payloadHash, expiresAt, policy };
}

export function listApprovals(workspaceId: string, status?: string) {
  const rows = status
    ? db().all<ApprovalRow>('SELECT * FROM approvals WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC', workspaceId, status)
    : db().all<ApprovalRow>('SELECT * FROM approvals WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100', workspaceId);
  return rows.map((row) => {
    if (row.status === 'pending' && row.expires_at <= nowIso()) {
      db().run("UPDATE approvals SET status = 'expired' WHERE id = ?", row.id);
      return serializeApproval({ ...row, status: 'expired' });
    }
    return serializeApproval(row);
  });
}

export function getApproval(workspaceId: string, id: string): ApprovalRow {
  const row = db().get<ApprovalRow>('SELECT * FROM approvals WHERE workspace_id = ? AND id = ?', workspaceId, id);
  if (!row) throw new NotFoundError('Approval not found.');
  return row;
}

export function decideApproval(input: {
  workspaceId: string;
  approvalId: string;
  userId: string;
  decision: 'approve' | 'reject';
  note?: string;
}) {
  const row = getApproval(input.workspaceId, input.approvalId);
  if (row.status === 'approved' && input.decision === 'approve') return serializeApproval(row);
  if (row.status !== 'pending') {
    throw new HttpError(409, `This approval is already ${row.status} and cannot be changed.`, 'approval_not_pending');
  }
  if (row.expires_at <= nowIso()) {
    db().run("UPDATE approvals SET status = 'expired' WHERE id = ?", row.id);
    throw new HttpError(409, 'This approval expired. A new approval is required.', 'approval_expired');
  }
  const status = input.decision === 'approve' ? 'approved' : 'rejected';
  db().run(
    'UPDATE approvals SET status = ?, reviewed_by = ?, reviewed_at = ?, note = ? WHERE id = ?',
    status,
    input.userId,
    nowIso(),
    input.note ?? null,
    row.id,
  );
  audit(input.workspaceId, { type: 'user', id: input.userId }, `approval.${status}`, 'approval', row.id, {
    actionType: row.action_type,
    payloadHash: row.payload_hash,
  });
  emitEvent(input.workspaceId, `approval.${status}`, { approvalId: row.id, actionType: row.action_type });
  return serializeApproval({ ...row, status, reviewed_by: input.userId, reviewed_at: nowIso(), note: input.note ?? null });
}

/**
 * The enforcement point. Recomputes the canonical payload hash and checks the
 * approval is still approved, unexpired and in the same workspace.
 */
export function assertApprovedAction(input: {
  workspaceId: string;
  actionType: ActionType;
  payload: Record<string, unknown>;
  approvalId?: string;
}): ApprovalRow {
  const rows = input.approvalId
    ? db().all<ApprovalRow>('SELECT * FROM approvals WHERE workspace_id = ? AND id = ?', input.workspaceId, input.approvalId)
    : db().all<ApprovalRow>(
        "SELECT * FROM approvals WHERE workspace_id = ? AND action_type = ? AND status = 'approved' ORDER BY reviewed_at DESC LIMIT 20",
        input.workspaceId,
        input.actionType,
      );
  const currentHash = hashApprovalPayload(input.payload);
  for (const row of rows) {
    if (row.payload_hash !== currentHash) continue;
    if (row.expires_at <= nowIso()) {
      db().run("UPDATE approvals SET status = 'expired' WHERE id = ?", row.id);
      continue;
    }
    return row;
  }
  throw new ApprovalRequiredError(
    input.approvalId
      ? 'The approved action does not match this exact payload, or it has expired.'
      : 'No valid approval matches this exact action payload.',
  );
}

export function assertExecutionAllowed(workspaceId: string): void {
  const workspace = db().get<{ settings: string }>('SELECT settings FROM workspaces WHERE id = ?', workspaceId);
  if (!workspace) throw new NotFoundError('Workspace not found.');
  const settings = parseSettings(workspace.settings);
  if (settings.automation_paused) {
    throw new HttpError(423, 'All automation is paused. Resume automation before executing external actions.', 'automation_paused');
  }
  if (!settings.approval_mode) {
    throw new HttpError(403, 'Approval mode is disabled for this workspace; external actions are blocked by policy.', 'approval_mode_off');
  }
}

export function markApprovalExecuted(approvalId: string, result: Record<string, unknown>): void {
  db().run(
    'UPDATE approvals SET executed_at = ?, execution_result = ? WHERE id = ?',
    nowIso(),
    JSON.stringify(result),
    approvalId,
  );
}
