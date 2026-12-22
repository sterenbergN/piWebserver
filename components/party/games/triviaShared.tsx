'use client';

import { useEffect, useState } from 'react';

// What Trivia Death's TV screens (TriviaDeathViews.tsx) and phones (TriviaDeathPhone.tsx) share.

export const LETTERS = ['A', 'B', 'C', 'D'];
export const money = (n: number) => `$${Number(n || 0).toLocaleString('en-US')}`;
export const nameOf = (state: any, pid: string) => state.players?.[pid]?.name || '?';
export const faceOf = (p: any) => p?.avatar || p?.name?.charAt(0) || '?';

/** The clock, ticking while `active` (0 until the first tick, so the first render matches the server's). */
export function useNow(active: boolean, every = 100) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, every);
    return () => clearInterval(id);
  }, [active, every]);
  return now;
}

/** True from the moment `at` passes, to the millisecond: the gate can't wait for the next poll of a clock. */
export function usePassed(at: number | undefined, pausedAt?: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (at === undefined) { setPassed(false); return; }
    if (pausedAt) { setPassed(pausedAt >= at); return; }
    const wait = at - Date.now();
    setPassed(wait <= 0);
    if (wait <= 0) return;
    const t = setTimeout(() => setPassed(true), wait);
    return () => clearTimeout(t);
  }, [at, pausedAt]);
  return passed;
}

/** What the gate shows now: nothing yet, a bat (don't tap), or the drop. */
export function useGate(h: any, pausedAt?: number): 'wait' | 'bat' | 'drop' {
  const revealAt = typeof h?.revealAt === 'number' ? h.revealAt : undefined;
  const batAt = revealAt !== undefined && typeof h?.batBefore === 'number' ? revealAt - h.batBefore : undefined;
  const dropped = usePassed(revealAt, pausedAt);
  const bat = usePassed(batAt, pausedAt);
  const batGone = usePassed(batAt === undefined ? undefined : batAt + 650, pausedAt);
  return dropped ? 'drop' : bat && !batGone ? 'bat' : 'wait';
}

const CANDLES = 3;
/** A ghost's candles: lit ones, then the ones still to light. */
export function Candles({ lit, className = '' }: { lit: number; className?: string }) {
  return (
    <span className={`trv-candles ${className}`} aria-label={`${lit} of ${CANDLES} candles lit`}>
      {Array.from({ length: CANDLES }, (_, i) => <i key={i} className={i < lit ? 'lit' : ''} />)}
    </span>
  );
}
