import { useState } from 'react';
import { api, type DashboardData, type Integration } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

const PROVIDERS: Array<{ id: string; label: string; fields: Array<{ key: string; label: string; secret?: boolean; placeholder?: string }>; note: string }> = [
  { id: 'openai', label: 'OpenAI', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'Text and vision models. Usage is billed by OpenAI.' },
  { id: 'anthropic', label: 'Anthropic', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'Claude messages API.' },
  { id: 'gemini', label: 'Google Gemini', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'Gemini generateContent API.' },
  { id: 'ollama', label: 'Ollama (local)', fields: [{ key: 'baseUrl', label: 'Base URL', placeholder: 'http://127.0.0.1:11434' }], note: 'Runs on your machine; no API cost. Connected automatically when the daemon answers.' },
  { id: 'openrouter', label: 'OpenRouter', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'One key for many hosted models, including free ones. Usage is billed by OpenRouter.' },
  { id: 'nvidia', label: 'NVIDIA NIM', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'build.nvidia.com endpoint. Free credits first, then your NVIDIA account is billed.' },
  { id: 'notion', label: 'Notion', fields: [{ key: 'token', label: 'Integration token', secret: true }], note: 'Imports documents as Markdown. Create an internal integration at notion.so/my-integrations, share the page with it, then paste the token here.' },
  { id: 'claude_code', label: 'Claude Code', fields: [], note: 'Uses the Claude Code CLI already installed and signed in on this machine. Runs headless inside a sandbox.' },
  { id: 'codex', label: 'Codex CLI', fields: [], note: 'Uses the Codex CLI already installed on this machine. Runs headless inside a sandbox.' },
  { id: 'apollo', label: 'Apollo.io', fields: [{ key: 'apiKey', label: 'API key', secret: true }], note: 'Official API only. Search depends on your plan and credits.' },
  { id: 'meta', label: 'Meta', fields: [{ key: 'appId', label: 'App ID' }, { key: 'appSecret', label: 'App secret', secret: true }, { key: 'accessToken', label: 'Access token', secret: true }], note: 'Needs app review and account permissions for publishing.' },
  { id: 'instagram', label: 'Instagram', fields: [{ key: 'accessToken', label: 'Access token', secret: true }, { key: 'igUserId', label: 'IG user id' }], note: 'Professional account with content_publish permission.' },
  { id: 'whatsapp', label: 'WhatsApp Business', fields: [{ key: 'accessToken', label: 'Access token', secret: true }, { key: 'phoneNumberId', label: 'Phone number id' }], note: 'Requires approved templates and documented opt-in.' },
  { id: 'resend', label: 'Resend email', fields: [{ key: 'apiKey', label: 'API key', secret: true }, { key: 'from', label: 'Verified sender', placeholder: 'hello@yourdomain.com' }], note: 'Transactional sending with a verified domain.' },
  { id: 'supabase', label: 'Supabase', fields: [{ key: 'url', label: 'Project URL' }, { key: 'serviceRoleKey', label: 'Service role key', secret: true }], note: 'Optional hosted data plane. The service role key stays server-side.' },
];

function providerState(integration: Integration | undefined): string {
  if (!integration) return 'not_configured';
  return integration.status;
}

