import { HttpError } from '../lib/errors.js';
import { httpJson } from '../lib/http.js';
import { workspaceCredentials } from '../integrations/credentials.js';
import { db } from '../context.js';
import { parseSettings } from '../workspaces/service.js';
import { monthSpend, recordUsage } from '../usage.js';
import { cleanCliText, cliSandbox, detectCommand, runCli } from './cli.js';

export type ModelProvider =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'openrouter'
  | 'nvidia'
  | 'claude_code'
  | 'codex';

export interface ModelRequest {
  workspaceId: string;
  system?: string;
  prompt: string;
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  preferredProvider?: ModelProvider;
}

export interface ModelResponse {
  provider: ModelProvider;
  model: string;
  text: string;
  usage: { inputTokens: number; outputTokens: number };
  costUsd: number;
  estimatedCost: true;
}

interface ChatCall {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

/** Estimated USD per million tokens. Zero means the call cannot bill us. */
const pricing: Record<ModelProvider, { input: number; output: number }> = {
  openai: { input: 0.15, output: 0.6 },
  anthropic: { input: 3, output: 15 },
  gemini: { input: 0.1, output: 0.4 },
  openrouter: { input: 0.5, output: 1.5 },
  nvidia: { input: 0, output: 0 },
  ollama: { input: 0, output: 0 },
  claude_code: { input: 0, output: 0 },
  codex: { input: 0, output: 0 },
};

export function modelFor(provider: ModelProvider): string {
  switch (provider) {
    case 'openai':
      return process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    case 'anthropic':
      return process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest';
    case 'gemini':
      return process.env.GEMINI_MODEL ?? 'gemini-2.0-flash';
    case 'openrouter':
      return process.env.OPENROUTER_MODEL ?? 'openrouter/auto';
    case 'nvidia':
      return process.env.NVIDIA_MODEL ?? 'nvidia/nemotron-3.5-lightning-30b-a3b';
    case 'claude_code':
      return process.env.CLAUDE_CODE_MODEL ?? 'claude-code';
    case 'codex':
      return process.env.CODEX_MODEL ?? 'codex-cli';
    default:
      return process.env.OLLAMA_MODEL ?? 'llama3.1';
  }
}

export function providerBudget(workspaceId: string): { spendUsd: number; capUsd: number; capSet: boolean } {
  const row = db().get<{ settings: string }>('SELECT settings FROM workspaces WHERE id = ?', workspaceId);
  const settings = parseSettings(row?.settings ?? '{}');
  const cap = settings.monthly_budget_usd ?? 0;
  return { spendUsd: monthSpend(workspaceId), capUsd: cap, capSet: cap > 0 };
}

function billable(provider: ModelProvider): boolean {
  const price = pricing[provider];
  return price.input > 0 || price.output > 0;
}

function assertWithinBudget(workspaceId: string, provider: ModelProvider): void {
  if (!billable(provider)) return;
  const budget = providerBudget(workspaceId);
  if (!budget.capSet) {
    throw new HttpError(
      412,
      'No monthly model budget is configured. Set one in Settings → Models before making paid model calls.',
      'budget_not_set',
    );
  }
  if (budget.spendUsd >= budget.capUsd) {
    throw new HttpError(402, `Monthly model budget of $${budget.capUsd.toFixed(2)} is exhausted.`, 'budget_exhausted');
  }
}

/** Shared OpenAI-compatible chat call (OpenAI, OpenRouter, NVIDIA NIM). */
async function callChatCompletions(input: {
  url: string;
  apiKey: string;
  model: string;
  label: string;
  req: ModelRequest;
  headers?: Record<string, string>;
}): Promise<ChatCall> {
  const { req } = input;
  const response = await httpJson<{
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  }>(
    input.url,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${input.apiKey}`,
        'content-type': 'application/json',
        ...(input.headers ?? {}),
      },
      body: JSON.stringify({
        model: input.model,
        messages: [
          ...(req.system ? [{ role: 'system', content: req.system }] : []),
          { role: 'user', content: req.prompt },
        ],
        max_tokens: req.maxTokens ?? 1200,
        temperature: req.temperature ?? 0.4,
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      }),
    },
    60_000,
  );
  if (!response.ok) {
    throw new HttpError(502, `${input.label} request failed: ${response.error ?? response.status}`, 'model_error');
  }
  const body = response.data!;
  return {
    text: body.choices?.[0]?.message?.content ?? '',
    inputTokens: body.usage?.prompt_tokens ?? 0,
    outputTokens: body.usage?.completion_tokens ?? 0,
    model: input.model,
  };
}

async function callAnthropic(req: ModelRequest, apiKey: string): Promise<ChatCall> {
  const model = modelFor('anthropic');
  const response = await httpJson<{
    content?: Array<{ text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  }>('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: req.maxTokens ?? 1200,
      temperature: req.temperature ?? 0.4,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: 'user', content: req.prompt }],
    }),
  }, 60_000);
  if (!response.ok) throw new HttpError(502, `Anthropic request failed: ${response.error ?? response.status}`, 'model_error');
  const body = response.data!;
  return {
    text: (body.content ?? []).map((part) => part.text ?? '').join(''),
    inputTokens: body.usage?.input_tokens ?? 0,
    outputTokens: body.usage?.output_tokens ?? 0,
    model,
  };
}

async function callGemini(req: ModelRequest, apiKey: string): Promise<ChatCall> {
  const model = modelFor('gemini');
  const response = await httpJson<{
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  }>(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: {
        maxOutputTokens: req.maxTokens ?? 1200,
        temperature: req.temperature ?? 0.4,
        ...(req.json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  }, 60_000);
  if (!response.ok) throw new HttpError(502, `Gemini request failed: ${response.error ?? response.status}`, 'model_error');
  const body = response.data!;
  return {
    text: (body.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join(''),
    inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
    model,
  };
}

async function callOllama(req: ModelRequest, baseUrl: string): Promise<ChatCall> {
  const model = modelFor('ollama');
  const response = await httpJson<{
    message?: { content?: string; thinking?: string };
    prompt_eval_count?: number;
    eval_count?: number;
  }>(`${baseUrl.replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      // Reasoning models otherwise spend the whole token budget on hidden thinking.
      think: false,
      ...(req.json ? { format: 'json' } : {}),
      messages: [
        ...(req.system ? [{ role: 'system', content: req.system }] : []),
        { role: 'user', content: req.prompt },
      ],
      options: { temperature: req.temperature ?? 0.4, num_predict: req.maxTokens ?? 1200 },
    }),
  }, 120_000);
  if (!response.ok) throw new HttpError(502, `Ollama request failed: ${response.error ?? response.status}`, 'model_error');
  const body = response.data!;
  const content = (body.message?.content ?? '').trim();
  return {
    // Older Ollama builds ignore `think`; fall back to the reasoning text.
    text: content || (body.message?.thinking ?? '').trim(),
    inputTokens: body.prompt_eval_count ?? 0,
    outputTokens: body.eval_count ?? 0,
    model,
  };
}

