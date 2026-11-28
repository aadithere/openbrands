import { useEffect, useState } from 'react';
import { api, type DashboardData } from '../lib/api';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
  onOpenThemes: () => void;
  onLogout: () => void;
};

export function SettingsView({ data, workspaceId, reload, notify, onOpenThemes, onLogout }: Props) {
  const workspace = data.summary.workspace;
  const [budget, setBudget] = useState(String(workspace.settings.monthly_budget_usd ?? 0));
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [health, setHealth] = useState<{ version: string; localMode: boolean; runnerEnabled: boolean } | null>(null);
  const [paused, setPaused] = useState(workspace.settings.automation_paused);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);

  async function saveBudget() {
    const value = Number(budget);
    if (!Number.isFinite(value) || value < 0) {
      notify('Enter a non-negative monthly budget', 'error');
      return;
    }
    try {
      await api.setBudget(workspaceId, value);
      await reload();
      notify(value === 0 ? 'Paid model calls are now blocked' : `Monthly model budget set to $${value.toFixed(2)}`);
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function toggleAutomation() {
    setBusy(true);
    try {
      const next = !paused;
      await api.setAutomation(workspaceId, next);
      setPaused(next);
      await reload();
      notify(next ? 'All automation paused. External actions are blocked.' : 'Automation resumed. Approvals are still required.');
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function createCode() {
    try {
      const code = await api.pairingCode(workspaceId);
      setPairing(code);
      notify('Pairing code created. It expires in 10 minutes and works once.');
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function revoke(workerId: string) {
    try {
      await api.revokeWorker(workspaceId, workerId);
      await reload();
      notify('Worker revoked. Its token is invalid immediately.');
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">WORKSPACE CONFIGURATION</span>
          <h1>Settings</h1>
          <p>Approval mode is always on in this build. Pausing automation blocks every external execution, including already-approved actions.</p>
        </div>
      </header>

      <div className="settings-grid">
        <article className="settings-card">
          <h3>Appearance</h3>
          <p className="muted small">A shared theme applies to the workspace UI and is exported as design tokens for generated sites.</p>
          <div className="inline-buttons">
            <span className="count-pill">{workspace.theme_id}</span>
            <button className="secondary-button" onClick={onOpenThemes}>Browse 50 themes</button>
          </div>
        </article>

        <article className="settings-card">
          <h3>Automation &amp; approval</h3>
          <p className="muted small">Approval mode: <strong>enabled</strong>. External sends, publishing, deployment, spend and deletion always require a hash-bound approval.</p>
          <button className={paused ? 'primary-button' : 'secondary-button'} disabled={busy} onClick={toggleAutomation}>
            {paused ? 'Resume automation' : 'Pause all automation'}
          </button>
          {paused && <small className="inline-warn">Paused: execution endpoints will refuse all external actions.</small>}
        </article>

        <article className="settings-card">
          <h3>Model budget</h3>
          <p className="muted small">Paid model calls are blocked until a monthly cap is set. Cost figures are token-based estimates; provider invoices are authoritative.</p>
          <div className="inline-form">
            <input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="decimal" />
            <button className="secondary-button" onClick={saveBudget}>Save cap</button>
          </div>
          <small className="muted">Spent this month (estimated): ${data.summary.usage.totalUsd.toFixed(4)}</small>
        </article>

        <article className="settings-card">
          <h3>Local worker</h3>
          <p className="muted small">The worker connects outbound only. Pairing codes are single-use, expire after 10 minutes and can be revoked instantly.</p>
          <button className="secondary-button" onClick={createCode}>Generate pairing code</button>
          {pairing && (
            <div className="pairing-code">
              <strong>{pairing.code}</strong>
              <small className="muted">Expires {new Date(pairing.expiresAt).toLocaleTimeString()}</small>
              <pre>{`npm run worker:pair -- --code ${pairing.code} --root C:/path/to/projects`}</pre>
            </div>
          )}
          <div className="worker-list">
            {data.workers.items.length === 0 && <small className="muted">No workers paired.</small>}
            {data.workers.items.map((worker) => (
              <div className="worker-row" key={worker.id}>
                <div>
                  <strong>{worker.name}</strong>
                  <small>{worker.platform} · {worker.version} · {worker.capabilities.join(', ')}</small>
                  <small className={worker.revoked ? 'inline-error' : worker.online ? 'inline-ok' : 'inline-warn'}>
                    {worker.revoked ? 'revoked' : worker.online ? 'online' : 'offline'}
                  </small>
                </div>
                {!worker.revoked && <button className="small-outline" onClick={() => revoke(worker.id)}>Revoke</button>}
              </div>
            ))}
          </div>
        </article>

        <article className="settings-card">
          <h3>System</h3>
          <p className="muted small">Local control plane with a durable SQLite database. No provider secret is exposed to this page.</p>
          {health ? (
            <div className="inline-badges">
              <span className="count-pill">API {health.version}</span>
              <span className="count-pill">{health.localMode ? 'local owner mode' : 'hosted auth'}</span>
              <span className="count-pill">runner {health.runnerEnabled ? 'enabled' : 'disabled'}</span>
            </div>
          ) : <small className="inline-error">API health could not be read.</small>}
          <p className="muted small">Data directory: <code>data/</code> (SQLite DB, encrypted vault key and workspace artifacts). Never commit it.</p>
          <button className="secondary-button" onClick={onLogout}>Sign out of local session</button>
        </article>
      </div>
    </section>
  );
}
