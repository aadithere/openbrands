import { useState } from 'react';
import { api, type Approval } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  workspaceId: string;
  approvals: Approval[];
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

export function ApprovalsPanel({ workspaceId, approvals, reload, notify }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});

  async function decide(approval: Approval, decision: 'approve' | 'reject') {
    setBusy(approval.id);
    try {
      await api.decideApproval(workspaceId, approval.id, decision);
      notify(decision === 'approve' ? 'Approved. Execution is a separate step.' : 'Rejected. The action cannot be executed.');
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function execute(approval: Approval) {
    setBusy(approval.id);
    try {
      const response = await api.executeApproval(workspaceId, approval.id);
      setResults((current) => ({ ...current, [approval.id]: `${response.result.status}: ${response.result.detail}` }));
      notify(response.result.status === 'succeeded' ? response.result.detail : `Not executed — ${response.result.detail}`, response.result.status === 'succeeded' ? 'info' : 'error');
      await reload();
    } catch (error) {
      const message = (error as Error).message;
      setResults((current) => ({ ...current, [approval.id]: message }));
      notify(message, 'error');
    } finally {
      setBusy(null);
    }
  }

  if (approvals.length === 0) {
    return <div className="empty-state"><strong>All caught up</strong><span>Nothing is waiting for your decision.</span></div>;
  }

  return (
    <div className="approval-list">
      {approvals.map((approval) => (
        <article className={`approval-card ${approval.status}`} key={approval.id}>
          <div className="approval-head">
            <div>
              <span className="mini-label">{approval.actionType.replace('.', ' / ').toUpperCase()}</span>
              <strong>{approval.target || 'External action'}</strong>
              <small className="muted">{approval.sideEffect}</small>
            </div>
            <div className="approval-head-right">
              <StatusPill status={approval.status} />
              {approval.highFriction && <span className="status-pill pill-bad">high friction</span>}
            </div>
          </div>
          <div className="approval-meta">
            <span>Risk: {approval.risk}</span>
            <span>Expires: {new Date(approval.expiresAt).toLocaleString()}</span>
            <span>Payload hash: <code>{approval.payloadHash.slice(0, 12)}…</code></span>
            {approval.cost.amount > 0 && <span>Cost: {approval.cost.currency} {approval.cost.amount}</span>}
          </div>
          <p className="approval-reason">{approval.reason}</p>
          <div className="data-categories">
            {approval.dataCategories.map((category) => <span className="count-pill" key={category}>{category}</span>)}
          </div>
          <button className="text-button" onClick={() => setExpanded(expanded === approval.id ? null : approval.id)}>
            {expanded === approval.id ? 'Hide' : 'View'} exact payload
          </button>
          {expanded === approval.id && (
            <pre className="payload-preview">{JSON.stringify(approval.payload, null, 2)}</pre>
          )}
          {results[approval.id] && <p className="inline-note">{results[approval.id]}</p>}
          <div className="inline-buttons">
            {approval.status === 'pending' && (
              <>
                <button className="small-primary" disabled={busy === approval.id} onClick={() => decide(approval, 'approve')}>Approve</button>
                <button className="small-outline" disabled={busy === approval.id} onClick={() => decide(approval, 'reject')}>Reject</button>
              </>
            )}
            {approval.status === 'approved' && !approval.executedAt && (
              <button className="small-primary" disabled={busy === approval.id} onClick={() => execute(approval)}>Execute approved action</button>
            )}
            {approval.executedAt && <span className="inline-note">Executed {new Date(approval.executedAt).toLocaleString()}</span>}
          </div>
        </article>
      ))}
    </div>
  );
}
