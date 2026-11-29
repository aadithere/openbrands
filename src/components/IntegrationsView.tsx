import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, FileText, KeyRound, RefreshCw, Search, Sparkles, Trash2, Zap } from 'lucide-react';
import { api, type DashboardData, type Integration } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

type Field = { key: string; label: string; secret?: boolean; placeholder?: string };

type Connector = {
  id: string;
  label: string;
  group: 'Models' | 'Documents' | 'Local' | 'Other';
  mark: string;
  color: string;
  capability: string;
  about: string;
  fields: Field[];
  docs?: string;
  docsLabel?: string;
  testable?: boolean;
  hint?: string;
};

const CONNECTORS: Connector[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    group: 'Models',
    mark: 'AI',
    color: '#8fd3b6',
    capability: 'GPT models for planning, research and drafts',
    about: 'Routes planning, research summaries and drafting to GPT models. OpenBrands calls the API directly with your key; usage is billed by OpenAI on your account.',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-…' }],
    docs: 'https://platform.openai.com/api-keys',
    docsLabel: 'Create a key',
    testable: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    group: 'Models',
    mark: 'AN',
    color: '#e0c3a6',
    capability: 'Claude models through the Messages API',
    about: 'Uses the Claude Messages API for long-form reasoning, briefs and reviews. A saved key is verified with an authenticated models request before it is marked connected.',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-ant-…' }],
    docs: 'https://console.anthropic.com/settings/keys',
    docsLabel: 'Create a key',
    testable: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    group: 'Models',
    mark: 'GE',
    color: '#a9c0f5',
    capability: 'Gemini generateContent models',
    about: 'Connects to the Gemini API for drafting and analysis. Keys are created in Google AI Studio and verified against the models endpoint.',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'AIza…' }],
    docs: 'https://aistudio.google.com/app/apikey',
    docsLabel: 'Create a key',
    testable: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    group: 'Models',
    mark: 'OR',
    color: '#b9a6f0',
    capability: 'One key for many hosted and free models',
    about: 'OpenRouter fronts hundreds of models, including free tiers. OpenBrands uses its OpenAI-compatible endpoint, so the same routing works without per-provider keys.',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-or-…' }],
    docs: 'https://openrouter.ai/keys',
    docsLabel: 'Create a key',
    testable: true,
    hint: 'Paid calls stay blocked until a monthly budget cap is set in Settings → Models.',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    group: 'Models',
    mark: 'NV',
    color: '#a8e05f',
    capability: 'Hosted NIM endpoints with free credits',
    about: 'Calls build.nvidia.com NIM endpoints with an OpenAI-compatible request. NVIDIA issues free credits, then bills the account behind the key.',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'nvapi-…' }],
    docs: 'https://build.nvidia.com',
    docsLabel: 'Get a key',
    testable: true,
  },
  {
    id: 'ollama',
    label: 'Ollama',
    group: 'Local',
    mark: 'OL',
    color: '#c8cdd6',
    capability: 'Local models on this machine, no API cost',
    about: 'Runs inference on your own hardware through the Ollama daemon. OpenBrands probes 127.0.0.1:11434 on startup and attaches the installed models automatically.',
    fields: [{ key: 'baseUrl', label: 'Base URL', placeholder: 'http://127.0.0.1:11434' }],
    docs: 'https://ollama.com/download',
    docsLabel: 'Install Ollama',
    testable: true,
    hint: 'Only reachable while the Ollama app or service is running.',
  },
  {
    id: 'notion',
    label: 'Notion',
    group: 'Documents',
    mark: 'NO',
    color: '#e9e4dc',
    capability: 'Import pages as Markdown documents',
    about: 'Pulls a shared Notion page and stores it as a Markdown artifact in this workspace, with the page URL and last-edited time attached. Reading only — nothing is written back to Notion.',
    fields: [{ key: 'token', label: 'Internal integration token', secret: true, placeholder: 'ntn_… or secret_…' }],
    docs: 'https://www.notion.so/my-integrations',
    docsLabel: 'Create an integration',
    hint: 'In Notion open the page → ••• → Connections and share it with your integration, otherwise the import returns 404.',
  },
  {
    id: 'claude_code',
    label: 'Claude Code',
    group: 'Local',
    mark: 'CC',
    color: '#e5b79b',
    capability: 'Coding runs on your Claude subscription',
    about: 'Runs the Claude Code CLI already installed on this machine, headless, inside a workspace sandbox. No API key is stored: access comes from the subscription signed in on your terminal.',
    fields: [],
    testable: true,
    hint: 'Detected on PATH. Sign in once with `claude` in a terminal, then check the connection here.',
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    group: 'Local',
    mark: 'CX',
    color: '#b3b8c2',
    capability: 'Coding runs through the Codex CLI',
    about: 'Runs the Codex CLI headless in a sandboxed project folder. Access comes from the login already present on your machine.',
    fields: [],
    testable: true,
    hint: 'Install Codex and sign in, or set CODEX_BIN to its executable path.',
  },
];

