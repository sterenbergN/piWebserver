'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { EMOJI_GROUPS, searchEmoji } from '@/lib/party/emoji-words';
import { nextSheetFit, type SheetFit } from '@/lib/tickets/sheet-fit';

// Emoji Telephone's phone keyboard: tabs of emoji, the ones you used last, and a search that finds
// them by everyday words. The words are in lib/party/emoji-words.ts. A phone's own emoji keyboard
// works in the clue box too. The guess box and the "just sent" state both modes use are here as well.

const MAX_EMOJIS = 20;
const RECENT_KEY = 'party:recentEmoji';
const RECENT_MAX = 14;
/** Shown before anything is typed in the search. */
const IDEAS = ['food', 'sad', 'car', 'wedding', 'animal', 'run', 'money', 'no'];

/** A draft goes in this long before the clock runs out. */
const SEND_EARLY_MS = 1200;

const graphemes = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (g) => g.segment);

/** Trim to `max` user-visible characters without splitting multi-codepoint emoji. */
function capGraphemes(text: string, max: number) {
  const parts = graphemes(text);
  return parts.length > max ? parts.slice(0, max).join('') : text;
}

/**
 * Drop letters and numbers in any script while typing, keeping emoji (and keycaps like 1️⃣) whole.
 * The server does the same (sanitizeEmojiClue in lib/party/games/emoji-text.ts).
 */
function stripLetters(text: string) {
  return graphemes(text)
    .map((g) => (/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(g) ? g : g.replace(/[\p{L}\p{N}\p{M}]/gu, '')))
    .join('');
}

/** A grid of emoji buttons. One click handler for the lot, and it only redraws when its emoji change. */
const EmojiGrid = memo(function EmojiGrid({ emojis, onPick, row }: { emojis: string[]; onPick: (emoji: string) => void; row?: boolean }) {
  return (
    <div
      className={`ekb-grid${row ? ' row' : ''}`}
      // Keeps the search box focused, so the phone's keyboard doesn't bounce on every tap.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        const emoji = (e.target as HTMLElement).closest<HTMLElement>('[data-emoji]')?.dataset.emoji;
        if (emoji) onPick(emoji);
      }}
    >
      {emojis.map((em) => <button key={em} type="button" data-emoji={em} aria-label={`Add ${em}`}>{em}</button>)}
    </div>
  );
});

/**
 * While searching, the keyboard fills exactly what the phone shows above its own keyboard: on
 * iPhone that covers the page rather than shrinking it, and results below the box ended up behind it.
 */
function useAboveKeyboard(ref: RefObject<HTMLDivElement | null>, active: boolean) {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!active || !vv || !el) return;
    let last: SheetFit | null = null;
    const fit = () => {
      const next = nextSheetFit(last, vv.height, vv.offsetTop);
      if (!next) return;
      last = next.fit;
      el.style.height = `${next.fit.height}px`;
      el.style.transform = `translateY(${next.fit.offset}px)`;
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      el.style.height = '';
      el.style.transform = '';
    };
  }, [ref, active]);
}

