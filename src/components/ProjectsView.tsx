import { useState } from 'react';
import { api, type DashboardData } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

export function ProjectsView({ data, workspaceId, reload, notify }: Props) {
  const [name, setName] = useState('');
  const [type, setType] = useState('website');
  const [selectedArtifact, setSelectedArtifact] = useState<{ name: string; content: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function createProject() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.createProject(workspaceId, { name: name.trim(), type });
      setName('');
      await reload();
      notify('Project created');
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function openArtifact(artifactId: string) {
    try {
      const artifact = await api.artifactContent(workspaceId, artifactId);
      setSelectedArtifact(artifact);
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function workflowAction(runId: string, action: 'pause' | 'resume' | 'cancel') {
    try {
      await api.workflowAction(workspaceId, runId, action);
      await reload();
      notify(`Workflow ${action}d`);
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">PROJECTS & EXECUTION</span>
          <h1>Build workspace</h1>
          <p>Requests become durable plans with dependency-checked tasks. A failed or paused task never blocks the owner from stopping the run.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.projects.length}</strong><small>projects</small></div>
          <div><strong>{data.tasks.filter((task) => task.status === 'running').length}</strong><small>running</small></div>
          <div><strong>{data.artifacts.length}</strong><small>artifacts</small></div>
        </div>
      </header>

      <div className="panel-grid">
        <div className="soft-card">
          <span className="mini-label">NEW PROJECT</span>
          <div className="inline-form">
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Project name" />
            <select value={type} onChange={(event) => setType(event.target.value)}>
              <option value="website">Website</option>
              <option value="brand">Brand</option>
              <option value="content">Content</option>
              <option value="delivery">Delivery</option>
              <option value="campaign">Campaign</option>
              <option value="general">General</option>
            </select>
            <button className="primary-button" onClick={createProject} disabled={busy || !name.trim()}>Create</button>
          </div>
        </div>
        <div className="soft-card">
          <span className="mini-label">EXECUTION ENGINE</span>
          <p className="muted small">Durable SQLite queue with atomic leases, retries, cancellation and approval pauses. The runner tick processes eligible tasks automatically.</p>
          <div className="inline-badges">
            {Object.entries(data.summary.counts.tasks).map(([status, count]) => (
              <span className="count-pill" key={status}>{status.replace('_', ' ')}: {count}</span>
            ))}
          </div>
        </div>
      </div>

      <h2 className="subheading">Projects</h2>
      {data.projects.length === 0 ? (
        <div className="empty-state"><strong>No projects yet</strong><span>Create a project, then submit a request from Home or Build.</span></div>
      ) : (
        <div className="project-grid">
          {data.projects.map((project) => (
            <article className="project-card" key={project.id}>
              <div className="agent-card-head">
                <strong>{project.name}</strong>
                <StatusPill status={project.status} />
              </div>
              <small className="muted">{project.type} · {project.taskCounts.completed}/{project.taskCounts.total} tasks complete</small>
              {project.taskCounts.waitingApproval > 0 && <small className="inline-warn">{project.taskCounts.waitingApproval} task(s) waiting for approval</small>}
              {project.taskCounts.failed > 0 && <small className="inline-error">{project.taskCounts.failed} failed task(s)</small>}
              <div className="inline-buttons">
                {project.type === 'website' && <a className="small-outline" href={`/api/workspaces/${workspaceId}/projects/${project.id}/site`} target="_blank" rel="noreferrer">Open built site</a>}
              </div>
            </article>
          ))}
        </div>
      )}

      <h2 className="subheading">Workflow runs</h2>
      {data.workflows.length === 0 ? (
        <div className="empty-state"><strong>No workflow runs</strong><span>Ask OpenBrands for something from Home.</span></div>
      ) : (
        <div className="workflow-list">
          {data.workflows.map((workflow) => (
            <article className="workflow-card" key={workflow.id}>
              <div className="agent-card-head">
                <div>
                  <strong>{workflow.plan.objective || workflow.objective}</strong>
                  <small className="muted"> {workflow.workflowKey} · created {new Date(workflow.createdAt).toLocaleString()}</small>
                </div>
                <StatusPill status={workflow.status} />
              </div>
              {workflow.note && <p className="muted small">{workflow.note}</p>}
              <ol className="plan-steps">
                {workflow.tasks.map((task) => (
                  <li key={task.id}>
                    <span className={`step-dot step-${task.status}`} />
                    <div>
                      <strong>{task.title}</strong>
                      <small>{task.assignedAgent} · <StatusPill status={task.status} /></small>
                      {String(task.output?.summary ?? '') && <p>{String(task.output.summary)}</p>}
                      {task.error && <p className="inline-error">{task.error}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="inline-buttons">
                <button className="small-outline" onClick={() => workflowAction(workflow.id, 'pause')}>Pause</button>
                <button className="small-outline" onClick={() => workflowAction(workflow.id, 'resume')}>Resume</button>
                <button className="small-outline" onClick={() => workflowAction(workflow.id, 'cancel')}>Cancel</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <h2 className="subheading">Artifacts</h2>
      {data.artifacts.length === 0 ? (
        <div className="empty-state"><strong>No artifacts yet</strong><span>Research, design and QA artifacts appear here with checksums.</span></div>
      ) : (
        <div className="file-grid">
          {data.artifacts.map((artifact) => (
            <button className="file-card" key={artifact.id} onClick={() => openArtifact(artifact.id)}>
              <span className="mini-label">{artifact.artifactType.toUpperCase()}</span>
              <strong>{artifact.name}</strong>
              <small>{Math.max(1, Math.round(artifact.sizeBytes / 1024))} KB · {new Date(artifact.createdAt).toLocaleDateString()}</small>
            </button>
          ))}
        </div>
      )}

      {selectedArtifact && (
        <div className="artifact-viewer">
          <div className="agent-card-head">
            <strong>{selectedArtifact.name}</strong>
            <button className="small-outline" onClick={() => setSelectedArtifact(null)}>Close</button>
          </div>
          <pre>{selectedArtifact.content}</pre>
        </div>
      )}
    </section>
  );
}
