import { useState } from 'react';
import type { ModuleItem } from '../data/modules';
import { api, type BusinessMode, type DashboardData } from '../lib/api';
import { Icon } from './Icon';
import { ApprovalsPanel } from './ApprovalsPanel';
import { StatusPill } from './StatusPill';

type Props = {
  module: ModuleItem;
  mode: BusinessMode;
  workspaceId: string;
  data: DashboardData;
  onClose: () => void;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
  onOpenThemes: () => void;
  onNavigate: (tab: string) => void;
};

const titles: Record<string, string> = {
  research: 'Research desk',
  browser: 'Browser workspace',
  outreach: 'Prospect pipeline',
  social: 'Social studio',
  build: 'Build workspace',
  ads: 'Campaign studio',
  messages: 'Message inbox',
  documents: 'Documents & questionnaires',
  image: 'Image studio',
  videos: 'Video quality studio',
  schedule: 'Schedule',
  library: 'Asset library',
  settings: 'Workspace settings',
  approvals: 'Approval center',
};

export function ModuleModal({ module, mode, workspaceId, data, onClose, reload, notify, onOpenThemes, onNavigate }: Props) {
  const [query, setQuery] = useState('');
  const [videoPath, setVideoPath] = useState('');
  const [scope, setScope] = useState({ person: '', reference: '', hosts: '', validUntil: '' });
  const [busy, setBusy] = useState(false);
  const workspace = data.summary.workspace;
  const workerOnline = data.workers.items.some((worker) => worker.online && !worker.revoked);
  const apollo = data.integrations.find((integration) => integration.provider === 'apollo');

  async function run(message: string, projectName?: string) {
    setBusy(true);
    try {
      const { workflow } = await api.command(workspaceId, { message, projectName: projectName ?? message.slice(0, 70) });
      await reload();
      notify(`Plan created with ${workflow.tasks.length} tasks. Track progress in Build.`);
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function reviewVideo() {
    if (!videoPath.trim()) return;
    setBusy(true);
    try {
      await api.videoReview(workspaceId, { path: videoPath.trim(), maxRevisions: 2 });
      setVideoPath('');
      await reload();
      notify('Video review queued');
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addAuthorisation() {
    setBusy(true);
    try {
      await api.addAuthorisation(workspaceId, {
        authorisingPerson: scope.person,
        authorisationReference: scope.reference,
        exactHosts: scope.hosts.split(',').map((host) => host.trim()).filter(Boolean),
        permittedMethods: ['passive'],
        validUntil: scope.validUntil ? new Date(scope.validUntil).toISOString() : new Date(Date.now() + 86_400_000).toISOString(),
        rateLimitPerMinute: 10,
        exclusions: [],
      });
      await reload();
      notify('Authorisation recorded. Passive checks may run; active tests still need approval.');
      setScope({ person: '', reference: '', hosts: '', validUntil: '' });
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="module-modal" role="dialog" aria-modal="true" aria-labelledby="module-title">
        <header className="modal-header module-header">
          <div className="module-title-lockup">
            <span className={`module-icon module-${module.id}`}><Icon name={module.icon} size={21} /></span>
            <div>
              <span className="eyebrow">OPENBRANDS WORKSPACE</span>
              <h2 id="module-title">{titles[module.id] ?? module.label}</h2>
              <p>{module.description}</p>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close module"><Icon name="X" /></button>
        </header>

        <div className="module-content">
          {module.id === 'research' && (
            <>
              <div className="search-launch">
                <Icon name="Search" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Public source URLs or a research brief" />
                <button className="primary-button" disabled={busy} onClick={() => run(`Research and summarise: ${query || 'the workspace niche and competitors'}`)}>Research</button>
              </div>
              <div className="info-strip"><Icon name="Info" /><span>Research fetches public pages only, blocks private-network hosts and records the retrieval timestamp. It does not invent facts when no source is available.</span></div>
              <div className="two-column-cards">
                <div className="soft-card">
                  <span className="mini-label">SOURCES COLLECTED</span>
                  <strong>{data.artifacts.filter((artifact) => artifact.artifactType === 'research').length} research artifacts</strong>
                  <p>Open Build → Artifacts to read citations and excerpts.</p>
                </div>
                <div className="soft-card">
                  <span className="mini-label">LEADS</span>
                  <strong>{data.leads.length} leads</strong>
                  <p>Apollo status: {apollo?.status ?? 'not configured'}.</p>
                  <button className="text-button" onClick={() => { onNavigate('growth'); onClose(); }}>Open growth desk <Icon name="ArrowUpRight" size={14} /></button>
                </div>
              </div>
            </>
          )}

          {module.id === 'browser' && (
            <>
              <div className="info-strip"><Icon name="Globe" /><span>Browser tasks run on the paired local worker inside an isolated profile ({workerOnline ? 'worker online' : 'no worker online'}). Allowed domains are enforced before and after navigation.</span></div>
              <div className="inline-form">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="https://your-approved-site.com" />
                <button
                  className="primary-button"
                  disabled={busy || !query.trim()}
                  onClick={async () => {
                    try {
                      const raw = query.startsWith('http') ? query : `https://${query}`;
                      const host = new URL(raw).hostname;
                      await api.enqueueJob(workspaceId, 'browser.capture', { kind: 'browser.capture', url: raw, allowedDomains: [host], screenshot: true });
                      await reload();
                      notify('Browser capture queued for the worker');
                    } catch (error) {
                      notify((error as Error).message, 'error');
                    }
                  }}
                >
                  Queue capture
                </button>
              </div>
              <div className="worker-jobs">
                {data.workers.jobs.length === 0 && <small className="muted">No worker jobs yet.</small>}
                {data.workers.jobs.map((job) => (
                  <div className="tool-row" key={String(job.id)}>
                    <code>{String(job.kind)}</code>
                    <StatusPill status={String(job.status)} />
                    <span>{job.error ? String(job.error) : ''}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {module.id === 'outreach' && (
            <>
              <div className="compliance-note"><Icon name="ShieldCheck" /><div><strong>Human-reviewed outreach</strong><p>Every first contact needs an approval bound to the exact recipient and message. Suppression is enforced at send time.</p></div></div>
              <div className="pipeline-strip">
                {Object.entries(data.summary.pipeline).length === 0
                  ? <div><b>0</b><small>No leads</small></div>
                  : Object.entries(data.summary.pipeline).slice(0, 4).map(([stage, count]) => <div key={stage}><b>{count}</b><small>{stage.replace(/_/g, ' ')}</small></div>)}
              </div>
              <div className="inline-buttons">
                <button className="primary-button" onClick={() => { onNavigate('growth'); onClose(); }}>Open growth desk</button>
                <button className="secondary-button" disabled={busy} onClick={() => run(`Research and qualify leads for ${workspace.niche || 'the service offer'}`)}>Run lead research</button>
              </div>
            </>
          )}

          {module.id === 'social' && (
            <>
              <div className="info-strip"><Icon name="ShieldCheck" /><span>Content items are drafts. Publishing is a separate approval-gated action on a connected professional account.</span></div>
              <div className="inline-buttons">
                <button className="primary-button" disabled={busy} onClick={() => run(`Create a 7-day ${mode} content plan for ${workspace.name}`)}>Create 7-day content plan</button>
                <button className="secondary-button" onClick={() => { onNavigate('content'); onClose(); }}>Open content studio</button>
              </div>
              <div className="content-list compact">
                {data.content.items.slice(0, 5).map((item) => (
                  <div className="content-row" key={item.id}>
                    <strong>{item.title}</strong>
                    <small>{item.channel} · {item.status}</small>
                  </div>
                ))}
              </div>
            </>
          )}

          {module.id === 'build' && (
            <>
              <div className="inline-buttons">
                <button className="primary-button" disabled={busy} onClick={() => run(`Build a website for ${workspace.name} with a clear offer and contact section`)}>Build a website</button>
                <button className="secondary-button" onClick={onOpenThemes}>Customer site themes</button>
                <button className="secondary-button" onClick={() => { onNavigate('projects'); onClose(); }}>Open Build workspace</button>
              </div>
              <div className="two-column-cards">
                <div className="soft-card">
                  <span className="mini-label">USER-FLOW QA</span>
                  <strong>Functional checks</strong>
                  <p>The QA agent checks structure, links, labels, alt text, viewport and asset integrity. Playwright flows run on the worker.</p>
                  <button className="text-button" disabled={busy} onClick={() => run('Run quality checks on the generated website')}>Run QA <Icon name="ArrowUpRight" size={14} /></button>
                </div>
                <div className="soft-card">
                  <span className="mini-label">AUTHORISED SECURITY</span>
                  <strong>Scope first, passive first</strong>
                  <input className="scope-input" value={scope.hosts} onChange={(event) => setScope({ ...scope, hosts: event.target.value })} placeholder="exact-host.com, www.exact-host.com" />
                  <input className="scope-input" value={scope.person} onChange={(event) => setScope({ ...scope, person: event.target.value })} placeholder="Authorising person" />
                  <input className="scope-input" value={scope.reference} onChange={(event) => setScope({ ...scope, reference: event.target.value })} placeholder="Written authorisation reference" />
                  <input className="scope-input" type="date" value={scope.validUntil} onChange={(event) => setScope({ ...scope, validUntil: event.target.value })} />
                  <button className="text-button" disabled={busy || !scope.hosts || !scope.person || !scope.reference} onClick={addAuthorisation}>Record authorisation <Icon name="ArrowUpRight" size={14} /></button>
                </div>
              </div>
              <div className="inline-badges">
                {data.security.items.length === 0 && <span className="muted small">No authorisations recorded.</span>}
                {data.security.items.map((authorisation) => (
                  <span className="count-pill" key={authorisation.id}>{authorisation.exactHosts.join(', ')} · until {new Date(authorisation.validUntil).toLocaleDateString()}</span>
                ))}
              </div>
              <small className="muted">Active scanning requires a separate high-friction approval. No scan starts from this screen.</small>
            </>
          )}

          {module.id === 'ads' && (
            <>
              <div className="campaign-card">
                <div className="campaign-preview"><Icon name="Megaphone" size={30} /><span>CAMPAIGN DRAFT</span></div>
                <div className="campaign-info">
                  <span className="status-pill pending">No ad account connected</span>
                  <h3>Plan without spending</h3>
                  <p>OpenBrands can prepare the objective, audience hypothesis, creative angles and measurement plan. Activation, budget changes and spend require a financial approval bound to the exact campaign.</p>
                  <button className="primary-button" disabled={busy} onClick={() => run('Prepare a Meta campaign plan and creative brief')}>Prepare campaign plan</button>
                </div>
              </div>
              <div className="info-strip"><Icon name="LockKeyhole" /><span>No ad platform is connected in this workspace, so no campaign can be activated.</span></div>
            </>
          )}

          {module.id === 'messages' && (
            <>
              <div className="info-strip"><Icon name="Info" /><span>Inbound email and social connectors are not configured. Replies are never fetched from a personal mailbox or browser session without an official connection.</span></div>
              {data.drafts.length === 0 ? <div className="empty-state"><strong>No conversations</strong><span>Outreach drafts appear here once prepared.</span></div> : (
                <div className="draft-list">
                  {data.drafts.map((item) => (
                    <div className="draft-card" key={item.id}>
                      <div className="agent-card-head"><strong>{item.subject || '(no subject)'}</strong><StatusPill status={item.status} /></div>
                      <pre className="draft-body">{item.body}</pre>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {module.id === 'documents' && (
            <>
              <div className="inline-buttons">
                <button className="primary-button" disabled={busy} onClick={() => run('Prepare a client questionnaire and delivery brief', 'Client onboarding')}>Prepare questionnaire</button>
              </div>
              <div className="file-grid">
                {data.questionnaires.length === 0 && <div className="empty-state"><strong>No questionnaires</strong><span>Generate one from a client onboarding run.</span></div>}
                {data.questionnaires.map((questionnaire) => (
                  <div className="file-card" key={questionnaire.id}>
                    <span className="mini-label">{questionnaire.status.toUpperCase()}</span>
                    <strong>{questionnaire.title}</strong>
                    <small>{questionnaire.questions.length} questions · {questionnaire.responseCount} responses</small>
                  </div>
                ))}
              </div>
            </>
          )}

          {module.id === 'image' && (
            <div className="image-studio">
              <div className="image-stage"><div className="image-stage-orb" /><span>BRIEF ONLY</span><small>No image generator is configured</small></div>
              <div className="image-controls">
                <label>Describe the asset<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. editorial product campaign for a running brand" /></label>
                <button className="primary-button" disabled={busy} onClick={() => run(`Write an image brief and art direction for: ${query || 'a brand visual'}`)}>Create brief <Icon name="Sparkles" size={15} /></button>
                <small className="muted">Image generation requires a configured provider. Without one, only a brief is produced — no image is fabricated.</small>
              </div>
            </div>
          )}

          {module.id === 'videos' && (
            <>
              <div className="video-input-card">
                <div className="video-placeholder"><Icon name="Video" size={32} /><span>LOCAL QA</span></div>
                <div className="video-input">
                  <label>Video path inside the project<input value={videoPath} onChange={(event) => setVideoPath(event.target.value)} placeholder="clips/launch.mp4" /></label>
                  <button className="primary-button" disabled={busy || !videoPath.trim()} onClick={reviewVideo}>Run FFmpeg review</button>
                </div>
              </div>
              <div className="quality-grid">
                {[{ title: 'Hook', desc: 'First 1-3 seconds need human review.' }, { title: 'Black frames', desc: 'Detected automatically.' }, { title: 'Silence', desc: 'Audio gaps detected.' }, { title: 'Aspect ratio', desc: 'Platform fit checked.' }, { title: 'Captions', desc: 'Manual / provider dependent.' }, { title: 'CTA', desc: 'Owner review required.' }].map((item) => (
                  <div className="quality-card" key={item.title}><strong>{item.title}</strong><p>{item.desc}</p></div>
                ))}
              </div>
              <div className="info-strip"><Icon name="RefreshCw" /><span>Revision limit is recorded per review (default 2). After that the owner decides. Publishing is a separate approval.</span></div>
            </>
          )}

          {module.id === 'schedule' && (
            <>
              <div className="schedule-list">
                {data.workflows.length === 0 && <div className="empty-state"><strong>Nothing scheduled</strong><span>Workflow runs appear here with pause and resume controls.</span></div>}
                {data.workflows.slice(0, 8).map((workflow) => (
                  <div className="schedule-row" key={workflow.id}>
                    <b>{new Date(workflow.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b>
                    <span>{workflow.plan.objective || workflow.objective}</span>
                    <StatusPill status={workflow.status} />
                  </div>
                ))}
              </div>
              <button className="secondary-button" onClick={() => { onNavigate('projects'); onClose(); }}>Open Build workspace</button>
            </>
          )}

          {module.id === 'library' && (
            <>
              <div className="file-grid">
                {data.artifacts.length === 0 && <div className="empty-state"><strong>No artifacts</strong><span>Generated documents, research and QA reports appear here.</span></div>}
                {data.artifacts.slice(0, 12).map((artifact) => (
                  <div className="file-card" key={artifact.id}>
                    <Icon name="FileText" size={22} />
                    <strong>{artifact.name}</strong>
                    <small>{artifact.artifactType} · {Math.max(1, Math.round(artifact.sizeBytes / 1024))} KB</small>
                  </div>
                ))}
              </div>
              <button className="secondary-button" onClick={() => { onNavigate('projects'); onClose(); }}>Open artifacts</button>
            </>
          )}

          {module.id === 'settings' && (
            <>
              <div className="settings-row"><div><strong>Customer site theme</strong><p>{workspace.theme_id} · the app itself stays on the OpenBrands skin.</p></div><button className="secondary-button" onClick={onOpenThemes}>Browse themes</button></div>
              <div className="settings-row"><div><strong>Approval mode</strong><p>External actions require an exact approval.</p></div><span className="status-pill good">Enabled</span></div>
              <div className="settings-row"><div><strong>Automation</strong><p>{workspace.settings.automation_paused ? 'Paused — execution blocked.' : 'Running local work.'}</p></div><span className={`status-pill ${workspace.settings.automation_paused ? 'pending' : 'good'}`}>{workspace.settings.automation_paused ? 'Paused' : 'Active'}</span></div>
              <div className="settings-row"><div><strong>Model providers</strong><p>{data.summary.models.filter((model) => model.configured).length} configured</p></div><button className="secondary-button" onClick={() => { onNavigate('integrations'); onClose(); }}>Manage</button></div>
              <div className="settings-row"><div><strong>Local worker</strong><p>{data.workers.items.filter((worker) => worker.online).length} online</p></div><button className="secondary-button" onClick={() => { onNavigate('settings'); onClose(); }}>Pair a worker</button></div>
            </>
          )}

          {module.id === 'approvals' && (
            <ApprovalsPanel workspaceId={workspaceId} approvals={data.approvals} reload={reload} notify={notify} />
          )}
        </div>

        <footer className="module-footer">
          <span><i className="online-dot" /> {mode === 'brand' ? 'Brand' : 'Freelance'} workspace · approval mode on</span>
          <button className="text-button" onClick={onClose}>Close workspace <Icon name="X" size={14} /></button>
        </footer>
      </section>
    </div>
  );
}