/** Write an emoji clue for `prompt`. */
export function EmojiComposer({ state, heading, prompt, onSend }: { state: any; heading: string; prompt: string; onSend: (emojis: string) => void }) {
  const [clue, setClue] = useState('');
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useAboveKeyboard(root, searching);
  useSendAtTheEnd(state, clue, onSend);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      if (Array.isArray(saved)) setRecent(saved.filter((e): e is string => typeof e === 'string').slice(0, RECENT_MAX));
    } catch { /* no storage: no recent row */ }
  }, []);

  const add = useCallback((emoji: string) => {
    setClue((c) => capGraphemes(c + emoji, MAX_EMOJIS));
    setQuery('');
    setRecent((had) => {
      const next = [emoji, ...had.filter((e) => e !== emoji)].slice(0, RECENT_MAX);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);
  const results = useMemo(() => searchEmoji(query), [query]);
  const stopSearching = () => { setSearching(false); setQuery(''); search.current?.blur(); };
  const send = () => { if (clue.trim()) onSend(clue.trim()); };

  return (
    <div ref={root} className={`ekb${searching ? ' searching' : ''}`}>
      {!searching && <div className="ekb-heading">🔗 {heading}</div>}
      <div className={searching ? 'ekb-prompt-small' : 'player-prompt-box'}>&ldquo;{prompt}&rdquo;</div>
      <div className="ekb-clue">
        <input
          type="text"
          value={clue}
          onChange={(e) => setClue(capGraphemes(stripLetters(e.target.value), MAX_EMOJIS))}
          placeholder="Tap or type emojis…"
          aria-label="Your emoji clue"
        />
        {clue && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setClue((c) => graphemes(c).slice(0, -1).join(''))} aria-label="Delete the last emoji">⌫</button>}
      </div>
      <form className="ekb-search" role="search" onSubmit={(e) => { e.preventDefault(); if (results.length) add(results[0]); }}>
        <span aria-hidden>🔍</span>
        <input
          ref={search}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setSearching(true)}
          placeholder="Find an emoji: food, sad, car…"
          aria-label="Find an emoji by word"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={30}
        />
        {searching && <button type="button" onClick={stopSearching}>Done</button>}
      </form>

      {searching ? (
        <div className="ekb-results">
          {query.trim() ? (
            results.length
              ? <EmojiGrid emojis={results} onPick={add} />
              : <div className="ekb-none" role="status">Nothing for “{query.trim()}”. Try a simpler word.</div>
          ) : (
            <>
              <div className="ekb-ideas" onMouseDown={(e) => e.preventDefault()}>
                {IDEAS.map((word) => <button key={word} type="button" onClick={() => setQuery(word)}>{word}</button>)}
              </div>
              {recent.length > 0 && <><div className="ekb-label">Used lately</div><EmojiGrid emojis={recent} onPick={add} /></>}
            </>
          )}
        </div>
      ) : (
        <>
          {recent.length > 0 && <EmojiGrid emojis={recent} onPick={add} row />}
          <div role="tablist" aria-label="Emoji groups" className="ekb-tabs">
            {EMOJI_GROUPS.map((g, i) => (
              <button key={g.label} type="button" role="tab" aria-selected={tab === i} aria-label={g.label} title={g.label} onClick={() => setTab(i)}>{g.icon}</button>
            ))}
          </div>
          <div className="ekb-scroll"><EmojiGrid key={tab} emojis={EMOJI_GROUPS[tab].emojis} onPick={add} /></div>
          <button type="button" disabled={!clue.trim()} onClick={send} className="party-btn party-btn-primary" style={{ padding: '0.9rem', fontSize: '1.1rem' }}>Send Emojis 🔗</button>
        </>
      )}
    </div>
  );
}

/** Send what's typed just before the clock runs out, so a nearly finished answer isn't lost. */
function useSendAtTheEnd(state: any, draft: string, send: (draft: string) => void) {
  const latest = useRef({ draft, send });
  useEffect(() => { latest.current = { draft, send }; });
  const paused = !!state?.paused;
  useEffect(() => {
    if (paused || typeof state?.timerStart !== 'number' || typeof state?.timerDuration !== 'number') return;
    // Same clock as the countdown on screen. A phone whose clock runs behind never waits longer than the whole timer.
    const left = Math.min(state.timerStart + state.timerDuration * 1000 - Date.now(), state.timerDuration * 1000) - SEND_EARLY_MS;
    if (!(left > 0)) return;
    const timer = setTimeout(() => { if (latest.current.draft.trim()) latest.current.send(latest.current.draft.trim()); }, left);
    return () => clearTimeout(timer);
  }, [state?.timerStart, state?.timerDuration, paused]);
}

/** The box a guess is typed in. */
export function GuessBox({ state, onSend, note, button }: { state: any; onSend: (guess: string) => void; note: string; button: string }) {
  const [guess, setGuess] = useState('');
  useSendAtTheEnd(state, guess, onSend);
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (guess.trim()) onSend(guess.trim());
      }}
    >
      <input
        type="text"
        value={guess}
        onChange={(e) => setGuess(e.target.value)}
        className="party-input"
        placeholder="What’s the phrase?"
        aria-label="Your guess"
        maxLength={80}
        autoFocus
        enterKeyHint="send"
        style={{ textAlign: 'center', fontSize: '1.1rem', padding: '1rem' }}
      />
      <button type="submit" disabled={!guess.trim()} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>{button}</button>
      <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>{note}</div>
    </form>
  );
}

/** What this phone just sent, until the server says so too. Cleared by a new screen, or if it didn't go through. */
export function useSent(screen: string, sendAction: (action: any) => Promise<boolean>) {
  const [sent, setSent] = useState<{ screen: string; text: string } | null>(null);
  const send = async (action: any, text: string) => {
    setSent({ screen, text });
    if (!(await sendAction(action))) setSent(null);
  };
  return [sent?.screen === screen ? sent.text : null, send] as const;
}
