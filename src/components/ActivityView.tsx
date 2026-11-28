import { useMemo, useState } from 'react';
import type { DashboardData } from '../lib/api';

export function ActivityView({ data }: { data: DashboardData }) {
  const [query, setQuery] = useState('');
  const events = useMemo(
    () => data.activity.events.filter((event) => `${event.type} ${JSON.stringify(event.payload)}`.toLowerCase().includes(query.toLowerCase())),
    [data.activity.events, query],
  );
  const audit = useMemo(
    () => data.activity.audit.filter((row) => JSON.stringify(row).toLowerCase().includes(query.toLowerCase())),
    [data.activity.audit, query],
  );

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">AUDIT &amp; ACTIVITY</span>
          <h1>What happened</h1>
          <p>Lifecycle events and append-only audit records. Secrets and message bodies are redacted from this feed.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.activity.events.length}</strong><small>events</small></div>
          <div><strong>{data.activity.audit.length}</strong><small>audit records</small></div>
        </div>
      </header>

      <div className="inline-form">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by event, agent, action…" />
        <a className="secondary-button" href={`/api/workspaces/${data.summary.workspace.id}/activity`} target="_blank" rel="noreferrer">Open raw JSON</a>
      </div>

      <div className="panel-grid">
        <div>
          <h2 className="subheading">Lifecycle events</h2>
          <div className="event-list">
            {events.length === 0 && <div className="empty-state"><strong>No matching events</strong><span>Events appear as plans, tasks and approvals progress.</span></div>}
            {events.slice(0, 40).map((event) => (
              <div className="event-row" key={event.id}>
                <span className="event-dot" />
                <div>
                  <strong>{event.type}</strong>
                  <small>{new Date(event.occurredAt).toLocaleString()}</small>
                  <p>{JSON.stringify(event.payload)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="subheading">Audit trail</h2>
          <div className="event-list">
            {audit.length === 0 && <div className="empty-state"><strong>No matching audit records</strong><span>Approvals, workspace changes and external actions are recorded here.</span></div>}
            {audit.slice(0, 40).map((row) => (
              <div className="event-row" key={String(row.id)}>
                <span className="event-dot" />
                <div>
                  <strong>{String(row.eventType)}</strong>
                  <small>{String(row.actorType)}{row.actorId ? `:${String(row.actorId).slice(0, 8)}` : ''} · {new Date(String(row.createdAt)).toLocaleString()}</small>
                  <p>{JSON.stringify(row.details)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
