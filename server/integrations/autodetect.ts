import { db } from '../context.js';
import { httpJson } from '../lib/http.js';
import { recordIntegrationHealth, saveIntegrationCredentials, workspaceCredentials } from './credentials.js';

export interface OllamaProbe {
  reachable: boolean;
  baseUrl: string;
  models: string[];
  message: string;
  latencyMs: number;
}

export interface LocalRuntimeScan {
  checkedAt: string;
  connected: boolean;
  ollama: OllamaProbe;
  workspaces: string[];
}

/** Where Ollama listens unless the environment points somewhere else. */
export function defaultOllamaBaseUrl(): string {
  return (process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

/**
 * Probes a real Ollama daemon. A timeout or refused connection is reported as
 * "not running", never as a connection.
 */
export async function probeOllama(baseUrl = defaultOllamaBaseUrl()): Promise<OllamaProbe> {
  const started = Date.now();
  const response = await httpJson<{ models?: Array<{ name?: string; model?: string }> }>(
    `${baseUrl}/api/tags`,
    {},
    4_000,
  );
  const latencyMs = Date.now() - started;
  if (!response.ok) {
    return {
      reachable: false,
      baseUrl,
      models: [],
      latencyMs,
      message:
        response.status === 0
          ? `Ollama is not running at ${baseUrl} (${response.error ?? 'no response'}).`
          : `Ollama at ${baseUrl} answered HTTP ${response.status}.`,
    };
  }
  const models = (response.data?.models ?? [])
    .map((model) => model.name ?? model.model ?? '')
    .filter(Boolean)
    .sort();
  return {
    reachable: true,
    baseUrl,
    models,
    latencyMs,
    message: models.length
      ? `Ollama is running with ${models.length} model${models.length === 1 ? '' : 's'} installed.`
      : 'Ollama is running but no models are pulled yet (run `ollama pull llama3.1`).',
  };
}

/**
 * Connects the local Ollama runtime to every workspace when it is actually up.
 * Called at startup and from the Integrations screen; nothing is recorded unless
 * the daemon answered.
 */
export async function connectLocalRuntimes(workspaceId?: string): Promise<LocalRuntimeScan> {
  const probe = await probeOllama();
  const checkedAt = new Date().toISOString();
  if (!probe.reachable) {
    return { checkedAt, connected: false, ollama: probe, workspaces: [] };
  }

  // Use an installed model by default rather than assuming a tag exists.
  if (!process.env.OLLAMA_MODEL && probe.models.length > 0) {
    process.env.OLLAMA_MODEL = probe.models[0];
  }

  const rows = workspaceId
    ? [{ id: workspaceId }]
    : db().all<{ id: string }>('SELECT id FROM workspaces');
  const touched: string[] = [];
  for (const row of rows) {
    const existing = workspaceCredentials(row.id, 'ollama');
    if (!existing || existing.baseUrl !== probe.baseUrl) {
      saveIntegrationCredentials({
        workspaceId: row.id,
        provider: 'ollama',
        accountLabel: `Ollama · ${probe.models.length} models`,
        credentials: { baseUrl: probe.baseUrl },
      });
    }
    recordIntegrationHealth({
      workspaceId: row.id,
      provider: 'ollama',
      status: 'connected_verified',
      accountLabel: `Ollama · ${probe.models.length} models`,
      scopes: [],
      error: null,
      metadata: { baseUrl: probe.baseUrl, models: probe.models.slice(0, 50), detectedAt: checkedAt },
    });
    touched.push(row.id);
  }
  return { checkedAt, connected: true, ollama: probe, workspaces: touched };
}
