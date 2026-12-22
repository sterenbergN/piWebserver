'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameId } from '@/lib/games/registry';
import type { Board, BoardEntry, Saved } from '@/lib/games/scores';

export type LeaderboardEntry = BoardEntry;

const NAME_KEY = 'arcadeName';

type Loaded = Board & { signedIn: boolean };
/** What became of the game that just ended. */
type Outcome = { state: 'saving' | 'failed' } | { state: 'saved'; improved: boolean; record: boolean };

/**
 * One game's top 10, and saving to it. Signed in, a score that beats your own best saves itself
 * under your account when the game ends; signed out, a score that makes the board asks for a name.
 */
export function useScores(game: GameId, { over, score }: { over: boolean; score: number }) {
  const [board, setBoard] = useState<Loaded | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState('');
  const loading = useRef<Promise<Loaded> | null>(null);
  /** Goes up when a finished game is left behind, so a slow save can't speak for the next one. */
  const round = useRef(0);

  const load = useCallback(() => {
    loading.current ??= fetch(`/api/leaderboard?game=${game}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (!d.success) throw new Error(d.message); return d as Loaded; })
      .catch((e) => { loading.current = null; throw e; });
    return loading.current;
  }, [game]);

  useEffect(() => {
    let gone = false;
    load().then((d) => { if (!gone) setBoard(d); }).catch(() => {});
    return () => { gone = true; loading.current = null; };
  }, [load]);

  const send = useCallback(async (body: { account: true } | { name: string }, points: number) => {
    const mine = round.current;
    const current = () => mine === round.current;
    setOutcome({ state: 'saving' });
    setError('');
    try {
      const res = await fetch('/api/leaderboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game, score: points, ...body }) });
      const data = await res.json() as { success: boolean; message?: string } & Saved & { signedIn: boolean };
      if (data.success) {
        setBoard({ leaderboard: data.leaderboard, best: data.best, signedIn: data.signedIn });
        if (current()) setOutcome({ state: 'saved', improved: data.improved, record: data.record });
        return;
      }
      if (!current()) return;
      // Signed out since the page loaded: the score can still go up under a name.
      if (res.status === 401) { setBoard((b) => b && { ...b, signedIn: false, best: 0 }); setOutcome(null); return; }
      setError(data.message || 'Could not save score.');
      setOutcome({ state: 'failed' });
    } catch {
      if (!current()) return;
      setError('Network error. Your score isn’t saved.');
      setOutcome({ state: 'failed' });
    }
  }, [game]);

  const latest = useRef(board);
  useEffect(() => { latest.current = board; });

  /** A game has ended: signed in, that's all it takes to save it. */
  const finish = useCallback(async (points: number) => {
    const mine = round.current;
    try {
      const loaded = await load();
      if (mine !== round.current) return;
      setBoard((b) => b ?? loaded);
      setOutcome(null);
      const { signedIn, best } = latest.current ?? loaded;
      if (signedIn && points > best) await send({ account: true }, points);
    } catch {
      if (mine !== round.current) return;
      setError('Couldn’t reach the leaderboard. Your score isn’t saved.');
      setOutcome({ state: 'failed' });
    }
  }, [load, send]);
  useEffect(() => {
    if (!over) return;
    void finish(score);
    return () => { round.current++; setOutcome(null); setError(''); };
  }, [over, score, finish]);

  const signedIn = board?.signedIn ?? false;
  const last = board?.leaderboard[9];
  const saved = outcome?.state === 'saved';
  // Signed out, with a score that makes the board: ask for a name.
  const asksName = over && !!board && !signedIn && !saved && score > 0 && (!last || score > last.score);
  return {
    leaderboard: board?.leaderboard ?? [],
    signedIn,
    /** Your own best when signed in, else this device's. */
    shownBest: (device: number) => Math.max(signedIn ? board!.best : device, over ? score : 0),
    asksName,
    /** There's something to answer first, so Enter shouldn't start a new game over it. */
    waiting: asksName || outcome?.state === 'failed',
    outcome,
    error,
    submitName: (name: string) => {
      try { localStorage.setItem(NAME_KEY, name); } catch { /* storage blocked */ }
      return send({ name }, score);
    },
    retry: () => finish(score),
  };
}
export type Scores = ReturnType<typeof useScores>;

/** The end of a game: the name form or what became of the score, and the button that plays again. */
export function GameOverScore({ scores, score, again, onRestart }: { scores: Scores; score: number; again: string; onRestart: () => void }) {
  const { outcome, asksName, signedIn, error } = scores;
  if (asksName) return <ScoreForm score={score} submitting={outcome?.state === 'saving'} error={error} onSubmit={scores.submitName} onSkip={onRestart} />;
  const line = outcome?.state === 'saving' ? 'Saving…'
    : outcome?.state === 'failed' ? error
      : outcome?.state === 'saved' ? (outcome.record ? '🏆 New household record!' : signedIn && outcome.improved ? 'New best! Saved to your account.' : 'Saved') : '';
  return (
    <>
      <p role="status" style={{ margin: 0, minHeight: '1.5em', textAlign: 'center', color: '#fff', fontWeight: outcome?.state === 'saved' ? 700 : 400 }}>{line}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.5rem' }}>
        {outcome?.state === 'failed' && <button type="button" className="btn btn-secondary" onClick={scores.retry}>Save again</button>}
        <button type="button" className="btn btn-primary" onClick={onRestart} autoFocus>{again}</button>
      </div>
    </>
  );
}

/** The name a guest puts on a high score. It starts as the last one used on this device. */
function ScoreForm({ score, submitting, error, onSubmit, onSkip }: {
  score: number;
  submitting: boolean;
  error: string;
  onSubmit: (name: string) => void;
  onSkip: () => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => { try { setName(localStorage.getItem(NAME_KEY) ?? ''); } catch { /* storage blocked */ } }, []);
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!submitting && name.trim()) onSubmit(name.trim()); }}
      style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '85%', maxWidth: 280, background: 'rgba(0,0,0,0.5)', padding: '1.1rem', borderRadius: 12 }}
    >
      <p style={{ color: 'var(--accent-light)', textAlign: 'center', fontWeight: 700, margin: 0 }}>You made the top 10! {score.toLocaleString()}</p>
      <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', color: '#ddd', fontSize: '0.8rem' }}>
        Name on the leaderboard, as a guest
        <input name="playername" placeholder="Your name" required maxLength={20} autoFocus disabled={submitting}
          value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()}
          style={{ padding: '0.7rem', borderRadius: 8, border: '1px solid var(--accent)', background: 'transparent', color: '#fff', textAlign: 'center', fontSize: '1.05rem' }} />
      </label>
      <button type="submit" className="btn btn-primary" disabled={submitting || !name.trim()}>{submitting ? 'Saving…' : 'Submit score'}</button>
      {error && <p role="alert" style={{ color: '#fc8181', fontSize: '0.8rem', margin: 0, textAlign: 'center' }}>{error}</p>}
      <button type="button" className="btn btn-secondary" onClick={onSkip}>Skip</button>
    </form>
  );
}

export function LeaderboardPanel({ title, entries, empty }: { title: string; entries: LeaderboardEntry[]; empty: React.ReactNode }) {
  return (
    <div className="glass-panel" style={{ width: '100%', maxWidth: '400px', alignSelf: 'flex-start', display: 'flex', flexDirection: 'column' }}>
      <h2 style={{ textAlign: 'center', marginBottom: '1.5rem', color: 'var(--accent-light)' }}>{title}</h2>
      {entries.length === 0 ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.5, minHeight: '200px' }}>
          <p style={{ textAlign: 'center' }}>{empty}</p>
        </div>
      ) : (
        <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
          {entries.map((entry, idx) => (
            <li key={`${entry.name}-${entry.date}-${idx}`} className="animate-fade-in" style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              background: idx === 0 ? 'rgba(255, 215, 0, 0.1)' : idx === 1 ? 'rgba(192, 192, 192, 0.1)' : idx === 2 ? 'rgba(205, 127, 50, 0.1)' : 'var(--surface-glass)',
              padding: '1rem 1.25rem', borderRadius: '12px',
              borderLeft: idx === 0 ? '4px solid #ffd700' : idx === 1 ? '4px solid #c0c0c0' : idx === 2 ? '4px solid #cd7f32' : '4px solid transparent',
              animationDelay: `${idx * 0.1}s`,
            }}>
              <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'center', minWidth: 0 }}>
                <span style={{ fontWeight: 'bold', width: '20px', textAlign: 'right', color: 'var(--accent-light)', opacity: 0.7 }}>{(idx + 1).toString().padStart(2, '0')}</span>
                <span style={{ fontWeight: '600', fontSize: '1.1rem', color: 'var(--foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.name}</span>
                {(entry.you || entry.guest) && <span style={{ fontSize: '0.75rem', color: entry.you ? 'var(--accent-light)' : 'var(--muted)', flexShrink: 0 }}>{entry.you ? 'you' : 'guest'}</span>}
              </div>
              <span style={{ fontFamily: 'monospace', fontSize: '1.3rem', fontWeight: 'bold', color: 'var(--accent-light)' }}>{entry.score}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
