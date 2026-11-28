import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, ChevronDown, CircleHelp, Plus, Search, SlidersHorizontal, UserCircle2 } from 'lucide-react';
import { modules } from './data/modules';
import { themes } from './data/themes';
import { usePersistedState } from './hooks/usePersistedState';
import { useWorkspaceData } from './hooks/useWorkspaceData';
import { Icon } from './components/Icon';
import { Dock } from './components/Dock';
import { OnboardingModal } from './components/OnboardingModal';
import { ThemeLibrary } from './components/ThemeLibrary';
import { ModuleModal } from './components/ModuleModal';
import { AgentsView } from './components/AgentsView';
import { ProjectsView } from './components/ProjectsView';
import { GrowthView } from './components/GrowthView';
import { ContentStudio } from './components/ContentStudio';
import { IntegrationsView } from './components/IntegrationsView';
import { ActivityView } from './components/ActivityView';
import { SettingsView } from './components/SettingsView';
import { StatusPill } from './components/StatusPill';
import { ApiError, api, type Workflow, type Workspace } from './lib/api';
import type { ThemePreset, WorkspaceProfile } from './types';

type Tab = 'home' | 'projects' | 'agents' | 'growth' | 'content' | 'integrations' | 'activity' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'home', label: 'Home', icon: 'LayoutDashboard' },
  { id: 'projects', label: 'Build', icon: 'PanelsTopLeft' },
  { id: 'agents', label: 'Agents', icon: 'Bot' },
  { id: 'growth', label: 'Growth', icon: 'Target' },
  { id: 'content', label: 'Content', icon: 'Heart' },
  { id: 'integrations', label: 'Integrations', icon: 'Globe' },
  { id: 'activity', label: 'Activity', icon: 'Activity' },
];

function themeTone(canvas: string): 'dark' | 'light' {
  const match = /^#([0-9a-f]{6})$/i.exec(canvas.trim());
  if (!match) return 'dark';
  const value = Number.parseInt(match[1], 16);
  const luminance = (0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255;
  return luminance < 0.5 ? 'dark' : 'light';
}

function applyTheme(theme: ThemePreset) {
  const root = document.documentElement;
  root.dataset.tone = themeTone(theme.canvas);
  root.style.setProperty('--canvas', theme.canvas);
  root.style.setProperty('--panel', theme.panel);
  root.style.setProperty('--panel-strong', theme.panelStrong);
  root.style.setProperty('--text', theme.text);
  root.style.setProperty('--muted', theme.muted);
  root.style.setProperty('--border', theme.border);
  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--accent-soft', theme.accentSoft);
  root.style.setProperty('--radius', theme.radius);
  root.style.setProperty('--app-font', `"${theme.font}", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`);
  root.style.setProperty('--card-shadow', theme.shadow);
}

function timeLabel() {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date());
}

