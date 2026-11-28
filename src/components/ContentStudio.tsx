import { useState } from 'react';
import { api, type DashboardData } from '../lib/api';
import { StatusPill } from './StatusPill';

type Props = {
  data: DashboardData;
  workspaceId: string;
  reload: () => Promise<void>;
  notify: (message: string, tone?: 'info' | 'error') => void;
};

export function ContentStudio({ data, workspaceId, reload, notify }: Props) {
  const [media, setMedia] = useState<Record<string, string>>({});
  const [videoPath, setVideoPath] = useState('');
  const [busy, setBusy] = useState(false);

  async function queue(itemId: string) {
    const mediaUrl = media[itemId]?.trim();
    if (!mediaUrl) {
      notify('Instagram publishing needs a public HTTPS image URL', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.queueContent(workspaceId, itemId, { mediaUrl, provider: 'instagram' });
      await reload();
      notify('Queued for approval. Nothing has been published.');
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
      notify('Video review task queued with FFmpeg checks');
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-panel">
      <header className="page-header">
        <div>
          <span className="eyebrow">CONTENT & CREATIVE</span>
          <h1>Content studio</h1>
          <p>Content plans become draft records in the workspace. Publishing is queued separately and requires an approval bound to the exact post.</p>
        </div>
        <div className="header-stats">
          <div><strong>{data.content.items.length}</strong><small>draft items</small></div>
          <div><strong>{data.content.queue.length}</strong><small>in publish queue</small></div>
          <div><strong>{data.artifacts.filter((artifact) => artifact.artifactType === 'video_review').length}</strong><small>video reviews</small></div>
        </div>
      </header>

      <div className="panel-grid">
        <div className="soft-card">
          <span className="mini-label">VIDEO QA</span>
          <p className="muted small">Technical review runs locally with FFprobe/FFmpeg. The file must sit inside the project sandbox.</p>
          <div className="inline-form">
            <input value={videoPath} onChange={(event) => setVideoPath(event.target.value)} placeholder="Relative path inside the project, e.g. clips/launch.mp4" />
            <button className="primary-button" onClick={reviewVideo} disabled={busy || !videoPath.trim()}>Run review</button>
          </div>
        </div>
        <div className="soft-card">
          <span className="mini-label">PUBLISHING</span>
          <p className="muted small">Instagram adapter uses the official Graph API container flow. Without a verified account the queue stays unpublished.</p>
          <div className="inline-badges">
            {data.content.queue.length === 0 && <span className="muted small">Nothing queued.</span>}
            {data.content.queue.map((row) => (
              <span className="count-pill" key={String(row.id)}>{String(row.status)}{row.error ? `: ${String(row.error)}` : ''}</span>
            ))}
          </div>
        </div>
      </div>

      <h2 className="subheading">Draft content</h2>
      {data.content.items.length === 0 ? (
        <div className="empty-state"><strong>No content yet</strong><span>Ask OpenBrands for a 7-day content plan to create drafts.</span></div>
      ) : (
        <div className="content-list">
          {data.content.items.map((item) => (
            <article className="content-card" key={item.id}>
              <div className="agent-card-head">
                <strong>{item.title}</strong>
                <StatusPill status={item.status} />
              </div>
              <small className="muted">{item.channel} · {item.contentType} · {item.scheduledAt ? new Date(item.scheduledAt).toLocaleDateString() : 'unscheduled'}</small>
              <p>{item.caption}</p>
              <div className="inline-form">
                <input value={media[item.id] ?? ''} onChange={(event) => setMedia({ ...media, [item.id]: event.target.value })} placeholder="Public HTTPS image URL" />
                <button className="small-outline" disabled={busy} onClick={() => queue(item.id)}>Queue for approval</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
