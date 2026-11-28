import { useState } from 'react';
import type { BusinessMode, EntryPath, WorkspaceProfile } from '../types';
import { Icon } from './Icon';

type Props = {
  onComplete: (profile: WorkspaceProfile) => Promise<void> | void;
  onClose?: () => void;
};

const paths: { id: EntryPath; title: string; description: string; icon: string; mode: BusinessMode }[] = [
  { id: 'own-freelance', title: 'I own a freelance business', description: 'Find clients, manage projects and deliver better work.', icon: 'BriefcaseBusiness', mode: 'freelance' },
  { id: 'own-brand', title: 'I own a brand', description: 'Grow your audience, create content and sell more.', icon: 'Store', mode: 'brand' },
  { id: 'start-freelancing', title: 'I want to start freelancing', description: 'Choose a service, build a portfolio and find your first clients.', icon: 'Target', mode: 'freelance' },
  { id: 'start-brand', title: 'I want to start a brand', description: 'Validate an idea, build an identity and launch your first offer.', icon: 'Sparkles', mode: 'brand' },
];

export function OnboardingModal({ onComplete, onClose }: Props) {
  const [selected, setSelected] = useState<EntryPath>('start-brand');
  const [name, setName] = useState('My new business');
  const [niche, setNiche] = useState('');
  const [website, setWebsite] = useState('');
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = paths.find((path) => path.id === selected)!;

  async function finish() {
    setBusy(true);
    setError('');
    try {
      await onComplete({
        id: crypto.randomUUID(),
        name: name.trim() || 'My new business',
        path: selected,
        mode: chosen.mode,
        niche: niche.trim(),
        website: website.trim() || undefined,
        themeId: 'midnight',
        createdAt: new Date().toISOString(),
      });
    } catch (submitError) {
      setError((submitError as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop onboarding-backdrop">
      <section className="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className="onboarding-topline">
          <div className="brand-lockup small"><span className="brand-mark">O</span><span>OPENBRANDS</span></div>
          {onClose && <button className="icon-button subtle" onClick={onClose} aria-label="Close setup"><Icon name="X" /></button>}
        </div>
        <div className="onboarding-heading">
          <span className="eyebrow">YOUR BUSINESS, YOUR WAY</span>
          <h2 id="onboarding-title">What are you building?</h2>
          <p>OpenBrands adapts your workspace to how you want to grow.</p>
        </div>
        {step === 1 ? (
          <>
            <div className="path-grid">
              {paths.map((path) => (
                <button key={path.id} className={`path-card ${selected === path.id ? 'selected' : ''}`} onClick={() => setSelected(path.id)}>
                  <span className="path-icon"><Icon name={path.icon} size={21} /></span>
                  <span className="path-copy"><strong>{path.title}</strong><small>{path.description}</small></span>
                  <span className="radio-dot" />
                </button>
              ))}
            </div>
            <button className="primary-button full-width" disabled={busy} onClick={() => setStep(2)}>Continue <Icon name="ArrowRight" size={16} /></button>
          </>
        ) : (
          <>
            <div className="setup-fields">
              <label>Workspace name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Northstar Studio" /></label>
              <label>{chosen.mode === 'brand' ? 'What kind of brand?' : 'What service do you offer?'}<input value={niche} onChange={(event) => setNiche(event.target.value)} placeholder={chosen.mode === 'brand' ? 'e.g. Fitness, fashion, skincare' : 'e.g. Web design, video editing'} /></label>
              <label>Website or social link <span className="optional">(optional)</span><input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" /></label>
            </div>
            <div className="setup-note"><Icon name="ShieldCheck" size={17} /><span>Your workspace starts in approval mode. No messages, ads or posts are sent without your review.</span></div>
            {error && <p className="inline-error">{error}</p>}
            <div className="button-row">
              <button className="secondary-button" onClick={() => setStep(1)}>Back</button>
              <button className="primary-button" onClick={() => void finish()} disabled={busy}>{busy ? 'Creating…' : 'Create workspace'} <Icon name="ArrowRight" size={16} /></button>
            </div>
          </>
        )}
        <div className="onboarding-footer"><span className={step === 1 ? 'step-active' : ''} /> <span className={step === 2 ? 'step-active' : ''} /> <small>Step {step} of 2</small></div>
      </section>
    </div>
  );
}
