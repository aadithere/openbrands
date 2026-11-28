import { useMemo, useState } from 'react';
import { themes, themeCategories } from '../data/themes';
import type { ThemePreset } from '../types';
import { Icon } from './Icon';

type Props = { selected: string; onSelect: (theme: ThemePreset) => void; onClose: () => void };

export function ThemeLibrary({ selected, onSelect, onClose }: Props) {
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => themes.filter((theme) => (category === 'All' || theme.category === category) && `${theme.name} ${theme.description}`.toLowerCase().includes(query.toLowerCase())), [category, query]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="theme-modal" role="dialog" aria-modal="true" aria-labelledby="themes-title">
        <header className="modal-header">
          <div><span className="eyebrow">CUSTOMER SITE</span><h2 id="themes-title">Site themes <span className="count-pill">{themes.length} themes</span></h2><p>These themes style the websites and documents generated for your customers. The OpenBrands app itself always uses its own dark skin.</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close themes"><Icon name="X" /></button>
        </header>
        <div className="theme-toolbar"><div className="theme-search"><Icon name="Search" size={16}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search themes" /></div><div className="category-pills">{themeCategories.map((item) => <button key={item} onClick={() => setCategory(item)} className={category === item ? 'active' : ''}>{item}</button>)}</div></div>
        <div className="theme-grid">
          {filtered.map((theme) => <button key={theme.id} className={`theme-card ${selected === theme.id ? 'chosen' : ''}`} onClick={() => onSelect(theme)}>
            <div className="theme-swatch" style={{ background: theme.canvas, borderColor: theme.border }}>
              <div className="swatch-top" style={{ background: theme.panel, borderColor: theme.border }}><i style={{ background: theme.accent }} /><i /><i /></div>
              <div className="swatch-body"><span style={{ background: theme.panel, borderColor: theme.border }} /><span style={{ background: theme.accent }} /><span style={{ background: theme.panel, borderColor: theme.border }} /></div>
              <div className="swatch-footer" style={{ color: theme.text }}><b>Aa</b><small style={{ color: theme.muted }}>OpenBrands</small></div>
            </div>
            <div className="theme-card-copy"><span><strong>{theme.name}</strong><small>{theme.category}</small></span>{selected === theme.id ? <Icon name="CheckCircle2" className="theme-check" /> : <span className="theme-radio" />}</div>
            <p>{theme.description}</p>
          </button>)}
        </div>
        {filtered.length === 0 && <div className="empty-state">No themes match that search.</div>}
        <footer className="modal-footer"><span>{filtered.length} of {themes.length} themes</span><button className="primary-button" onClick={onClose}>Done <Icon name="Check" size={16}/></button></footer>
      </section>
    </div>
  );
}