function App() {
  const [bootState, setBootState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [bootError, setBootError] = useState('');
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = usePersistedState<string | null>('openbrands.activeWorkspaceId', null);
  const [tab, setTab] = useState<Tab>('home');
  const [activeModule, setActiveModule] = useState<string | null>(null);
  const [showThemes, setShowThemes] = useState(false);
  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [chatOpen, setChatOpen] = useState(() => window.matchMedia('(min-width: 761px)').matches);
  const [sending, setSending] = useState(false);
  const [lastWorkflow, setLastWorkflow] = useState<Workflow | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'info' | 'error'>('info');

  const workspace = workspaces.find((item) => item.id === activeWorkspaceId) ?? workspaces[0] ?? null;
  const themeId = workspace?.theme_id ?? 'midnight';
  const selectedTheme = useMemo(() => themes.find((theme) => theme.id === themeId) ?? themes[0], [themeId]);
  const { data, error: dataError, reload } = useWorkspaceData(workspace?.id ?? null);
  const mode = workspace?.mode ?? 'brand';

  useEffect(() => { applyTheme(selectedTheme); }, [selectedTheme]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => { void boot(); }, []);

  async function boot() {
    setBootState('loading');
    try {
      try {
        await api.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await api.localLogin();
        } else {
          throw error;
        }
      }
      const response = await api.workspaces();
      setWorkspaces(response.items);
      if (response.items.length > 0 && !response.items.some((item) => item.id === activeWorkspaceId)) {
        setActiveWorkspaceId(response.items[0].id);
      }
      setShowOnboarding(response.items.length === 0);
      setBootState('ready');
    } catch (error) {
      setBootError(error instanceof Error ? error.message : 'Could not reach the OpenBrands API.');
      setBootState('error');
    }
  }

  function notify(message: string, tone: 'info' | 'error' = 'info') {
    setNotice(message);
    setNoticeTone(tone);
  }

  async function refreshWorkspaces() {
    const response = await api.workspaces();
    setWorkspaces(response.items);
    return response.items;
  }

  async function handleWorkspaceComplete(profile: WorkspaceProfile) {
    const response = await api.createWorkspace({
      name: profile.name,
      mode: profile.mode,
      entryPath: profile.path,
      niche: profile.niche,
      website: profile.website ?? '',
      themeId: profile.themeId,
    });
    await refreshWorkspaces();
    setActiveWorkspaceId(response.workspace.id);
    setShowOnboarding(false);
    setTab('home');
    notify(`${response.workspace.name} workspace created`);
    await reload();
  }

  async function chooseTheme(theme: ThemePreset) {
    applyTheme(theme);
    if (!workspace) return;
    try {
      const response = await api.updateWorkspace(workspace.id, { themeId: theme.id });
      setWorkspaces((current) => current.map((item) => item.id === workspace.id ? response.workspace : item));
      notify(`${theme.name} applied`);
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function toggleAutomation() {
    if (!workspace) return;
    try {
      const next = !workspace.settings.automation_paused;
      await api.setAutomation(workspace.id, next);
      await refreshWorkspaces();
      await reload();
      notify(next ? 'Automation paused — external actions blocked' : 'Automation resumed — approvals still required');
    } catch (error) {
      notify((error as Error).message, 'error');
    }
  }

  async function submitPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || !workspace) return;
    setSending(true);
    setChatOpen(true);
    try {
      const response = await api.command(workspace.id, { message: text, projectName: text.slice(0, 70), themeId });
      setLastWorkflow(response.workflow);
      setPrompt('');
      notify(`Plan created: ${response.workflow.tasks.length} tasks queued`);
      await reload();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setSending(false);
    }
  }

  async function signOut() {
    try {
      await api.logout();
    } finally {
      window.location.reload();
    }
  }

  const pendingApprovals = data?.approvals.filter((approval) => approval.status === 'pending').length ?? 0;
  const activeModuleItem = modules.find((module) => module.id === activeModule) ?? null;

  if (bootState === 'loading') {
    return (
      <div className="boot-screen">
        <span className="brand-mark">O</span>
        <strong>Starting OpenBrands…</strong>
        <small>Connecting to the local control plane.</small>
      </div>
    );
  }

  if (bootState === 'error') {
    return (
      <div className="boot-screen">
        <span className="brand-mark">O</span>
        <strong>The local API is not reachable</strong>
        <small>{bootError}</small>
        <small>Run <code>npm run dev:all</code> and try again. The UI never invents data while the backend is offline.</small>
        <button className="primary-button" onClick={() => void boot()}>Retry connection</button>
      </div>
    );
  }

  if (!workspace || showOnboarding) {
    return (
      <div className="app-shell">
        <OnboardingModal onComplete={handleWorkspaceComplete} onClose={workspaces.length > 0 ? () => setShowOnboarding(false) : undefined} />
        {notice && <div className={`toast ${noticeTone}`}><Icon name={noticeTone === 'error' ? 'Info' : 'CheckCircle2'} size={16} />{notice}</div>}
      </div>
    );
  }

  const modeLabel = mode === 'brand' ? 'Brand workspace' : 'Freelance workspace';
  const heroCopy = mode === 'brand'
    ? { kicker: 'YOUR BRAND, ON THE MOVE', headline: 'Build your brand\nwhile you build your life.', sub: 'Research your market, create content, test your website and grow your customer pipeline — from one workspace.', action: 'Start building your brand' }
    : { kicker: 'YOUR BUSINESS, IN MOTION', headline: 'Find better clients.\nDeliver better work.', sub: 'Research prospects, prepare personalised pitches, manage projects and create a delivery system that scales.', action: 'Find your next client' };

  const counts = data?.summary.counts.tasks ?? {};
  const pipelineEntries = Object.entries(data?.summary.pipeline ?? {});

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-lockup" onClick={() => setShowWorkspaceMenu((open) => !open)} aria-label="Open workspace switcher">
            <span className="brand-mark">O</span><span>OpenBrands</span><ChevronDown size={15} />
          </button>
          {showWorkspaceMenu && (
            <div className="workspace-menu">
              <small>YOUR WORKSPACES</small>
              {workspaces.map((item) => (
                <button key={item.id} className={item.id === workspace.id ? 'workspace-menu-selected' : ''} onClick={() => { setActiveWorkspaceId(item.id); setShowWorkspaceMenu(false); setTab('home'); }}>
                  <span className="workspace-menu-dot" />{item.name}<small>{item.mode === 'brand' ? 'Brand' : 'Freelance'}</small>
                </button>
              ))}
              <button onClick={() => { setShowOnboarding(true); setShowWorkspaceMenu(false); }}><Plus size={15} /> Create another workspace</button>
            </div>
          )}
          <nav className="top-nav-tabs" aria-label="Primary">
            {TABS.map((item) => (
              <button key={item.id} className={`top-tab ${tab === item.id ? 'active' : ''}`} onClick={() => setTab(item.id)}>
                <Icon name={item.icon} size={16} />{item.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="topbar-right">
          <button className="icon-button" title="Theme library" onClick={() => setShowThemes(true)}><SlidersHorizontal size={18} /></button>
          <button className="icon-button" title="Search" onClick={() => { setChatOpen(true); notify('Ask OpenBrands in the assistant panel'); }}><Search size={19} /></button>
          <span className="top-divider" />
          <button className="icon-button" title="Notifications" onClick={() => setShowNotifications((open) => !open)}><Icon name="Bell" size={18} /></button>
          <button className={`connection-indicator ${dataError ? 'offline' : ''}`} title={dataError ? dataError : 'Local API connected'}><span /></button>
          <button className="help-link" onClick={() => setTab('settings')}><CircleHelp size={16} /> Settings</button>
          <button className="profile-button" onClick={() => setTab('settings')} title="Settings"><UserCircle2 size={27} /></button>
        </div>
      </header>

      {dataError && (
        <div className="offline-banner">
          <Icon name="Info" size={15} /> {dataError} <button className="text-button" onClick={() => void reload()}>Retry</button>
        </div>
      )}

      {tab === 'home' && (
        <main className="dashboard-main">
          <section className="hero-window">
            <div className="hero-window-top">
              <span className="agent-live"><span className="online-dot" /> OpenBrands assistant</span>
              <span>{timeLabel()} · {workspace.name}</span>
            </div>
            <div className="hero-atmosphere" />
            <div className="hero-center-card">
              <div className="assistant-orb"><span className="orb-core"><Icon name="Sparkles" size={33} /></span><i /><b /></div>
              <span className="eyebrow">{heroCopy.kicker}</span>
              <h1>{heroCopy.headline.split('\n').map((line) => <span key={line}>{line}</span>)}</h1>
              <p>{heroCopy.sub}</p>
              <button className="hero-cta" onClick={() => setActiveModule(mode === 'brand' ? 'social' : 'outreach')}>{heroCopy.action} <Icon name="ArrowRight" size={16} /></button>
              <small className="hero-caption">Your AI team prepares the work. You stay in control of what goes live.</small>
            </div>

            <Dock activeModule={activeModule} pendingApprovals={pendingApprovals} onPick={setActiveModule} />

            {showNotifications && (
              <div className="notification-popover">
                <div className="popover-head"><strong>Recent activity</strong><button className="text-button" onClick={() => setShowNotifications(false)}>Close</button></div>
                {(data?.activity.events ?? []).slice(0, 5).map((event) => (
                  <div className="notification-item" key={event.id}>
                    <span className="activity-bullet" />
                    <div><strong>{event.type}</strong><small>{new Date(event.occurredAt).toLocaleTimeString()} · {JSON.stringify(event.payload).slice(0, 90)}</small></div>
                  </div>
                ))}
                {(data?.activity.events.length ?? 0) === 0 && <div className="notification-item"><span className="activity-bullet" /><div><strong>No activity yet</strong><small>Submit a request to create a plan.</small></div></div>}
              </div>
            )}
          </section>

          <section className="overview-grid">
            <article className="overview-card build-overview">
              <div className="card-heading">
                <div><h2>{mode === 'brand' ? 'Brand studio' : 'Freelance studio'}</h2><p>{workspace.name} · {modeLabel}</p></div>
                <button className="icon-button" onClick={() => setTab('projects')}><ArrowUpRight size={18} /></button>
              </div>
              <div className="studio-empty">
                <div className="studio-illustration"><div className="studio-window"><div /><div /><div /><span><Icon name={mode === 'brand' ? 'Store' : 'BriefcaseBusiness'} size={23} /></span></div></div>
                <h3>{data?.summary.counts.projects ? `${data.summary.counts.projects} project${data.summary.counts.projects === 1 ? '' : 's'} in this workspace` : 'Your first project starts here'}</h3>
                <p>{data?.artifacts.length ? `${data.artifacts.length} artifacts generated. ${counts.completed ?? 0} tasks completed.` : mode === 'brand' ? 'Build a content engine, review creative and grow an audience.' : 'Research prospects, prepare a pitch and turn a good call into a clear brief.'}</p>
                <button className="secondary-button" onClick={() => setTab('projects')}>Open Build <Icon name="ArrowRight" size={14} /></button>
              </div>
            </article>

            <article className="overview-card revenue-overview">
              <div className="card-heading"><div><h2>Execution <small>Live</small></h2><p>Durable task queue</p></div><span className="count-pill">{counts.running ?? 0} running</span></div>
              <div className="metric-value">{counts.completed ?? 0}</div>
              <p className="metric-caption">tasks completed · {counts.waiting_approval ?? 0} waiting on you · {counts.failed ?? 0} failed</p>
              <div className="queue-bars">
                {['queued', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled'].map((status) => {
                  const value = Number(counts[status] ?? 0);
                  const max = Math.max(1, ...Object.values(counts).map((count) => Number(count)));
                  return (
                    <div className="queue-bar" key={status}>
                      <span>{status.replace('_', ' ')}</span>
                      <div><i style={{ width: `${(value / max) * 100}%` }} className={`bar-${status}`} /></div>
                      <b>{value}</b>
                    </div>
                  );
                })}
              </div>
            </article>

            <article className="overview-card visitors-overview">
              <div className="card-heading">
                <div><h2>{mode === 'brand' ? 'Content' : 'Pipeline'} <small>Workspace</small></h2><p>{mode === 'brand' ? 'Draft items and publishing queue' : 'Leads by stage'}</p></div>
                <button className="icon-button" onClick={() => setTab(mode === 'brand' ? 'content' : 'growth')}><ArrowUpRight size={18} /></button>
              </div>
              {mode === 'brand' ? (
                <div className="visitor-stats">
                  <div><span>Draft content</span><strong>{data?.summary.counts.draftContent ?? 0}</strong></div>
                  <div><span>In publish queue</span><strong>{data?.content.queue.length ?? 0}</strong></div>
                  <div><span>Video reviews</span><strong>{data?.artifacts.filter((artifact) => artifact.artifactType === 'video_review').length ?? 0}</strong></div>
                </div>
              ) : (
                <div className="visitor-stats">
                  {pipelineEntries.length === 0 && <div><span>No leads recorded</span><strong>—</strong></div>}
                  {pipelineEntries.slice(0, 4).map(([stage, count]) => <div key={stage}><span>{stage.replace(/_/g, ' ')}</span><strong>{count}</strong></div>)}
                </div>
              )}
              <div className="info-strip compact"><Icon name="LockKeyhole" /><span>No revenue or engagement numbers are inferred without connected providers.</span></div>
            </article>
          </section>

          <section className="below-grid">
            <article className="activity-card">
              <div className="card-heading"><div><h2>Agent activity</h2><p>Persisted lifecycle events</p></div><button className="text-button" onClick={() => setTab('activity')}>View all <Icon name="ArrowUpRight" size={14} /></button></div>
              {(data?.activity.events ?? []).slice(0, 4).map((event) => (
                <div className="activity-row" key={event.id}>
                  <span className="activity-icon"><Icon name={event.type.startsWith('approval') ? 'ShieldCheck' : event.type.includes('agent') ? 'Bot' : 'Activity'} size={15} /></span>
                  <div><strong>{event.type}</strong><small>{JSON.stringify(event.payload).slice(0, 110)}</small></div>
                  <time>{new Date(event.occurredAt).toLocaleTimeString()}</time>
                </div>
              ))}
              {(data?.activity.events.length ?? 0) === 0 && <div className="empty-state"><strong>No activity yet</strong><span>Submit a request from the assistant.</span></div>}
            </article>
            <article className="tasks-card">
              <div className="card-heading"><div><h2>Next actions</h2><p>Latest tasks in the queue</p></div><span className="count-pill">{data?.tasks.length ?? 0} tasks</span></div>
              {(data?.tasks ?? []).slice(0, 4).map((task) => (
                <div className="task-row" key={task.id}>
                  <span className={`task-check ${task.status === 'completed' ? 'done' : ''}`}>{task.status === 'completed' ? <Icon name="Check" size={12} /> : null}</span>
                  <div><strong>{task.title}</strong><small>{task.assignedAgent} · {task.status.replace('_', ' ')}</small></div>
                  <span className="task-time">{new Date(task.createdAt).toLocaleTimeString()}</span>
                </div>
              ))}
              {(data?.tasks.length ?? 0) === 0 && <div className="empty-state"><strong>No tasks yet</strong><span>Ask for something in the assistant panel.</span></div>}
              {pendingApprovals > 0 && <button className="text-button add-task" onClick={() => setActiveModule('approvals')}><Icon name="ShieldCheck" size={14} /> Review {pendingApprovals} pending approval{pendingApprovals === 1 ? '' : 's'}</button>}
            </article>
          </section>
        </main>
      )}

      {tab === 'projects' && data && <ProjectsView data={data} workspaceId={workspace.id} reload={reload} notify={notify} />}
      {tab === 'agents' && data && <AgentsView data={data} />}
      {tab === 'growth' && data && <GrowthView data={data} workspaceId={workspace.id} reload={reload} notify={notify} />}
      {tab === 'content' && data && <ContentStudio data={data} workspaceId={workspace.id} reload={reload} notify={notify} />}
      {tab === 'integrations' && data && <IntegrationsView data={data} workspaceId={workspace.id} reload={reload} notify={notify} />}
      {tab === 'activity' && data && <ActivityView data={data} />}
      {tab === 'settings' && data && (
        <SettingsView data={data} workspaceId={workspace.id} reload={reload} notify={notify} onOpenThemes={() => setShowThemes(true)} onLogout={signOut} />
      )}

      {chatOpen && <aside className="assistant-panel open">
        <div className="assistant-panel-head">
          <button className="icon-button" title="Automation" onClick={toggleAutomation}><Icon name={workspace.settings.automation_paused ? 'Zap' : 'Activity'} size={18} /></button>
          <strong>{lastWorkflow ? 'Plan' : 'New chat'}</strong>
          <button className="icon-button" title="Clear" onClick={() => { setLastWorkflow(null); setPrompt(''); }}><Plus size={17} /></button>
          <button className="icon-button close-chat" onClick={() => setChatOpen(false)} title="Collapse assistant"><Icon name="ChevronDown" size={17} /></button>
        </div>
        <div className="assistant-chat-body">
          {lastWorkflow ? (
            <div className="plan-preview">
              <div className="agent-card-head">
                <strong>{lastWorkflow.plan.objective}</strong>
                <StatusPill status={lastWorkflow.status} />
              </div>
              <small className="muted">{lastWorkflow.note}</small>
              <ol className="plan-steps">
                {lastWorkflow.tasks.map((task) => (
                  <li key={task.id}>
                    <span className={`step-dot step-${task.status}`} />
                    <div><strong>{task.title}</strong><small>{task.assignedAgent} · {task.status.replace('_', ' ')}</small></div>
                  </li>
                ))}
              </ol>
              <button className="text-button" onClick={() => setTab('projects')}>Open live progress <Icon name="ArrowRight" size={14} /></button>
            </div>
          ) : (
            <>
              <div className="assistant-greeting">
                <span className="mini-orb"><Icon name="Sparkles" size={18} /></span>
                <div><strong>OpenBrands AI</strong><p>{mode === 'brand' ? 'Tell me what you want to build. I plan the work, use permitted sources and pause before anything external.' : 'Tell me what you sell. I can research prospects, prepare pitches and organise delivery.'}</p></div>
              </div>
              <div className="suggestion-chips">
                <button onClick={() => setPrompt(mode === 'brand' ? 'Build a website and launch plan for my brand' : 'Find and qualify ideal clients for my service')}>{mode === 'brand' ? 'Launch my brand' : 'Find clients'}</button>
                <button onClick={() => setPrompt('Research three competitor websites and create a design direction')}>Research websites</button>
              </div>
            </>
          )}
          <form className="chat-composer" onSubmit={submitPrompt}>
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask OpenBrands to do something…" rows={3} />
            <div className="composer-footer">
              <span><Icon name="LockKeyhole" size={12} /> {workspace.settings.automation_paused ? 'Automation paused' : 'Approval mode on'}</span>
              <button type="submit" disabled={!prompt.trim() || sending} aria-label="Send message">{sending ? <Icon name="RefreshCw" size={16} /> : <Icon name="ArrowRight" size={17} />}</button>
            </div>
          </form>
          <div className="assistant-footnote">Research and drafting run locally. Sends, publishes, deploys and spend wait for your approval.</div>
        </div>
      </aside>}
      {!chatOpen && <button className="open-assistant" onClick={() => setChatOpen(true)}><Icon name="Sparkles" size={18} /> OpenBrands AI {pendingApprovals > 0 ? `· ${pendingApprovals}` : ''}</button>}

      {showThemes && <ThemeLibrary selected={themeId} onSelect={chooseTheme} onClose={() => setShowThemes(false)} />}
      {activeModuleItem && data && (
        <ModuleModal
          module={activeModuleItem}
          mode={mode}
          workspaceId={workspace.id}
          data={data}
          onClose={() => setActiveModule(null)}
          reload={reload}
          notify={notify}
          onOpenThemes={() => { setActiveModule(null); setShowThemes(true); }}
          onNavigate={(next) => setTab(next as Tab)}
        />
      )}
      {notice && <div className={`toast ${noticeTone}`}><Icon name={noticeTone === 'error' ? 'Info' : 'CheckCircle2'} size={16} />{notice}</div>}
    </div>
  );
}

export default App;
