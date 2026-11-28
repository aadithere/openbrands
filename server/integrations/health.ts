import type { IntegrationProvider } from '../../shared/schemas.js';
import { describeHttpFailure, httpJson } from '../lib/http.js';
import { recordIntegrationHealth, workspaceCredentials } from './credentials.js';
import { cliVersion, verifyClaudeCode } from '../models/cli.js';

export interface HealthResult {
  provider: IntegrationProvider;
  state: 'not_configured' | 'needs_credentials' | 'connected_verified' | 'error';
  message: string;
  accountLabel?: string;
  scopes?: string[];
}

const REQUIRED: Partial<Record<IntegrationProvider, string[]>> = {
  openai: ['apiKey'],
  anthropic: ['apiKey'],
  gemini: ['apiKey'],
  openrouter: ['apiKey'],
  nvidia: ['apiKey'],
  notion: ['token'],
  apollo: ['apiKey'],
  meta: ['accessToken'],
  instagram: ['accessToken', 'igUserId'],
  whatsapp: ['accessToken', 'phoneNumberId'],
  resend: ['apiKey'],
  supabase: ['url', 'serviceRoleKey'],
  ollama: ['baseUrl'],
};

const LABEL: Record<IntegrationProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA NIM',
  claude_code: 'Claude Code (local CLI)',
  codex: 'Codex CLI (local)',
  notion: 'Notion',
  ollama: 'Ollama (local)',
  apollo: 'Apollo.io',
  meta: 'Meta Graph API',
  instagram: 'Instagram publishing',
  whatsapp: 'WhatsApp Business Platform',
  resend: 'Resend email',
  supabase: 'Supabase',
};

/**
 * Health checks call the real provider. A stored key alone is never reported as
 * verified: only a successful authenticated request changes the state.
 */
