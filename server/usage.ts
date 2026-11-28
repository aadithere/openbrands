import { randomUUID } from 'node:crypto';
import { db } from './context.js';
import { nowIso } from './db/store.js';

export function recordUsage(input: {
  workspaceId: string;
  agentRunId?: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  costUsd: number;
}): void {
  db().run(
    `INSERT INTO usage_events (id, workspace_id, agent_run_id, provider, model, input_tokens, output_tokens, estimated, cost_usd, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    input.workspaceId,
    input.agentRunId ?? null,
    input.provider,
    input.model,
    input.inputTokens,
    input.outputTokens,
    input.estimated,
    input.costUsd,
    nowIso(),
  );
}

export function usageSummary(workspaceId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const rows = db().all<{ provider: string; model: string; input_tokens: number; output_tokens: number; cost_usd: number; calls: number }>(
    `SELECT provider, model, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd, COUNT(*) AS calls
       FROM usage_events WHERE workspace_id = ? AND created_at >= ? GROUP BY provider, model ORDER BY cost_usd DESC`,
    workspaceId,
    monthStart.toISOString(),
  );
  const total = rows.reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
  return {
    since: monthStart.toISOString(),
    totalUsd: Math.round(total * 1_000_000) / 1_000_000,
    byModel: rows.map((row) => ({
      provider: row.provider,
      model: row.model,
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      costUsd: Number(row.cost_usd ?? 0),
      calls: Number(row.calls ?? 0),
    })),
  };
}

export function monthSpend(workspaceId: string): number {
  return usageSummary(workspaceId).totalUsd;
}