/**
 * Headless run of Claude Code. The prompt is piped on stdin so it never reaches
 * a shell as an argument; the run happens inside the workspace CLI sandbox.
 */
async function callClaudeCode(req: ModelRequest): Promise<ChatCall> {
  const command = process.env.CLAUDE_CODE_BIN ?? detectCommand('claude');
  if (!command) throw new HttpError(412, 'Claude Code is not installed or not on PATH.', 'cli_unavailable');
  const input = req.system ? `${req.system}\n\n${req.prompt}` : req.prompt;
  const result = await runCli(command, ['-p', '--output-format', 'json'], {
    timeoutMs: 240_000,
    cwd: cliSandbox(req.workspaceId),
    input,
  });
  if (result.code !== 0) {
    throw new HttpError(502, `Claude Code failed: ${(result.error ?? result.stderr ?? result.stdout).slice(0, 400)}`, 'model_error');
  }
  let text = cleanCliText(result.stdout);
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const parsed = JSON.parse(result.stdout) as {
      is_error?: boolean;
      result?: string;
      subtype?: string;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    // Claude Code exits 0 even when signed out; the payload carries the truth.
    if (parsed.is_error) {
      throw new HttpError(412, `Claude Code could not run: ${parsed.result ?? parsed.subtype ?? 'unknown error'}`, 'cli_auth_required');
    }
    text = parsed.result ?? text;
    inputTokens = parsed.usage?.input_tokens ?? 0;
    outputTokens = parsed.usage?.output_tokens ?? 0;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Older builds print plain text; keep the cleaned stdout.
  }
  return { text, inputTokens, outputTokens, model: modelFor('claude_code') };
}

