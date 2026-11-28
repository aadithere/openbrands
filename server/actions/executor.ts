import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { HttpError } from '../lib/errors.js';
import { hashApprovalPayload } from '../lib/crypto.js';
import { assertExecutionAllowed, getApproval, markApprovalExecuted } from '../approvals/service.js';
import { audit, emitEvent } from '../audit.js';
import { publishInstagram, sendEmail, sendWhatsAppTemplate, unsupportedActionReason } from '../integrations/actions.js';
import { normalizeAddress, isSuppressed } from '../outreach/suppression.js';
import type { OutreachChannel } from '../../shared/schemas.js';

export interface ExecuteResult {
  status: 'succeeded' | 'failed' | 'blocked';
  providerRef?: string;
  detail: string;
}

function existingAction(idempotencyKey: string) {
  return db().get<{ id: string; status: string; result: string; error: string | null; provider_ref: string | null }>(
    'SELECT id, status, result, error, provider_ref FROM external_actions WHERE idempotency_key = ?',
    idempotencyKey,
  );
}

/**
 * Executes an approved external action. The approval payload hash is recomputed
 * here; any change to target, body or amount invalidates the approval.
 */
export async function executeApproval(input: {
  workspaceId: string;
  approvalId: string;
  userId: string;
  idempotencyKey?: string;
}): Promise<ExecuteResult> {
  const approval = getApproval(input.workspaceId, input.approvalId);
  if (approval.status !== 'approved') {
    throw new HttpError(403, `Approval is ${approval.status}; only an approved action can execute.`, 'approval_not_approved');
  }
  if (approval.expires_at <= nowIso()) {
    throw new HttpError(409, 'This approval expired before execution. Request a new approval.', 'approval_expired');
  }
  assertExecutionAllowed(input.workspaceId);

  const payload = parseJson<Record<string, unknown>>(approval.action_payload, {});
  if (hashApprovalPayload(payload) !== approval.payload_hash) {
    throw new HttpError(409, 'Stored approval payload does not match its hash. Execution denied.', 'approval_hash_mismatch');
  }

  const idempotencyKey = input.idempotencyKey ?? `approval:${approval.id}`;
  const prior = existingAction(idempotencyKey);
  if (prior) {
    return {
      status: prior.status === 'succeeded' ? 'succeeded' : prior.status === 'blocked' ? 'blocked' : 'failed',
      providerRef: prior.provider_ref ?? undefined,
      detail: `Idempotent replay of an earlier execution (${prior.status}).`,
    };
  }

  const channel = String(payload.channel ?? 'email') as OutreachChannel;
  const to = String(payload.to ?? payload.recipient ?? '');
  if (['outreach.send', 'email.send'].includes(approval.action_type)) {
    if (!to) throw new HttpError(400, 'Approval payload has no recipient.', 'missing_recipient');
    const address = normalizeAddress(channel, to);
    if (isSuppressed(input.workspaceId, channel, address)) {
      const result: ExecuteResult = { status: 'blocked', detail: 'Recipient is on the suppression list. Nothing was sent.' };
      record(approval.id, input.workspaceId, approval.action_type, approval.payload_hash, idempotencyKey, result, null);
      return result;
    }
  }

  let outcome: ExecuteResult;
  if (approval.action_type === 'outreach.send' || approval.action_type === 'email.send') {
    if (channel === 'whatsapp') {
      const templateName = String(payload.templateName ?? '');
      if (!templateName) {
        outcome = { status: 'blocked', detail: 'WhatsApp sends require an approved template name and an opted-in recipient.' };
      } else {
        const sent = await sendWhatsAppTemplate({
          workspaceId: input.workspaceId,
          to,
          templateName,
          languageCode: payload.languageCode ? String(payload.languageCode) : undefined,
          parameters: Array.isArray(payload.parameters) ? payload.parameters.map(String) : undefined,
        });
        outcome = sent.ok
          ? { status: 'succeeded', providerRef: sent.providerRef, detail: sent.detail }
          : { status: 'failed', detail: sent.reason };
      }
    } else if (channel !== 'email') {
      outcome = { status: 'blocked', detail: `No sending connector is enabled for ${channel}. Draft remains unsent.` };
    } else {
      const sent = await sendEmail({
        workspaceId: input.workspaceId,
        to,
        subject: String(payload.subject ?? '(no subject)'),
        body: String(payload.body ?? ''),
        from: payload.from ? String(payload.from) : undefined,
      });
      if (sent.ok) {
        outcome = { status: 'succeeded', providerRef: sent.providerRef, detail: sent.detail };
        if (payload.draftId) {
          db().run("UPDATE outreach_drafts SET status = 'sent', sent_at = ?, updated_at = ? WHERE workspace_id = ? AND id = ?", nowIso(), nowIso(), input.workspaceId, String(payload.draftId));
        }
        if (payload.leadId) {
          db().run("UPDATE leads SET stage = 'contacted', updated_at = ? WHERE workspace_id = ? AND id = ?", nowIso(), input.workspaceId, String(payload.leadId));
        }
      } else {
        outcome = { status: 'failed', detail: sent.reason };
      }
    }
  } else if (approval.action_type === 'social.publish' || approval.action_type === 'media.publish') {
    const provider = String(payload.provider ?? 'instagram');
    if (provider !== 'instagram') {
      outcome = { status: 'blocked', detail: `Publishing to ${provider} is not supported by an enabled adapter.` };
    } else {
      const published = await publishInstagram({
        workspaceId: input.workspaceId,
        caption: String(payload.caption ?? ''),
        mediaUrl: String(payload.mediaUrl ?? ''),
      });
      outcome = published.ok
        ? { status: 'succeeded', providerRef: published.providerRef, detail: published.detail }
        : { status: 'failed', detail: published.reason };
      if (published.ok && payload.queueId) {
        db().run(
          "UPDATE publishing_queue SET status = 'published', provider_post_id = ?, updated_at = ? WHERE workspace_id = ? AND id = ?",
          published.providerRef,
          nowIso(),
          input.workspaceId,
          String(payload.queueId),
        );
      }
    }
  } else {
    outcome = { status: 'blocked', detail: unsupportedActionReason(approval.action_type) };
  }

  record(approval.id, input.workspaceId, approval.action_type, approval.payload_hash, idempotencyKey, outcome, input.userId);
  if (outcome.status === 'succeeded') markApprovalExecuted(approval.id, { status: outcome.status, providerRef: outcome.providerRef ?? null, detail: outcome.detail });
  audit(input.workspaceId, { type: 'user', id: input.userId }, `action.${outcome.status}`, 'external_action', idempotencyKey, {
    actionType: approval.action_type,
    providerRef: outcome.providerRef ?? null,
  });
  emitEvent(input.workspaceId, `action.${outcome.status}`, { actionType: approval.action_type, approvalId: approval.id, detail: outcome.detail });
  return outcome;
}

function record(
  approvalId: string,
  workspaceId: string,
  actionType: string,
  requestHash: string,
  idempotencyKey: string,
  outcome: ExecuteResult,
  actorId: string | null,
): void {
  db().run(
    `INSERT INTO external_actions (id, workspace_id, approval_id, action_type, idempotency_key, provider, status, request_hash, provider_ref, result, error, created_at, executed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    workspaceId,
    approvalId,
    actionType,
    idempotencyKey,
    actionType.split('.')[0],
    outcome.status,
    requestHash,
    outcome.providerRef ?? null,
    JSON.stringify({ detail: outcome.detail, actorId }),
    outcome.status === 'failed' ? outcome.detail : null,
    nowIso(),
    nowIso(),
  );
}
