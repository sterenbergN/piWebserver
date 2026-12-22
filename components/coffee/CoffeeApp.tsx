'use client';

import { useCallback, useEffect, useState } from 'react';
import { spotIn } from '@/lib/search-mine-kinds';
import { formFrom, type BrewForm } from '@/lib/coffee/form';
import { brewDefaults, type Brew, type BrewDraft } from '@/lib/coffee/model';
import BrewGuide from './BrewGuide';
import BrewLog from './BrewLog';
import BrewSheet from './BrewSheet';
import CoachView from './CoachView';
import GearView from './GearView';
import StatsView from './StatsView';
import { newCoffeeId, useCoffee } from './useCoffee';
import './coffee.css';

type Tab = 'log' | 'stats' | 'coach' | 'gear';
const TABS: { id: Tab; label: string; short?: string; icon: string }[] = [
  { id: 'log', label: 'Log', icon: '☕' },
  { id: 'stats', label: 'Stats', icon: '📊' },
  { id: 'coach', label: 'Coach', icon: '🎯' },
  { id: 'gear', label: 'Gear & beans', short: 'Gear', icon: '⚙️' },
];
const isTab = (v: string): v is Tab => TABS.some((t) => t.id === v);

/** The coffee brew log: log brews fast, see what works, get suggestions. */
export default function CoffeeApp({ embedded = false }: { embedded?: boolean }) {
  const api = useCoffee();
  const [tab, setTab] = useState<Tab>('log');
  const [sheet, setSheet] = useState<{ form: BrewForm; isNew: boolean } | null>(null);
  const [guide, setGuide] = useState<BrewForm | null>(null);
  /** Bumped on every hash change, so a #new or #brew link opens its sheet on this page too. */
  const [hashTick, setHashTick] = useState(0);
  // The time is read after the first render (the server can't know it), and again when the log changes.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, [api.data]);

  useEffect(() => {
    const fromHash = () => { const h = window.location.hash.slice(1).split('&')[0]; if (isTab(h)) setTab(h); setHashTick((n) => n + 1); };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  const go = (t: Tab) => {
    setTab(t);
    // null, not history.state: Next ignores a change that keeps its own marker.
    window.history.replaceState(null, '', t === 'log' ? window.location.pathname + window.location.search : `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const unit = api.data.settings.tempUnit;
  const openNew = useCallback((draft?: BrewDraft) => {
    setSheet({ form: formFrom(draft ?? brewDefaults(api.data), { id: newCoffeeId(), at: new Date(), unit }), isNew: true });
  }, [api.data, unit]);
  const openGuide = useCallback(() => {
    setGuide(formFrom(brewDefaults(api.data), { id: newCoffeeId(), at: new Date(), unit }));
  }, [api.data, unit]);
  const openEdit = useCallback((brew: Brew) => setSheet({ form: formFrom(brew, { id: brew.id, at: new Date(), unit }), isNew: false }), [unit]);

  // A link ending in #new (Today's "Log a brew") opens the new-brew sheet once the log has loaded.
  useEffect(() => {
    const hash = window.location.hash;
    if (api.status !== 'ready' || (hash !== '#new' && hash !== '#brew')) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (hash === '#brew') openGuide(); else openNew();
  }, [api.status, openNew, openGuide, hashTick]);

  // A search result for one brew (#log&at-…) opens it: an old one may be far down the log.
  useEffect(() => {
    const id = window.location.hash.startsWith('#log&') && spotIn(window.location.hash);
    if (api.status !== 'ready' || !id) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const brew = api.data.brews.find((b) => b.id === id);
    if (brew) openEdit(brew);
  }, [api.status, api.data.brews, openEdit, hashTick]);

  return (
    <div className="cf-page">
      {embedded ? (
        api.status === 'ready' && (
          <div className="cf-embedded-bar">
            <button type="button" className="btn btn-secondary" onClick={openGuide}>▶ Brew step by step</button>
            <button type="button" className="btn btn-primary" onClick={() => openNew()}>＋ New brew</button>
          </div>
        )
      ) : (
      <header className="cf-hero">
        <div className="cf-hero-text">
          <h1><span className="cf-hero-cup" aria-hidden>☕</span> Coffee</h1>
          <p>Every brew, what you used, how it tasted, and what to change next.</p>
        </div>
        {api.status === 'ready' && (
          <span className="cf-embedded-bar">
            <button type="button" className="btn btn-secondary" onClick={openGuide}>▶ Brew step by step</button>
            <button type="button" className="btn btn-primary cf-hero-new" onClick={() => openNew()}>＋ New brew</button>
          </span>
        )}
      </header>
      )}

      {api.status === 'signed-out' ? (
        <section className="cf-card cf-signed-out">
          <p>Your brew log is kept on your account. Sign in to start logging.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
        </section>
      ) : api.status === 'loading' || !now ? (
        <section className="cf-card cf-loading" aria-busy="true"><span className="cf-steam" aria-hidden /> Loading your brews…</section>
      ) : api.status === 'error' ? (
        <section className="cf-card">
          <p className="cf-error" role="alert">{api.error}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void api.reload()}>Try again</button>
        </section>
      ) : (
        <>
          <nav className="cf-tabs" aria-label="Coffee sections">
            {TABS.map((t) => (
              <button key={t.id} type="button" className={tab === t.id ? 'is-on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
                <span aria-hidden>{t.icon}</span> {t.short ? <><span className="cf-tab-long">{t.label}</span><span className="cf-tab-short">{t.short}</span></> : t.label}
              </button>
            ))}
          </nav>
          {api.error && (
            <p className="cf-banner" role="alert">{api.error} <button type="button" className="cf-link" onClick={api.clearError}>Dismiss</button></p>
          )}
          {tab === 'log' && <BrewLog api={api} now={now} onNew={openNew} onEdit={openEdit} />}
          {tab === 'stats' && <StatsView api={api} now={now} onBrew={openNew} />}
          {tab === 'coach' && <CoachView api={api} now={now} onBrew={openNew} />}
          {tab === 'gear' && <GearView api={api} now={now} />}
        </>
      )}

      {guide && <BrewGuide key={guide.id} api={api} initial={guide} onClose={() => setGuide(null)} />}
      {sheet && <BrewSheet key={sheet.form.id} api={api} initial={sheet.form} isNew={sheet.isNew} onClose={() => setSheet(null)} />}
    </div>
  );
}
