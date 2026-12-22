'use client';

// Show primitives for the TV: a reveal that lands in beats (voters' faces → bar → author →
// points) and a hold that keeps the score strip still until the points beat lands, so the
// strip never gives the result away. Games pick their own timeline; the page owns nothing.

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';

/** Someone who asked the system for less motion sees every beat at once. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The beat a reveal has reached: -1 before the first, then i once `timeline[i]` ms have passed
 * since `key` last changed. A new key (the next matchup, round or prompt) starts over. With
 * reduced motion, or a null key, every beat shows at once.
 */
export function useRevealStep(key: string | null, timeline: number[]): number {
  const [reached, setReached] = useState<{ of: string | null; step: number }>({ of: null, step: -1 });
  const signature = timeline.join(',');
  const of = `${key}|${signature}`;
  useEffect(() => {
    if (key === null || prefersReducedMotion()) { setReached({ of, step: timeline.length - 1 }); return; }
    setReached({ of, step: -1 });
    const timers = timeline.map((at, i) => setTimeout(() => setReached((r) => ({ of, step: Math.max(r.step, i) })), Math.max(0, at)));
    return () => timers.forEach(clearTimeout);
    // The timeline's values, not its identity: callers pass array literals.
  }, [key, signature]);
  // Until the effect has run, `reached` is still the last reveal's: showing it would flash the new one's ending.
  return reached.of === of ? reached.step : -1;
}

export type RevealEffect = 'land' | 'slam' | 'fill' | 'fade' | 'pop';

/**
 * Holds its place in the layout (so nothing jumps) and appears with `effect` once `step`
 * reaches `at`. Use one per beat: faces at 0, bar at 1, author at 2, points at 3.
 */
export function Reveal({ step, at, effect = 'land', children, className, style, inline }: {
  step: number; at: number; effect?: RevealEffect; children?: ReactNode; className?: string; style?: CSSProperties; inline?: boolean;
}) {
  const shown = step >= at;
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag
      className={`${shown ? `reveal-${effect}` : 'reveal-wait'}${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden={shown ? undefined : true}
    >
      {children}
    </Tag>
  );
}

// ─── Score hold ────────────────────────────────────────────────────────────────
// One per page: the TV shows one game at a time. A results view calls useHoldScores; the score
// strip reads useScoresHeld and keeps showing the old scores until the hold ends.

// A flag, not a clock read: getSnapshot must return the same value until something changes.
let held = false;
let holdUntil = 0;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function releaseScoreHold() {
  clearTimeout(releaseTimer);
  holdUntil = 0;
  if (held) { held = false; notify(); }
}

/** Keep the score strip on its old numbers for `ms` after `key` changes (null: no hold). */
export function useHoldScores(key: string | null, ms: number) {
  useEffect(() => {
    if (key === null || ms <= 0 || prefersReducedMotion()) return;
    holdUntil = Math.max(holdUntil, Date.now() + ms);
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(releaseScoreHold, holdUntil - Date.now());
    if (!held) { held = true; notify(); }
    // Leaving the screen early doesn't release it: the next screen may be the one it protects.
  }, [key, ms]);
}

export function useScoresHeld(): boolean {
  return useSyncExternalStore(subscribe, () => held, () => false);
}

/** How long the TV takes to land this result's outcome (0: nothing to wait for). */
export function revealHoldMs(hd: { revealMs?: unknown; revealTimeline?: unknown } | null | undefined): number {
  if (typeof hd?.revealMs === 'number') return Math.max(0, hd.revealMs);
  const beats = Array.isArray(hd?.revealTimeline) ? hd.revealTimeline : [];
  const last = beats[beats.length - 1];
  return typeof last === 'number' ? Math.max(0, last) : 0;
}

/** Results the phone would otherwise show at once, and so ahead of the TV. The other games' phones wait by themselves (PhoneRevealGate), or, like Bracket Battles', build up beat by beat with the TV. */
const TELLS_EARLY = new Set([
  'quip-clash:ROUND_RESULTS', 'quip-clash:FINAL_ROUND_RESULTS', 'bluff-clash:ROUND_RESULTS',
  'emoji-telephone:REVEAL', 'emoji-telephone:CHAIN_RESULT', 'emoji-telephone:CHAIN_QUICK',
]);

/**
 * How long a phone holds back a result the TV is still building up to: its score for `ms`, and its
 * whole screen when `gate` is set. A phones-only room has no TV to wait for.
 */
export function phoneRevealHold(
  state: { gameType: string; phase: string; settings?: { phonesOnly?: boolean } },
  pd: { revealMs?: unknown } | null | undefined,
  hd: { revealMs?: unknown; revealTimeline?: unknown } | null | undefined,
): { ms: number; gate: boolean } {
  if (state.settings?.phonesOnly) return { ms: 0, gate: false };
  const ms = typeof pd?.revealMs === 'number' ? Math.max(0, pd.revealMs) : revealHoldMs(hd);
  return { ms, gate: ms > 0 && TELLS_EARLY.has(`${state.gameType}:${state.phase}`) };
}

/**
 * A phone's own score, kept on the old number until the TV's reveal has landed: the header used to
 * jump the moment the results phase began and give the outcome away.
 */
export function HeldScore({ score, money, holdMs, revealKey }: { score: number; money?: boolean; holdMs: number; revealKey: string }) {
  const [shown, setShown] = useState(score);
  const key = holdMs > 0 ? revealKey : null;
  const began = useRef<{ key: string | null; at: number }>({ key: null, at: 0 });
  useEffect(() => {
    if (began.current.key !== key) began.current = { key, at: Date.now() };
    const wait = key === null || prefersReducedMotion() ? 0 : holdMs - (Date.now() - began.current.at);
    const id = setTimeout(() => setShown(score), Math.max(0, wait));
    return () => clearTimeout(id);
  }, [score, key, holdMs]);
  // Race money can go below zero.
  return <>{money ? `${shown < 0 ? '-' : ''}$${Math.abs(shown)}` : shown}</>;
}