/** Headless run of the Codex CLI, also sandboxed and fed over stdin. */
async function callCodex(req: ModelRequest): Promise<ChatCall> {
  const command = process.env.CODEX_BIN ?? detectCommand('codex');
  if (!command) throw new HttpError(412, 'Codex CLI is not installed or not on PATH.', 'cli_unavailable');
  const input = req.system ? `${req.system}\n\n${req.prompt}` : req.prompt;
  const result = await runCli(command, ['exec', '--skip-git-repo-check'], {
    timeoutMs: 240_000,
    cwd: cliSandbox(req.workspaceId),
    input,
  });
  if (result.code !== 0) {
    throw new HttpError(502, `Codex CLI failed: ${(result.error ?? result.stderr ?? result.stdout).slice(0, 400)}`, 'model_error');
  }
  return { text: cleanCliText(result.stdout), inputTokens: 0, outputTokens: 0, model: modelFor('codex') };
}

/** Providers tried automatically, cheapest and most local first. */
const order: ModelProvider[] = ['ollama', 'gemini', 'openai', 'anthropic', 'openrouter', 'nvidia'];

/** Every provider the UI can show, including CLI runtimes that need an explicit choice. */
const allProviders: ModelProvider[] = [...order, 'claude_code', 'codex'];

async function dispatch(provider: ModelProvider, req: ModelRequest, credentials: Record<string, string>): Promise<ChatCall> {
  switch (provider) {
    case 'openai':
      return callChatCompletions({
        url: 'https://api.openai.com/v1/chat/completions',
        apiKey: credentials.apiKey,
        model: modelFor('openai'),
        label: 'OpenAI',
        req,
      });
    case 'openrouter':
      return callChatCompletions({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: credentials.apiKey,
        model: modelFor('openrouter'),
        label: 'OpenRouter',
        req,
        headers: { 'X-Title': 'OpenBrands', 'HTTP-Referer': process.env.OPENBRANDS_PUBLIC_ORIGIN ?? 'http://127.0.0.1:8787' },
      });
    case 'nvidia':
      return callChatCompletions({
        url: 'https://integrate.api.nvidia.com/v1/chat/completions',
        apiKey: credentials.apiKey,
        model: modelFor('nvidia'),
        label: 'NVIDIA NIM',
        req,
      });
    case 'anthropic':
      return callAnthropic(req, credentials.apiKey);
    case 'gemini':
      return callGemini(req, credentials.apiKey);
    case 'claude_code':
      return callClaudeCode(req);
    case 'codex':
      return callCodex(req);
    default:
      return callOllama(req, credentials.baseUrl ?? 'http://127.0.0.1:11434');
  }
}

/**
 * Routes a prompt to the first configured provider that fits the workspace
 * budget. Throws a typed blocked state instead of fabricating an answer.
 */
export async function routeModel(req: ModelRequest): Promise<ModelResponse> {
  const candidates = req.preferredProvider ? [req.preferredProvider] : order;
  const reasons: string[] = [];
  for (const provider of candidates) {
    const credentials = workspaceCredentials(req.workspaceId, provider);
    if (!credentials || Object.keys(credentials).length === 0) {
      reasons.push(`${provider}: no credentials`);
      continue;
    }
    try {
      assertWithinBudget(req.workspaceId, provider);
    } catch (error) {
      reasons.push(`${provider}: ${(error as Error).message}`);
      continue;
    }
    const result = await dispatch(provider, req, credentials);
    const price = pricing[provider];
    const costUsd = ((result.inputTokens * price.input) + (result.outputTokens * price.output)) / 1_000_000;
    recordUsage({
      workspaceId: req.workspaceId,
      provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimated: true,
      costUsd,
    });
    return {
      provider,
      model: result.model,
      text: result.text,
      usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens },
      costUsd,
      estimatedCost: true,
    };
  }
  throw new HttpError(412, `No model provider is available. ${reasons.join('; ')}`, 'model_unavailable');
}

export function providerSummary(workspaceId: string) {
  const budget = providerBudget(workspaceId);
  return allProviders.map((provider) => {
    const credentials = workspaceCredentials(workspaceId, provider);
    const configured = Boolean(credentials && Object.keys(credentials).length > 0);
    const row = db().get<{ status: string; last_checked_at: string | null; last_error: string | null }>(
      'SELECT status, last_checked_at, last_error FROM integrations WHERE workspace_id = ? AND provider = ?',
      workspaceId,
      provider,
    );
    return {
      provider,
      model: modelFor(provider),
      configured,
      verified: row?.status === 'connected_verified',
      status: row?.status ?? (configured ? 'connected_unverified' : 'not_configured'),
      lastCheckedAt: row?.last_checked_at ?? null,
      lastError: row?.last_error ?? null,
      free: !billable(provider),
      budget,
    };
  });
}
