import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { HttpError } from '../lib/errors.js';
import { saveArtifact } from '../artifacts.js';
import { createApproval } from '../approvals/service.js';
import { createLead } from '../leads/service.js';
import type { ActionType } from '../../shared/schemas.js';
import { getAgentDefinition } from '../agents/registry.js';
import { emitEvent } from '../audit.js';
import { redact } from '../lib/crypto.js';

export interface ToolContext {
  workspaceId: string;
  agentRunId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  agentKey: string;
}

function toolRecord(ctx: ToolContext, toolName: string, risk: string, input: Record<string, unknown>, output: Record<string, unknown> | null, error: string | null, durationMs: number) {
  db().run(
    `INSERT INTO tool_calls (id, workspace_id, agent_run_id, tool_name, risk, sanitized_input, result, error, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    ctx.workspaceId,
    ctx.agentRunId ?? null,
    toolName,
    risk,
    JSON.stringify(redact(input)),
    JSON.stringify(output ?? {}),
    error,
    durationMs,
    nowIso(),
  );
}

const handlers: Record<string, { risk: string; run: (input: Record<string, unknown>, ctx: ToolContext) => Record<string, unknown> }> = {
  read_workspace_context: {
    risk: 'read',
    run: (_input, ctx) => ({
      workspace: db().get<Record<string, unknown>>('SELECT * FROM workspaces WHERE id = ?', ctx.workspaceId),
      project: ctx.projectId ? db().get<Record<string, unknown>>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?', ctx.projectId, ctx.workspaceId) : null,
    }),
  },
  save_artifact: {
    risk: 'write',
    run: (input, ctx) => {
      const artifact = saveArtifact({
        workspaceId: ctx.workspaceId,
        projectId: (input.projectId as string | undefined) ?? ctx.projectId,
        agentRunId: ctx.agentRunId ?? null,
        name: String(input.name ?? 'artifact.md'),
        artifactType: String(input.artifactType ?? 'document'),
        content: String(input.content ?? ''),
        mimeType: String(input.mimeType ?? 'text/markdown'),
        metadata: (input.metadata as Record<string, unknown> | undefined) ?? {},
      });
      return { artifactId: artifact.id, name: artifact.name, sizeBytes: artifact.size_bytes };
    },
  },
  save_document: {
    risk: 'write',
    run: (input, ctx) => {
      const artifact = saveArtifact({
        workspaceId: ctx.workspaceId,
        projectId: (input.projectId as string | undefined) ?? ctx.projectId,
        agentRunId: ctx.agentRunId ?? null,
        name: String(input.name ?? 'document.md'),
        artifactType: 'document',
        content: String(input.content ?? ''),
        mimeType: 'text/markdown',
      });
      return { artifactId: artifact.id, name: artifact.name };
    },
  },
  read_theme_library: {
    risk: 'read',
    run: (input) => ({ themeId: input.themeId ?? null }),
  },
  request_approval: {
    risk: 'write',
    run: (input, ctx) => {
      const approval = createApproval({
        workspaceId: ctx.workspaceId,
        actionType: String(input.actionType) as ActionType,
        payload: (input.payload as Record<string, unknown>) ?? {},
        target: String(input.target ?? ''),
        sideEffect: String(input.sideEffect ?? ''),
        reason: input.reason ? String(input.reason) : undefined,
        agentRunId: ctx.agentRunId ?? undefined,
        costAmount: typeof input.costAmount === 'number' ? input.costAmount : 0,
      });
      return { approvalId: approval.id, payloadHash: approval.payloadHash, expiresAt: approval.expiresAt };
    },
  },
  create_content_item: {
    risk: 'write',
    run: (input, ctx) => {
      const id = randomUUID();
      const timestamp = nowIso();
      db().run(
        `INSERT INTO content_items (id, workspace_id, project_id, title, content_type, channel, status, caption, script, scheduled_at, metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'idea', ?, ?, ?, ?, ?, ?)`,
        id,
        ctx.workspaceId,
        ctx.projectId ?? null,
        String(input.title ?? 'Untitled'),
        String(input.contentType ?? 'post'),
        String(input.channel ?? 'instagram'),
        String(input.caption ?? ''),
        String(input.script ?? ''),
        input.scheduledAt ? String(input.scheduledAt) : null,
        JSON.stringify(input.metadata ?? {}),
        timestamp,
        timestamp,
      );
      emitEvent(ctx.workspaceId, 'content.created', { contentItemId: id }, { projectId: ctx.projectId ?? null });
      return { contentItemId: id };
    },
  },
  update_lead_stage: {
    risk: 'write',
    run: (input, ctx) => {
      db().run('UPDATE leads SET stage = ?, updated_at = ? WHERE workspace_id = ? AND id = ?', String(input.stage), nowIso(), ctx.workspaceId, String(input.leadId));
      return { updated: true };
    },
  },
  save_outreach_draft: {
    risk: 'write',
    run: (input, ctx) => {
      const id = randomUUID();
      const timestamp = nowIso();
      db().run(
        `INSERT INTO outreach_drafts (id, workspace_id, lead_id, channel, subject, body, status, permission_basis, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
        id,
        ctx.workspaceId,
        String(input.leadId),
        String(input.channel ?? 'email'),
        String(input.subject ?? ''),
        String(input.body ?? ''),
        String(input.permissionBasis ?? ''),
        timestamp,
        timestamp,
      );
      db().run("UPDATE leads SET stage = 'draft_ready', updated_at = ? WHERE workspace_id = ? AND id = ?", timestamp, ctx.workspaceId, String(input.leadId));
      return { draftId: id };
    },
  },
  save_lead_record: {
    risk: 'write',
    run: (input, ctx) => {
      const result = createLead(ctx.workspaceId, input as never, String(input.source ?? 'research'));
      return { leadId: result.lead.id, created: result.created };
    },
  },
  save_qa_report: {
    risk: 'write',
    run: (input, ctx) => {
      const artifact = saveArtifact({
        workspaceId: ctx.workspaceId,
        projectId: ctx.projectId ?? null,
        agentRunId: ctx.agentRunId ?? null,
        name: String(input.name ?? 'qa-report.md'),
        artifactType: 'qa_report',
        content: String(input.content ?? ''),
        mimeType: 'text/markdown',
      });
      return { artifactId: artifact.id };
    },
  },
};

