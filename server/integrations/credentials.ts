import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { openSecret, sealSecret } from '../lib/crypto.js';
import { detectCommand } from '../models/cli.js';
import type { IntegrationProvider } from '../../shared/schemas.js';

export interface IntegrationRow {
  id: string;
  workspace_id: string;
  provider: IntegrationProvider;
  account_label: string;
  status: string;
  scopes: string;
  secret_ref: string | null;
  metadata: string;
  last_checked_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

const envMap: Record<IntegrationProvider, () => Record<string, string>> = {
  openai: () => ({ apiKey: process.env.OPENAI_API_KEY ?? '' }),
  anthropic: () => ({ apiKey: process.env.ANTHROPIC_API_KEY ?? '' }),
  gemini: () => ({ apiKey: process.env.GOOGLE_AI_API_KEY ?? process.env.GEMINI_API_KEY ?? '' }),
  openrouter: () => ({ apiKey: process.env.OPENROUTER_API_KEY ?? '' }),
  nvidia: () => ({ apiKey: process.env.NVIDIA_API_KEY ?? process.env.NVIDIA_NIM_API_KEY ?? '' }),
  claude_code: () => ({ command: process.env.CLAUDE_CODE_BIN ?? detectCommand('claude') ?? '' }),
  codex: () => ({ command: process.env.CODEX_BIN ?? detectCommand('codex') ?? '' }),
  notion: () => ({ token: process.env.NOTION_TOKEN ?? process.env.NOTION_API_KEY ?? '' }),
  ollama: () => ({ baseUrl: process.env.OLLAMA_BASE_URL ?? '' }),
  apollo: () => ({ apiKey: process.env.APOLLO_API_KEY ?? '' }),
  meta: () => ({
    appId: process.env.META_APP_ID ?? '',
    appSecret: process.env.META_APP_SECRET ?? '',
    accessToken: process.env.META_ACCESS_TOKEN ?? '',
  }),
  instagram: () => ({
    accessToken: process.env.INSTAGRAM_ACCESS_TOKEN ?? process.env.META_ACCESS_TOKEN ?? '',
    igUserId: process.env.INSTAGRAM_USER_ID ?? '',
  }),
  whatsapp: () => ({
    accessToken: process.env.WHATSAPP_TOKEN ?? process.env.META_ACCESS_TOKEN ?? '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? '',
  }),
  resend: () => ({ apiKey: process.env.RESEND_API_KEY ?? '', from: process.env.RESEND_FROM ?? '' }),
  supabase: () => ({
    url: process.env.SUPABASE_URL ?? '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  }),
};

export function workspaceCredentials(workspaceId: string, provider: IntegrationProvider): Record<string, string> | null {
  const secret = db().get<{ ciphertext: string; iv: string; tag: string }>(
    'SELECT ciphertext, iv, tag FROM secrets WHERE workspace_id = ? AND name = ?',
    workspaceId,
    `integration:${provider}`,
  );
  if (secret) {
    try {
      const parsed = JSON.parse(openSecret(secret)) as Record<string, string>;
      if (Object.values(parsed).some((value) => value.trim())) return parsed;
    } catch {
      return null;
    }
  }
  const fromEnv = envMap[provider]();
  const hasValue = Object.values(fromEnv).some((value) => value.trim());
  if (!hasValue) return null;
  if (provider === 'ollama') return fromEnv;
  return fromEnv;
}

export function saveIntegrationCredentials(input: {
  workspaceId: string;
  provider: IntegrationProvider;
  accountLabel?: string;
  credentials: Record<string, string>;
}): IntegrationRow {
  const cleaned = Object.fromEntries(
    Object.entries(input.credentials)
      .map(([key, value]) => [key, String(value).trim()])
      .filter(([, value]) => value.length > 0),
  );
  if (Object.keys(cleaned).length === 0) throw new Error('At least one credential value is required.');
  const sealed = sealSecret(JSON.stringify(cleaned));
  const timestamp = nowIso();
  db().transaction(() => {
    const existing = db().get<{ id: string }>('SELECT id FROM secrets WHERE workspace_id = ? AND name = ?', input.workspaceId, `integration:${input.provider}`);
    if (existing) {
      db().run(
        'UPDATE secrets SET ciphertext = ?, iv = ?, tag = ?, updated_at = ? WHERE id = ?',
        sealed.ciphertext,
        sealed.iv,
        sealed.tag,
        timestamp,
        existing.id,
      );
    } else {
      db().run(
        'INSERT INTO secrets (id, workspace_id, name, ciphertext, iv, tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        randomUUID(),
        input.workspaceId,
        `integration:${input.provider}`,
        sealed.ciphertext,
        sealed.iv,
        sealed.tag,
        timestamp,
        timestamp,
      );
    }
    const row = db().get<IntegrationRow>('SELECT * FROM integrations WHERE workspace_id = ? AND provider = ?', input.workspaceId, input.provider);
    if (row) {
      db().run(
        "UPDATE integrations SET account_label = ?, status = 'connected_unverified', last_error = NULL, updated_at = ? WHERE id = ?",
        input.accountLabel ?? row.account_label,
        timestamp,
        row.id,
      );
    } else {
      db().run(
        `INSERT INTO integrations (id, workspace_id, provider, account_label, status, scopes, metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'connected_unverified', '[]', '{}', ?, ?)`,
        randomUUID(),
        input.workspaceId,
        input.provider,
        input.accountLabel ?? '',
        timestamp,
        timestamp,
      );
    }
  });
  return db().get<IntegrationRow>('SELECT * FROM integrations WHERE workspace_id = ? AND provider = ?', input.workspaceId, input.provider)!;
}

export function recordIntegrationHealth(input: {
  workspaceId: string;
  provider: IntegrationProvider;
  status: string;
  scopes?: string[];
  accountLabel?: string;
  error?: string | null;
  metadata?: Record<string, unknown>;
}): IntegrationRow {
  const timestamp = nowIso();
  const row = db().get<IntegrationRow>('SELECT * FROM integrations WHERE workspace_id = ? AND provider = ?', input.workspaceId, input.provider);
  if (row) {
    db().run(
      `UPDATE integrations SET status = ?, scopes = COALESCE(?, scopes), account_label = COALESCE(?, account_label),
        last_checked_at = ?, last_error = ?, metadata = COALESCE(?, metadata), updated_at = ? WHERE id = ?`,
      input.status,
      input.scopes ? JSON.stringify(input.scopes) : null,
      input.accountLabel ?? null,
      timestamp,
      input.error ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
      timestamp,
      row.id,
    );
  } else {
    db().run(
      `INSERT INTO integrations (id, workspace_id, provider, account_label, status, scopes, metadata, last_checked_at, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      input.workspaceId,
      input.provider,
      input.accountLabel ?? '',
      input.status,
      JSON.stringify(input.scopes ?? []),
      JSON.stringify(input.metadata ?? {}),
      timestamp,
      input.error ?? null,
      timestamp,
      timestamp,
    );
  }
  return db().get<IntegrationRow>('SELECT * FROM integrations WHERE workspace_id = ? AND provider = ?', input.workspaceId, input.provider)!;
}

export function disconnectIntegration(workspaceId: string, provider: IntegrationProvider): void {
  db().transaction(() => {
    db().run('DELETE FROM secrets WHERE workspace_id = ? AND name = ?', workspaceId, `integration:${provider}`);
    db().run(
      "UPDATE integrations SET status = 'revoked', secret_ref = NULL, last_error = NULL, updated_at = ? WHERE workspace_id = ? AND provider = ?",
      nowIso(),
      workspaceId,
      provider,
    );
  });
}

export function integrationRows(workspaceId: string): IntegrationRow[] {
  return db().all<IntegrationRow>('SELECT * FROM integrations WHERE workspace_id = ? ORDER BY provider', workspaceId);
}

export function parseIntegration(row: IntegrationRow | undefined, provider: IntegrationProvider) {
  return {
    provider,
    accountLabel: row?.account_label ?? '',
    status: row?.status ?? 'not_configured',
    scopes: parseJson<string[]>(row?.scopes ?? '[]', []),
    lastCheckedAt: row?.last_checked_at ?? null,
    lastError: row?.last_error ?? null,
    metadata: parseJson<Record<string, unknown>>(row?.metadata ?? '{}', {}),
  };
}