export async function checkIntegration(workspaceId: string, provider: IntegrationProvider): Promise<HealthResult> {
  // Local coding CLIs authenticate by existing on PATH, so they are checked
  // before any API-key handling.
  if (provider === 'claude_code' || provider === 'codex') {
    const bin = provider === 'claude_code' ? 'claude' : 'codex';
    const check = await cliVersion(bin);
    // Claude Code exits 0 when signed out, so it is verified with one live run.
    const live = provider === 'claude_code' && check.found ? await verifyClaudeCode() : null;
    const state: HealthResult['state'] = !check.found ? 'not_configured' : live ? (live.ok ? 'connected_verified' : 'error') : 'connected_verified';
    const cliResult: HealthResult = {
      provider,
      state,
      message: !check.found
        ? `${bin} is not installed or not on PATH. Install it, sign in once in a terminal, then check again.`
        : live && !live.ok
          ? `${check.version.replace(/\s+/g, ' ')} is installed but not usable: ${live.message}`
          : `${check.version.replace(/\s+/g, ' ')} · ${live?.message ?? 'Detected on PATH.'}`,
      accountLabel: check.found ? check.version.replace(/\s+/g, ' ').slice(0, 120) : undefined,
      scopes: ['cli:headless'],
    };
    recordIntegrationHealth({
      workspaceId,
      provider,
      status: cliResult.state,
      scopes: cliResult.scopes,
      accountLabel: cliResult.accountLabel,
      error: cliResult.state === 'connected_verified' ? null : cliResult.message,
    });
    return cliResult;
  }

  const credentials = workspaceCredentials(workspaceId, provider);
  const required = REQUIRED[provider] ?? [];
  const missing = required.filter((key) => !credentials?.[key]);
  if (!credentials || missing.length > 0) {
    const result: HealthResult = {
      provider,
      state: credentials ? 'needs_credentials' : 'not_configured',
      message: credentials
        ? `${LABEL[provider]} is missing: ${missing.join(', ')}.`
        : `${LABEL[provider]} is not configured. Add credentials in Settings → Integrations.`,
      scopes: [],
    };
    recordIntegrationHealth({ workspaceId, provider, status: result.state, error: result.message });
    return result;
  }

  let result: HealthResult;
  if (provider === 'openai') {
    const response = await httpJson('https://api.openai.com/v1/models', {
      headers: { authorization: `Bearer ${credentials.apiKey}` },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'OpenAI key verified against the models endpoint.' : describeHttpFailure(response, 'OpenAI'),
      scopes: ['models:read'],
    };
  } else if (provider === 'anthropic') {
    const response = await httpJson('https://api.anthropic.com/v1/models', {
      headers: { 'x-api-key': credentials.apiKey, 'anthropic-version': '2023-06-01' },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'Anthropic key verified against the models endpoint.' : describeHttpFailure(response, 'Anthropic'),
      scopes: ['models:read'],
    };
  } else if (provider === 'gemini') {
    const response = await httpJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(credentials.apiKey)}`);
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'Gemini key verified against the models endpoint.' : describeHttpFailure(response, 'Gemini'),
      scopes: ['models:read'],
    };
  } else if (provider === 'ollama') {
    const base = credentials.baseUrl.replace(/\/$/, '');
    const response = await httpJson(`${base}/api/tags`);
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'Local Ollama endpoint responded. Model availability is listed separately.' : describeHttpFailure(response, 'Ollama'),
      scopes: [],
    };
  } else if (provider === 'notion') {
    const response = await httpJson<{ name?: string; type?: string }>('https://api.notion.com/v1/users/me', {
      headers: { authorization: `Bearer ${credentials.token}`, 'notion-version': '2022-06-28' },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok
        ? 'Notion integration verified. Open the page in Notion → ••• → Connections and share it with this integration before importing.'
        : describeHttpFailure(response, 'Notion'),
      accountLabel: response.data?.name,
      scopes: ['read_content'],
    };
  } else if (provider === 'openrouter') {
    const response = await httpJson('https://openrouter.ai/api/v1/key', {
      headers: { authorization: `Bearer ${credentials.apiKey}` },
    });
    const body = response.data as { data?: { label?: string } } | null;
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok
        ? 'OpenRouter key verified. Model availability and free-tier limits are shown in your OpenRouter dashboard.'
        : describeHttpFailure(response, 'OpenRouter'),
      accountLabel: body?.data?.label,
      scopes: ['chat:completion'],
    };
  } else if (provider === 'nvidia') {
    const response = await httpJson('https://integrate.api.nvidia.com/v1/models', {
      headers: { authorization: `Bearer ${credentials.apiKey}` },
    });
    const body = response.data as { data?: Array<{ id?: string }> } | null;
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok
        ? `NVIDIA NIM key verified (${body?.data?.length ?? 0} models visible to this key).`
        : describeHttpFailure(response, 'NVIDIA NIM'),
      scopes: ['models:read'],
    };
  } else if (provider === 'apollo') {
    const response = await httpJson('https://api.apollo.io/api/v1/auth/health', {
      headers: { 'x-api-key': credentials.apiKey, 'cache-control': 'no-cache' },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok
        ? 'Apollo key verified. Lead search availability still depends on your plan and remaining credits.'
        : `${describeHttpFailure(response, 'Apollo')} Search remains unavailable until the account supports the official API.`,
      scopes: ['people:search'],
    };
  } else if (provider === 'meta') {
    const response = await httpJson(
      `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(credentials.accessToken)}`,
    );
    const body = response.data as { id?: string; name?: string } | null;
    result = {
      provider,
      state: response.ok && body?.id ? 'connected_verified' : 'error',
      message: response.ok && body?.id ? 'Meta access token verified.' : describeHttpFailure(response, 'Meta'),
      accountLabel: body?.name,
      scopes: [],
    };
  } else if (provider === 'instagram') {
    const response = await httpJson(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(credentials.igUserId)}?fields=username&access_token=${encodeURIComponent(credentials.accessToken)}`,
    );
    const body = response.data as { username?: string } | null;
    result = {
      provider,
      state: response.ok && body?.username ? 'connected_verified' : 'error',
      message: response.ok && body?.username
        ? 'Instagram professional account reachable. Publishing still needs content_publish permission.'
        : describeHttpFailure(response, 'Instagram'),
      accountLabel: body?.username,
      scopes: ['instagram_content_publish'],
    };
  } else if (provider === 'whatsapp') {
    const response = await httpJson(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(credentials.phoneNumberId)}?fields=display_phone_number,verified_name&access_token=${encodeURIComponent(credentials.accessToken)}`,
    );
    const body = response.data as { display_phone_number?: string; verified_name?: string } | null;
    result = {
      provider,
      state: response.ok && body?.display_phone_number ? 'connected_verified' : 'error',
      message: response.ok && body?.display_phone_number
        ? 'WhatsApp phone number reachable. Marketing messages still require documented opt-in and approved templates.'
        : describeHttpFailure(response, 'WhatsApp'),
      accountLabel: body?.verified_name,
      scopes: ['whatsapp_business_messaging'],
    };
  } else if (provider === 'resend') {
    const response = await httpJson('https://api.resend.com/domains', {
      headers: { authorization: `Bearer ${credentials.apiKey}` },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'Resend key verified. Sending also requires a verified sender domain.' : describeHttpFailure(response, 'Resend'),
      scopes: ['email:send'],
    };
  } else {
    const response = await httpJson(`${credentials.url.replace(/\/$/, '')}/rest/v1/`, {
      headers: { apikey: credentials.serviceRoleKey, authorization: `Bearer ${credentials.serviceRoleKey}` },
    });
    result = {
      provider,
      state: response.ok ? 'connected_verified' : 'error',
      message: response.ok ? 'Supabase project reachable with the service role key (stored server-side only).' : describeHttpFailure(response, 'Supabase'),
      scopes: ['service_role'],
    };
  }

  recordIntegrationHealth({
    workspaceId,
    provider,
    status: result.state,
    scopes: result.scopes,
    accountLabel: result.accountLabel,
    error: result.state === 'error' ? result.message : null,
  });
  return result;
}