export function IntegrationsView({ data, workspaceId, reload, notify }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [notionPage, setNotionPage] = useState('');
  const [messages, setMessages] = useState<Record<string, string>>({});

  async function importNotionPage() {
    if (!notionPage.trim()) return;
    setBusy('notion');
    try {
      const result = await api.importNotionPage(workspaceId, notionPage.trim());
      setMessages((current) => ({ ...current, notion: `Imported “${result.import.name}” as a Markdown artifact.` }));
      setNotionPage('');
      notify(`Notion page imported: ${result.import.name}`);
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function scanLocal() {
    setScanning(true);
    try {
      const { scan } = await api.scanLocalRuntimes(workspaceId);
      notify(scan.ollama.message, scan.connected ? 'info' : 'error');
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setScanning(false);
    }
  }

  async function save(provider: string) {
    const credentials = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
    if (Object.keys(credentials).length === 0) {
      notify('Enter at least one credential value', 'error');
      return;
    }
    setBusy(provider);
    try {
      const result = await api.saveIntegration(workspaceId, { provider, credentials });
      setMessages((current) => ({ ...current, [provider]: result.integration.message }));
      notify(`${provider}: ${result.integration.state.replace(/_/g, ' ')}`, result.integration.state === 'connected_verified' ? 'info' : 'error');
      setValues({});
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function check(provider: string) {
    setBusy(provider);
    try {
      const result = await api.checkIntegration(workspaceId, provider);
      setMessages((current) => ({ ...current, [provider]: result.integration.message }));
      notify(`${provider}: ${result.integration.state.replace(/_/g, ' ')}`, result.integration.state === 'connected_verified' ? 'info' : 'error');
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(provider: string) {
    setBusy(provider);
    try {
      await api.disconnectIntegration(workspaceId, provider);
      setMessages((current) => ({ ...current, [provider]: 'Credentials removed. Provider is disconnected.' }));
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">CONNECTIONS</span>
          <h1>Integrations</h1>
          <p>A saved key is not a connection. Each provider must pass a real authenticated request before it is marked verified. Secrets are encrypted at rest and never sent to the browser.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.integrations.filter((item) => item.status === 'connected_verified').length}</strong><small>verified</small></div>
          <div><strong>{data.integrations.filter((item) => item.configured && item.status !== 'connected_verified').length}</strong><small>needs verification</small></div>
          <div><strong>{data.summary.models.filter((model) => model.configured).length}</strong><small>model providers</small></div>
        </div>
      </header>

      <div className="model-budget">
        {data.summary.models.map((model) => (
          <span className="count-pill" key={model.provider}>
            {model.provider}/{model.model} · {model.verified ? 'verified' : model.configured ? 'unverified' : 'not configured'}
            {model.free ? ' · local' : ''}
          </span>
        ))}
        <span className="count-pill">
          Budget: {data.summary.models[0]?.budget.capSet ? `$${data.summary.usage.totalUsd.toFixed(4)} of $${data.summary.models[0].budget.capUsd.toFixed(2)} this month` : 'not set — paid calls blocked'}
        </span>
        <button className="small-outline" disabled={scanning} onClick={scanLocal}>
          {scanning ? 'Scanning…' : 'Scan local runtimes'}
        </button>
      </div>

      <div className="integration-grid">
        {PROVIDERS.map((provider) => {
          const integration = data.integrations.find((item) => item.provider === provider.id);
          const state = providerState(integration);
          return (
            <article className="integration-card" key={provider.id}>
              <div className="agent-card-head">
                <strong>{provider.label}</strong>
                <StatusPill status={state} label={state.replace(/_/g, ' ')} />
              </div>
              <p className="muted small">{provider.note}</p>
              {integration?.accountLabel && <small className="muted">Account: {integration.accountLabel}</small>}
              {integration?.lastCheckedAt && <small className="muted">Checked {new Date(integration.lastCheckedAt).toLocaleString()}</small>}
              {integration?.lastError && <small className="inline-error">{integration.lastError}</small>}
              {messages[provider.id] && <small className="inline-note">{messages[provider.id]}</small>}
              {provider.id === 'notion' && (
                <div className="notion-import">
                  <input
                    value={notionPage}
                    onChange={(event) => setNotionPage(event.target.value)}
                    placeholder="Notion page URL or id"
                    autoComplete="off"
                  />
                  <button className="small-outline" disabled={busy === 'notion' || !notionPage.trim()} onClick={importNotionPage}>
                    Import page
                  </button>
                </div>
              )}
              <div className="inline-buttons">
                {provider.fields.length > 0 && (
                  <button className="small-outline" onClick={() => setOpen(open === provider.id ? null : provider.id)}>
                    {integration?.configured ? 'Update credentials' : 'Configure'}
                  </button>
                )}
                <button className="small-outline" disabled={busy === provider.id} onClick={() => check(provider.id)}>Check connection</button>
                {integration?.configured && <button className="small-outline" disabled={busy === provider.id} onClick={() => disconnect(provider.id)}>Disconnect</button>}
              </div>
              {open === provider.id && (
                <div className="credential-form">
                  {provider.fields.map((field) => (
                    <label key={field.key}>
                      {field.label}
                      <input
                        type={field.secret ? 'password' : 'text'}
                        value={values[field.key] ?? ''}
                        placeholder={field.placeholder ?? ''}
                        autoComplete="off"
                        onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                      />
                    </label>
                  ))}
                  <button className="primary-button" disabled={busy === provider.id} onClick={() => save(provider.id)}>Save and verify</button>
                  <small className="muted">Values are encrypted with AES-256-GCM and never returned by the API.</small>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