const PLANNED = 'Apollo, Meta, Instagram, WhatsApp, Resend and Supabase adapters are planned. They are not connectable yet, so they are not listed as integrations.';

function integrationState(integration: Integration): string {
  // A status row without usable credentials (for example after a workspace was
  // recreated) must never be presented as a working connection.
  if (!integration.configured) {
    return integration.status === 'connected_verified' ? 'needs_credentials' : integration.status;
  }
  if (integration.status === 'not_configured' || integration.status === 'revoked') return 'connected_unverified';
  return integration.status;
}

const STATE_LABEL: Record<string, string> = {
  connected_verified: 'Connected',
  connected_unverified: 'Unverified',
  needs_credentials: 'Needs credentials',
  error: 'Error',
  not_configured: 'Not connected',
  revoked: 'Disconnected',
};

type TestOutcome = {
  provider?: string;
  model?: string;
  text?: string;
  usage?: { inputTokens: number; outputTokens: number };
  costUsd?: number;
  error?: string;
};

export function IntegrationsView({ data, workspaceId, reload, notify }: Props) {
  const [selected, setSelected] = useState<string>(() => {
    const verified = data.integrations.find((item) => item.status === 'connected_verified' && CONNECTORS.some((c) => c.id === item.provider));
    return verified?.provider ?? 'openai';
  });
  const [query, setQuery] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { state: string; message: string }>>({});
  const [tests, setTests] = useState<Record<string, TestOutcome>>({});
  const [notionPage, setNotionPage] = useState('');
  const [imported, setImported] = useState<string | null>(null);
  const [picked, setPicked] = useState(false);

  // Open on the provider that is actually working, once the data has loaded.
  useEffect(() => {
    if (picked || data.integrations.length === 0) return;
    const working = data.integrations.find(
      (item) => item.configured && item.status === 'connected_verified' && CONNECTORS.some((connector) => connector.id === item.provider),
    );
    if (working) setSelected(working.provider);
    setPicked(true);
  }, [data.integrations, picked]);

  const integrationFor = (provider: string): Integration | undefined =>
    data.integrations.find((item) => item.provider === provider);

  /** A key present in the environment is configured but never assumed verified. */
  const stateFor = (provider: string, fallback?: string): string => {
    const override = results[provider]?.state;
    if (override) return override;
    if (fallback) return fallback;
    const integration = integrationFor(provider);
    return integration ? integrationState(integration) : 'not_configured';
  };

  /** Providers connected by env vars or an older build, with no adapter in this build. */
  const extras = useMemo<Connector[]>(
    () =>
      data.integrations
        .filter((item) => item.configured && !CONNECTORS.some((connector) => connector.id === item.provider))
        .map((item) => ({
          id: item.provider,
          label: item.provider.replace(/(^|_)([a-z])/g, (_, __, letter: string) => ' ' + letter.toUpperCase()).trim(),
          group: 'Other' as const,
          mark: item.provider.slice(0, 2).toUpperCase(),
          color: '#b3b8c2',
          capability: 'Configured outside this build',
          about: 'This connection was configured from an environment variable or an earlier version. It has no working adapter in this build, so it can be verified or removed, but it cannot be used for work yet.',
          fields: [],
        })),
    [data.integrations],
  );

  const all = [...CONNECTORS, ...extras];
  const connected = all.filter((connector) => integrationFor(connector.id)?.configured);
  const available = all.filter((connector) => !integrationFor(connector.id)?.configured);
  const matches = (connector: Connector) =>
    `${connector.label} ${connector.capability}`.toLowerCase().includes(query.trim().toLowerCase());

  const active = all.find((connector) => connector.id === selected) ?? CONNECTORS[0];
  const activeIntegration = integrationFor(active.id);
  const activeResult = results[active.id];
  const activeState = stateFor(active.id, activeResult?.state);
  const activeTest = tests[active.id];
  const activeModel = data.summary.models.find((model) => model.provider === active.id);

  async function save(provider: string, fields: Field[]) {
    const credentials = Object.fromEntries(
      fields.map((field) => [field.key, (values[`${provider}:${field.key}`] ?? '').trim()]).filter(([, value]) => value),
    );
    if (Object.keys(credentials).length === 0) {
      notify('Enter at least one credential value', 'error');
      return;
    }
    setBusy(`${provider}:save`);
    try {
      const result = await api.saveIntegration(workspaceId, { provider, credentials });
      setResults((current) => ({ ...current, [provider]: result.integration }));
      notify(
        `${provider}: ${result.integration.state.replace(/_/g, ' ')}`,
        result.integration.state === 'connected_verified' ? 'info' : 'error',
      );
      setValues((current) => {
        const next = { ...current };
        for (const field of fields) delete next[`${provider}:${field.key}`];
        return next;
      });
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function check(provider: string) {
    setBusy(`${provider}:check`);
    try {
      const result = await api.checkIntegration(workspaceId, provider);
      setResults((current) => ({ ...current, [provider]: result.integration }));
      notify(
        `${provider}: ${result.integration.state.replace(/_/g, ' ')}`,
        result.integration.state === 'connected_verified' ? 'info' : 'error',
      );
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(provider: string) {
    setBusy(`${provider}:disconnect`);
    try {
      await api.disconnectIntegration(workspaceId, provider);
      setResults((current) => ({
        ...current,
        [provider]: { state: 'revoked', message: 'Credentials removed. This provider is no longer connected.' },
      }));
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function test(provider: string) {
    setBusy(`${provider}:test`);
    setTests((current) => ({ ...current, [provider]: {} }));
    try {
      const { result } = await api.testModel(workspaceId, { provider });
      setTests((current) => ({ ...current, [provider]: result }));
      await reload();
    } catch (error) {
      setTests((current) => ({ ...current, [provider]: { error: (error as Error).message } }));
    } finally {
      setBusy(null);
    }
  }

  async function scanLocal() {
    setBusy('ollama:scan');
    try {
      const { scan } = await api.scanLocalRuntimes(workspaceId);
      notify(scan.ollama.message, scan.connected ? 'info' : 'error');
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function importPage() {
    if (!notionPage.trim()) return;
    setBusy('notion:import');
    try {
      const result = await api.importNotionPage(workspaceId, notionPage.trim());
      setImported(result.import.name);
      setNotionPage('');
      notify(`Notion page imported: ${result.import.name}`);
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  const row = (connector: Connector) => {
    const state = stateFor(connector.id);
    return (
      <button
        type="button"
        key={connector.id}
        className="connectors-row"
        aria-current={connector.id === active.id}
        onClick={() => {
          setPicked(true);
          setSelected(connector.id);
        }}
      >
        <span className="connectors-mark" style={{ ['--mark' as string]: connector.color }}>
          {connector.mark}
        </span>
        <span className="connectors-row-text">
          <strong>{connector.label}</strong>
          <small>{connector.capability}</small>
        </span>
        <span
          className={`connectors-dot${state === 'connected_verified' ? ' on' : state === 'error' || state === 'needs_credentials' ? ' warn' : ''}`}
          aria-hidden="true"
        />
      </button>
    );
  };

  const verified = data.integrations.filter((item) => stateFor(item.provider) === 'connected_verified').length;

  return (
    <section className="page-panel connectors">
      <header className="page-header connectors-header">
        <div>
          <span className="eyebrow">CONNECTIONS</span>
          <h1>Integrations</h1>
          <p>
            {verified === 0
              ? 'Connect a model provider or a document source. Nothing is marked connected until a real request to the provider succeeds.'
              : `${verified} connection${verified === 1 ? '' : 's'} verified with a live request. Keys stay encrypted on this machine and are never returned to the browser.`}
          </p>
        </div>
        <div className="connectors-header-actions">
          <button className="small-outline" disabled={busy === 'ollama:scan'} onClick={scanLocal}>
            <RefreshCw size={13} /> {busy === 'ollama:scan' ? 'Scanning…' : 'Scan local runtimes'}
          </button>
        </div>
      </header>

      <div className="connectors-shell">
        <aside className="connectors-rail">
          <label className="connectors-search">
            <Search size={14} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search integrations" aria-label="Search integrations" />
          </label>

          {connected.filter(matches).length > 0 && (
            <div className="connectors-group">
              <span className="connectors-group-label">Connected</span>
              {connected.filter(matches).map(row)}
            </div>
          )}

          <div className="connectors-group">
            <span className="connectors-group-label">{connected.length > 0 ? 'Available' : 'Available integrations'}</span>
            {available.filter(matches).map(row)}
            {available.filter(matches).length === 0 && <p className="connectors-plan">No integrations match “{query}”.</p>}
          </div>

          <p className="connectors-plan">{PLANNED}</p>
        </aside>

        <section className="connectors-detail" aria-live="polite">
          <div className="connectors-detail-head">
            <span className="connectors-mark" style={{ ['--mark' as string]: active.color }}>
              {active.mark}
            </span>
            <div>
              <h2>{active.label}</h2>
              <p>{active.capability}</p>
            </div>
            <StatusPill status={activeState} label={STATE_LABEL[activeState] ?? activeState.replace(/_/g, ' ')} />
          </div>

          <p className="connectors-about">{active.about}</p>

          {(activeIntegration?.accountLabel || activeIntegration?.lastCheckedAt || (activeIntegration?.scopes.length ?? 0) > 0) && (
            <div className="connectors-meta">
              {activeIntegration?.accountLabel && (
                <div>
                  <span>Account</span>
                  <strong>{activeIntegration.accountLabel}</strong>
                </div>
              )}
              {activeIntegration?.lastCheckedAt && (
                <div>
                  <span>Last checked</span>
                  <strong>{new Date(activeIntegration.lastCheckedAt).toLocaleString()}</strong>
                </div>
              )}
              {(activeIntegration?.scopes.length ?? 0) > 0 && (
                <div>
                  <span>Permissions</span>
                  <strong>{activeIntegration?.scopes.join(', ')}</strong>
                </div>
              )}
              {activeModel && (activeModel.verified || activeIntegration?.configured) && (
                <div>
                  <span>Routing model</span>
                  <strong>
                    {activeModel.model} · {activeModel.verified ? 'verified' : 'not yet verified'}
                  </strong>
                </div>
              )}
            </div>
          )}

          {active.fields.length > 0 && (
            <form
              className="connectors-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save(active.id, active.fields);
              }}
            >
              {active.fields.map((field) => (
                <label key={field.key}>
                  {field.label}
                  <input
                    type={field.secret ? 'password' : 'text'}
                    value={values[`${active.id}:${field.key}`] ?? ''}
                    placeholder={field.placeholder ?? (field.secret && activeIntegration?.configured ? 'Stored — enter a new value to replace it' : '')}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setValues({ ...values, [`${active.id}:${field.key}`]: event.target.value })}
                  />
                </label>
              ))}
              <div className="connectors-form-foot">
                <button className="primary-button" type="submit" disabled={busy === `${active.id}:save`}>
                  <KeyRound size={14} />{' '}
                  {busy === `${active.id}:save`
                    ? 'Verifying…'
                    : activeIntegration?.configured
                      ? 'Update and verify'
                      : 'Save and verify'}
                </button>
                {active.docs && (
                  <a className="text-button" href={active.docs} target="_blank" rel="noreferrer">
                    {active.docsLabel ?? 'Provider docs'} <ArrowUpRight size={13} />
                  </a>
                )}
              </div>
            </form>
          )}

          {active.fields.length === 0 && active.docs && (
            <a className="text-button" href={active.docs} target="_blank" rel="noreferrer">
              {active.docsLabel ?? 'Provider docs'} <ArrowUpRight size={13} />
            </a>
          )}

          <div className="connectors-actions">
            <button className="small-outline" disabled={busy === `${active.id}:check`} onClick={() => check(active.id)}>
              <RefreshCw size={13} /> {busy === `${active.id}:check` ? 'Checking…' : 'Check connection'}
            </button>
            {active.testable && (
              <button className="small-outline" disabled={busy === `${active.id}:test`} onClick={() => test(active.id)}>
                <Zap size={13} /> {busy === `${active.id}:test` ? 'Running…' : 'Send test prompt'}
              </button>
            )}
            {activeIntegration?.configured && (
              <button className="small-outline" disabled={busy === `${active.id}:disconnect`} onClick={() => disconnect(active.id)}>
                <Trash2 size={13} /> Disconnect
              </button>
            )}
          </div>

          {activeTest?.error && <small className="inline-error">{activeTest.error}</small>}
          {activeTest && !activeTest.error && activeTest.text !== undefined && (
            <div className="connectors-answer">
              <strong>
                <Sparkles size={11} /> Live reply · {activeTest.provider}/{activeTest.model}
              </strong>
              <pre>{activeTest.text.trim() || '(the model returned no text for this prompt)'}</pre>
              <small>
                {activeTest.usage?.inputTokens ?? 0} in / {activeTest.usage?.outputTokens ?? 0} out tokens · $
                {(activeTest.costUsd ?? 0).toFixed(4)}
              </small>
            </div>
          )}

          {active.hint && <p className="connectors-hint">{active.hint}</p>}
          {activeResult?.message && <small className="inline-note">{activeResult.message}</small>}
          {!activeResult && activeIntegration?.lastError && <small className="inline-error">{activeIntegration.lastError}</small>}

          {active.id === 'notion' && (
            <form
              className="notion-import"
              onSubmit={(event) => {
                event.preventDefault();
                void importPage();
              }}
            >
              <input
                value={notionPage}
                onChange={(event) => setNotionPage(event.target.value)}
                placeholder="Paste a Notion page URL"
                aria-label="Notion page URL"
                autoComplete="off"
              />
              <button className="small-outline" type="submit" disabled={busy === 'notion:import' || !notionPage.trim()}>
                <FileText size={13} /> {busy === 'notion:import' ? 'Importing…' : 'Import page'}
              </button>
            </form>
          )}
          {active.id === 'notion' && imported && (
            <small className="inline-note">Imported “{imported}” into Artifacts. Open Library to read it.</small>
          )}

          {active.id === 'ollama' && activeModel?.verified && (
            <p className="connectors-hint">
              Local model in use: {activeModel.model}. {activeModel.free ? 'No API cost.' : ''}
            </p>
          )}

          <p className="connectors-hint">
            Credentials are encrypted with AES-256-GCM at rest. Saving a key triggers a real authenticated request; a failed check leaves the
            provider unverified instead of pretending it works.
          </p>
        </section>
      </div>
    </section>
  );
}
