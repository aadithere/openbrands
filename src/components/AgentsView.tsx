import type { DashboardData } from '../lib/api';
import { StatusPill } from './StatusPill';

export function AgentsView({ data }: { data: DashboardData }) {
  const lastRunByAgent = new Map<string, DashboardData['agents']['runs'][number]>();
  for (const run of data.agents.runs) {
    if (!lastRunByAgent.has(run.agentKey)) lastRunByAgent.set(run.agentKey, run);
  }

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">AGENT WORKFORCE</span>
          <h1>Your AI team</h1>
          <p>Every agent has a fixed tool allowlist, runtime budget and approval boundary. Agents can request an external action but can never approve it.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.agents.agents.length}</strong><small>agents</small></div>
          <div><strong>{data.agents.runs.filter((run) => run.status === 'running').length}</strong><small>running</small></div>
          <div><strong>{data.agents.runs.filter((run) => run.status === 'waiting_approval').length}</strong><small>awaiting you</small></div>
        </div>
      </header>

      <div className="agent-grid">
        {data.agents.agents.map((agent) => {
          const lastRun = lastRunByAgent.get(agent.key);
          return (
            <article className="agent-card" key={agent.key}>
              <div className="agent-card-head">
                <strong>{agent.label}</strong>
                <StatusPill status={lastRun?.status ?? 'idle'} label={lastRun ? undefined : 'idle'} />
              </div>
              <p>{agent.description}</p>
              <div className="agent-meta">
                <span>{agent.allowedTools.length} tools</span>
                <span>{agent.maxRuntimeSeconds}s budget</span>
                <span>{agent.canRequestExternalAction ? 'can request approval' : 'no external actions'}</span>
              </div>
              <small className="muted">{agent.allowedTools.join(' · ')}</small>
              {lastRun?.error && <small className="inline-error">{lastRun.error}</small>}
            </article>
          );
        })}
      </div>

      <h2 className="subheading">Recent runs</h2>
      {data.agents.runs.length === 0 ? (
        <div className="empty-state"><strong>No agent runs yet</strong><span>Submit a request from Home to create a plan.</span></div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Agent</th><th>Status</th><th>Model</th><th>Output</th><th>Started</th></tr></thead>
            <tbody>
              {data.agents.runs.slice(0, 25).map((run) => (
                <tr key={run.id}>
                  <td>{run.agentKey}</td>
                  <td><StatusPill status={run.status} /></td>
                  <td>{run.model ? `${run.provider}/${run.model}` : 'deterministic'}</td>
                  <td className="cell-clip">{String(run.output?.summary ?? run.error ?? '—')}</td>
                  <td>{run.startedAt ? new Date(run.startedAt).toLocaleTimeString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="subheading">Tool calls</h2>
      {data.agents.toolCalls.length === 0 ? (
        <div className="empty-state"><strong>No tool calls recorded</strong><span>Tool execution is logged with risk class and duration.</span></div>
      ) : (
        <div className="tool-list">
          {data.agents.toolCalls.slice(0, 20).map((call) => (
            <div className="tool-row" key={String(call.id)}>
              <code>{String(call.tool_name)}</code>
              <span className="mini-label">{String(call.risk)}</span>
              <span>{call.error ? String(call.error) : 'ok'}</span>
              <time>{call.duration_ms ? `${call.duration_ms}ms` : ''}</time>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
