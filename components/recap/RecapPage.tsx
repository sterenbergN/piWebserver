'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { lazyView } from '@/components/LazyView';
import Tabs, { TabPanel } from '@/components/ui/Tabs';
import { lowerKey } from '@/lib/keys';
import type { Recap } from '@/lib/recap/load';
import { RECAP_LOOKS, type RecapCard, type RecapKind } from '@/lib/recap/recap';
import './recap.css';

const Pictures = lazyView(() => import('./RecapPictures'), (m) => m.default);
const TABS = [{ id: 'week', label: '🗓️ Your week' }, { id: 'year', label: '🎆 Your year' }] as const;
type State = 'loading' | 'signed-out' | 'error' | Recap;

function Card({ card, at, of }: { card: RecapCard; at: number; of: number }) {
  const look = RECAP_LOOKS[card.id];
  // A cover's big words are its name; a number's name is what it counts.
  return (
    <li className={`rk-card is-${card.id}`} aria-label={`Card ${at + 1} of ${of}`} style={{ '--rk-from': look.from, '--rk-to': look.to, '--rk-accent': look.accent } as CSSProperties}>
      <span className="rk-icon" aria-hidden>{card.icon}</span>
      <h2>{card.title}</h2>
      <p className={`rk-big${/^[\d,]+$/.test(card.big) ? '' : ' is-words'}`}>{card.big}</p>
      {card.caption && <p className="rk-caption">{card.caption}</p>}
      {card.lines.length > 0 && <dl>{card.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.value === '✓' ? <span aria-label="finished">✓</span> : l.value}</dd></div>)}</dl>}
      {card.note && <p className="rk-note">{card.note}</p>}
    </li>
  );
}

/** One card at a time: swipe, the buttons, or the arrow keys. */
function Deck({ recap }: { recap: Recap }) {
  const { cards, span } = recap;
  const track = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState('');
  const [pictures, setPictures] = useState<RecapCard[] | null>(null);

  const go = (to: number) => {
    const el = track.current;
    const next = Math.max(0, Math.min(cards.length - 1, to));
    if (!el || next === at) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: next * el.clientWidth, behavior: still ? 'auto' : 'smooth' });
    setAt(next);
    const { title, big, caption } = cards[next];
    setSaid(`Card ${next + 1} of ${cards.length}. ${title}: ${big} ${caption}`);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const to = { arrowright: at + 1, arrowleft: at - 1, home: 0, end: cards.length - 1 }[lowerKey(e)];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };

  return (
    <section className="rk-deck" aria-roledescription="carousel" aria-label={`${span.title}, ${span.range}`}>
      <ol
        ref={track}
        className="rk-track"
        tabIndex={0}
        aria-label="Cards. Use the left and right arrow keys."
        onKeyDown={onKeyDown}
        // Follows a swipe; when a button is moving it, only where it comes to rest counts.
        onScroll={(e) => { const el = e.currentTarget; const now = el.scrollLeft / Math.max(1, el.clientWidth); if (Math.abs(now - Math.round(now)) < 0.02) setAt(Math.round(now)); }}
      >
        {cards.map((card, i) => <Card key={card.id} card={card} at={i} of={cards.length} />)}
      </ol>
      {cards.length > 1 && (
        <div className="rk-steps">
          <button type="button" className="btn btn-secondary" aria-label="Previous card" disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
          <span aria-hidden>{at + 1} of {cards.length}</span>
          <button type="button" className="btn btn-secondary" aria-label="Next card" disabled={at === cards.length - 1} onClick={() => go(at + 1)}>›</button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{said}</p>
      {cards[0].id !== 'quiet' && (
        <div className="rk-save">
          <button type="button" className="btn btn-primary" onClick={() => setPictures([cards[at]])}>Save this card as a picture</button>
          <button type="button" className="btn btn-secondary" onClick={() => setPictures(cards)}>Save them all</button>
        </div>
      )}
      {recap.failed.length > 0 && <p className="rk-quiet" role="status">Couldn’t read {new Intl.ListFormat('en').format(recap.failed)} just now, so that’s not counted here.</p>}
      {pictures && <Pictures cards={pictures} title={span.title} onClose={() => setPictures(null)} />}
    </section>
  );
}

export default function RecapPage({ first }: { first: RecapKind }) {
  const [kind, setKind] = useState<RecapKind>(first);
  const [states, setStates] = useState<Record<RecapKind, State>>({ week: 'loading', year: 'loading' });

  const load = useCallback(async (of: RecapKind) => {
    const put = (state: State) => setStates((s) => ({ ...s, [of]: state }));
    try {
      const res = await fetch(`/api/recap?of=${of}&zone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`, { cache: 'no-store' });
      if (res.status === 401) { put('signed-out'); return; }
      const body = await res.json();
      if (!body.success) throw new Error(body.message);
      put(body.recap);
    } catch { put('error'); }
  }, []);
  useEffect(() => {
    const start = setTimeout(() => { void load(kind); }, 0);
    return () => clearTimeout(start);
  }, [load, kind]);

  const state = states[kind];
  return (
    <div className="rk-page">
      <h1>Recap</h1>
      <Tabs id="recap" label="Which recap" tabs={TABS} value={kind} onChange={setKind} />
      <TabPanel id="recap" tab={kind}>
        {state === 'loading' && <div className="rk-card rk-wait" role="status">Looking back…</div>}
        {state === 'signed-out' && (
          <div className="rk-message">
            <p>Sign in to see what you did this week and this year.</p>
            <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
          </div>
        )}
        {state === 'error' && (
          <div className="rk-message" role="alert">
            <p>That didn’t load. Check your connection and try again.</p>
            <button type="button" className="btn btn-secondary" onClick={() => { setStates((s) => ({ ...s, [kind]: 'loading' })); void load(kind); }}>Try again</button>
          </div>
        )}
        {typeof state === 'object' && <Deck key={state.span.kind} recap={state} />}
      </TabPanel>
    </div>
  );
}