const UNIVERSAL = ['read_workspace_context', 'save_artifact', 'save_document', 'request_approval'];

export function allowedTools(agentKey: string): string[] {
  return getAgentDefinition(agentKey)?.allowedTools ?? [];
}

/** Executes a registered tool only if the calling agent's allowlist includes it. */
export function invokeTool(toolName: string, input: Record<string, unknown>, ctx: ToolContext): Record<string, unknown> {
  const allowed = allowedTools(ctx.agentKey);
  if (!allowed.includes(toolName) && !UNIVERSAL.includes(toolName)) {
    throw new HttpError(403, `Agent ${ctx.agentKey} is not allowed to call ${toolName}.`, 'tool_not_allowed');
  }
  const handler = handlers[toolName];
  if (!handler) throw new HttpError(501, `Tool ${toolName} is not registered.`, 'tool_unavailable');
  const started = Date.now();
  try {
    const output = handler.run(input, ctx);
    toolRecord(ctx, toolName, handler.risk, input, output, null, Date.now() - started);
    return output;
  } catch (error) {
    toolRecord(ctx, toolName, handler.risk, input, null, (error as Error).message, Date.now() - started);
    throw error;
  }
}

export function parseToolOutput(value: string): Record<string, unknown> {
  return parseJson<Record<string, unknown>>(value, {});
}

export function toolCatalog(): Array<{ name: string; risk: string }> {
  return Object.entries(handlers).map(([name, handler]) => ({ name, risk: handler.risk }));
}
