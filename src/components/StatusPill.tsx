type Tone = 'good' | 'warn' | 'bad' | 'neutral';

const toneClass: Record<Tone, string> = {
  good: 'pill-good',
  warn: 'pill-warn',
  bad: 'pill-bad',
  neutral: 'pill-neutral',
};

export function statusTone(status: string): Tone {
  if (['completed', 'approved', 'connected_verified', 'succeeded', 'published', 'online', 'done'].includes(status)) return 'good';
  if (['running', 'queued', 'pending', 'waiting_approval', 'connected_unverified', 'draft', 'needs_credentials', 'planned'].includes(status)) return 'warn';
  if (['failed', 'rejected', 'error', 'revoked', 'cancelled', 'expired', 'blocked'].includes(status)) return 'bad';
  return 'neutral';
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  return <span className={`status-pill ${toneClass[statusTone(status)]}`}>{label ?? status.replace(/_/g, ' ')}</span>;
}
