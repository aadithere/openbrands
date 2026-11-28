import { useState } from 'react';
import { api, type DashboardData, type Lead } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

const emptyLead = { companyName: '', contactName: '', role: '', email: '', website: '', sourceUrl: '', notes: '', evidence: '', permissionBasis: '' };

export function GrowthView({ data, workspaceId, reload, notify }: Props) {
  const [lead, setLead] = useState(emptyLead);
  const [draftFor, setDraftFor] = useState<Lead | null>(null);
  const [draft, setDraft] = useState({ subject: '', body: '' });
  const [suppression, setSuppression] = useState({ channel: 'email', address: '', reason: 'Opt-out request' });
  const [busy, setBusy] = useState(false);

  const apollo = data.integrations.find((integration) => integration.provider === 'apollo');

  async function addLead() {
    if (!lead.companyName.trim()) return;
    setBusy(true);
    try {
      const result = await api.createLead(workspaceId, {
        ...lead,
        evidence: lead.evidence.split('\n').map((line) => line.trim()).filter(Boolean),
      });
      notify(result.created ? 'Lead stored with provenance' : 'Duplicate lead — existing record kept');
      setLead(emptyLead);
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function setStage(target: Lead, stage: string) {
    try {
      await api.updateLead(workspaceId, target.id, { stage });
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function createDraft() {
    if (!draftFor) return;
    setBusy(true);
    try {
      await api.createDraft(workspaceId, {
        leadId: draftFor.id,
        channel: 'email',
        subject: draft.subject || `${data.summary.workspace.name} × ${draftFor.companyName}`,
        body: draft.body,
        permissionBasis: draftFor.permissionBasis,
      });
      setDraftFor(null);
      setDraft({ subject: '', body: '' });
      await reload();
      notify('Draft saved. Request approval before sending.');
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function requestApproval(draftId: string) {
    try {
      await api.requestDraftApproval(workspaceId, draftId);
      await reload();
      notify('Approval requested for the exact message');
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function addSuppression() {
    if (!suppression.address.trim()) return;
    try {
      await api.addSuppression(workspaceId, suppression);
      setSuppression({ channel: 'email', address: '', reason: 'Opt-out request' });
      await reload();
      notify('Contact suppressed across future outreach');
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  const stages = ['discovered', 'needs_review', 'qualified', 'draft_ready', 'approved_to_contact', 'contacted', 'replied', 'call_booked', 'proposal', 'won', 'lost', 'suppressed'];

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">FREELANCE PIPELINE</span>
          <h1>Growth desk</h1>
          <p>Every lead keeps its source, retrieval time and permission basis. Drafts are prepared from recorded evidence; sending requires an approval bound to the exact message.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.leads.length}</strong><small>leads</small></div>
          <div><strong>{data.drafts.filter((item) => item.status === 'pending_approval').length}</strong><small>drafts pending</small></div>
          <div><strong>{data.summary.counts.pendingApprovals}</strong><small>approvals</small></div>
        </div>
      </header>

      <div className="panel-grid">
        <div className="soft-card">
          <span className="mini-label">LEAD SOURCING</span>
          <p className="muted small">Official Apollo API only — no scraping of logged-in pages, no purchased lists, no invented contact details.</p>
          <div className="inline-badges">
            <span className="count-pill">{apollo?.provider ?? 'apollo'}: {apollo?.status ?? 'not_configured'}</span>
            {!apollo?.configured && <span className="count-pill">Connect in Integrations</span>}
          </div>
          <p className="muted small">{apollo?.lastError ?? 'Apollo search will not run without a verified key and API entitlement.'}</p>
        </div>
        <div className="soft-card">
          <span className="mini-label">PIPELINE</span>
          <div className="inline-badges">
            {Object.entries(data.summary.pipeline).length === 0 && <span className="muted small">No leads recorded.</span>}
            {Object.entries(data.summary.pipeline).map(([stage, count]) => <span className="count-pill" key={stage}>{stage.replace(/_/g, ' ')}: {count}</span>)}
          </div>
        </div>
      </div>

      <h2 className="subheading">Add a lead from your own research</h2>
      <div className="form-grid">
        <label>Company<input value={lead.companyName} onChange={(event) => setLead({ ...lead, companyName: event.target.value })} /></label>
        <label>Contact name<input value={lead.contactName} onChange={(event) => setLead({ ...lead, contactName: event.target.value })} /></label>
        <label>Role<input value={lead.role} onChange={(event) => setLead({ ...lead, role: event.target.value })} /></label>
        <label>Email<input value={lead.email} onChange={(event) => setLead({ ...lead, email: event.target.value })} /></label>
        <label>Website<input value={lead.website} onChange={(event) => setLead({ ...lead, website: event.target.value })} /></label>
        <label>Source URL<input value={lead.sourceUrl} onChange={(event) => setLead({ ...lead, sourceUrl: event.target.value })} /></label>
        <label>Permission basis<input value={lead.permissionBasis} onChange={(event) => setLead({ ...lead, permissionBasis: event.target.value })} placeholder="e.g. published business contact address" /></label>
        <label className="span-2">Evidence (one per line)<textarea rows={2} value={lead.evidence} onChange={(event) => setLead({ ...lead, evidence: event.target.value })} placeholder="Observed facts with a date or source reference" /></label>
        <label className="span-2">Notes<textarea rows={2} value={lead.notes} onChange={(event) => setLead({ ...lead, notes: event.target.value })} /></label>
      </div>
      <div className="inline-buttons">
        <button className="primary-button" onClick={addLead} disabled={busy || !lead.companyName.trim()}>Store lead</button>
        <span className="muted small">Duplicates are rejected by a company/domain dedupe key.</span>
      </div>

      <h2 className="subheading">Leads</h2>
      {data.leads.length === 0 ? (
        <div className="empty-state"><strong>No leads yet</strong><span>Research is not fabricated. Add a verified lead or connect Apollo.</span></div>
      ) : (
        <div className="lead-list">
          {data.leads.map((item) => (
            <article className="lead-row lead-row-extended" key={item.id}>
              <div className="avatar-bubble">{item.companyName.slice(0, 1)}</div>
              <div className="lead-main">
                <strong>{item.companyName}</strong>
                <small>{item.contactName || 'No contact name'} · {item.role || 'role unknown'} · {item.email || 'no email'} · source: {item.source}</small>
                <p>{item.notes || 'No notes.'}</p>
                <details>
                  <summary>Fit score {item.fitScore ?? '—'} &amp; rationale</summary>
                  <ul className="rationale-list">
                    {(item.fitRationale.factors ?? []).map((factor) => (
                      <li key={factor.factor}><strong>{factor.factor}</strong> {factor.points}/{factor.max} — {factor.reason}</li>
                    ))}
                  </ul>
                  <small className="muted">{item.fitRationale.uncertainty}</small>
                  {item.sourceUrl && <small className="muted"> Source: {item.sourceUrl}</small>}
                </details>
                <div className="inline-buttons">
                  <select value={item.stage} onChange={(event) => setStage(item, event.target.value)}>
                    {stages.map((stage) => <option key={stage} value={stage}>{stage.replace(/_/g, ' ')}</option>)}
                  </select>
                  <button className="small-outline" onClick={() => { setDraftFor(item); setDraft({ subject: `${data.summary.workspace.name} × ${item.companyName}`, body: '' }); }}>Draft message</button>
                  {item.optedOut && <span className="status-pill pill-bad">opted out</span>}
                </div>
              </div>
              <span className="fit-tag">{item.fitScore ?? '—'}</span>
            </article>
          ))}
        </div>
      )}

      {draftFor && (
        <div className="inline-editor">
          <div className="agent-card-head">
            <strong>Draft for {draftFor.companyName}</strong>
            <button className="small-outline" onClick={() => setDraftFor(null)}>Cancel</button>
          </div>
          <label>Subject<input value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} /></label>
          <label>Body<textarea rows={8} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} placeholder="Use only recorded facts. Never invent a relationship, result or case study." /></label>
          <button className="primary-button" onClick={createDraft} disabled={busy || !draft.body.trim()}>Save draft</button>
        </div>
      )}

      <h2 className="subheading">Outreach drafts</h2>
      {data.drafts.length === 0 ? (
        <div className="empty-state"><strong>No drafts</strong><span>Drafts stay editable until you request approval.</span></div>
      ) : (
        <div className="draft-list">
          {data.drafts.map((item) => (
            <article className="draft-card" key={item.id}>
              <div className="agent-card-head">
                <strong>{item.subject || '(no subject)'}</strong>
                <StatusPill status={item.status} />
              </div>
              <small className="muted">{item.channel} · {new Date(item.createdAt).toLocaleString()}</small>
              <pre className="draft-body">{item.body}</pre>
              {item.status === 'draft' && <button className="small-primary" onClick={() => requestApproval(item.id)}>Request send approval</button>}
              {item.status === 'pending_approval' && <span className="inline-note">Waiting for approval in the Approvals inbox. Nothing has been sent.</span>}
            </article>
          ))}
        </div>
      )}

      <h2 className="subheading">Suppression list</h2>
      <div className="inline-form">
        <select value={suppression.channel} onChange={(event) => setSuppression({ ...suppression, channel: event.target.value })}>
          <option value="email">email</option>
          <option value="instagram">instagram</option>
          <option value="whatsapp">whatsapp</option>
        </select>
        <input value={suppression.address} onChange={(event) => setSuppression({ ...suppression, address: event.target.value })} placeholder="Email address or phone number" />
        <input value={suppression.reason} onChange={(event) => setSuppression({ ...suppression, reason: event.target.value })} placeholder="Reason" />
        <button className="secondary-button" onClick={addSuppression} disabled={!suppression.address.trim()}>Suppress</button>
      </div>
      <p className="muted small">Suppression is enforced in the send executor, not only in this form.</p>
    </section>
  );
}
