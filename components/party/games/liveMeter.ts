'use client';

// Mind Meter's live needle on the page: the stream's `dials` events in (published straight to the
// meter, so a needle that moves five times a second doesn't re-render the whole page), and this
// phone's own spot out. The server side is lib/party/live-dials.ts.

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { LIVE_SEND_MS, type LiveDials } from '@/lib/party/mind-meter';

let latest: LiveDials | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The page's handler for the stream's `dials` event. */
export function publishLiveDials(data: LiveDials | null) {
  if (!data || typeof data.round !== 'number') return;
  latest = data;
  listeners.forEach((l) => l());
}

/** The newer of the last `dials` event and the snapshot that came with the room, for this round. */
export function newestDials(event: LiveDials | null, snapshot: LiveDials | null | undefined, round: number | undefined): LiveDials | null {
  const e = event && event.round === round ? event : null;
  const s = snapshot && snapshot.round === round ? snapshot : null;
  if (!e || !s) return e || s;
  return e.at >= s.at ? e : s;
}

export function useLiveDials(snapshot: LiveDials | null | undefined, round: number | undefined): LiveDials | null {
  const event = useSyncExternalStore(subscribe, () => latest, () => null);
  return newestDials(event, snapshot, round);
}

type Clock = { now: () => number; later: (fn: () => void, ms: number) => unknown; cancel: (id: unknown) => void };
const realClock: Clock = { now: () => Date.now(), later: (fn, ms) => setTimeout(fn, ms), cancel: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

/** Say again where you are this often while unlocked, so a lost move or a server restart mends itself. */
export const REPEAT_MS = 3_000;

/**
 * Sends a moving value at most every LIVE_SEND_MS and one at a time, so a slow phone sends fewer
 * instead of queueing. The last position always goes out.
 */
export function createLiveSender(post: (value: number, n: number) => Promise<unknown>, clock: Clock = realClock) {
  let value: number | null = null;
  let dirty = false;
  let busy = false;
  let stopped = false;
  let sentAt = -Infinity;
  let timer: unknown = null;
  const arm = (ms: number) => {
    if (timer !== null) clock.cancel(timer);
    timer = clock.later(() => { timer = null; dirty = true; flush(); }, ms);
  };
  const flush = () => {
    if (stopped || busy || !dirty || value === null) return;
    const wait = sentAt + LIVE_SEND_MS - clock.now();
    if (wait > 0) { arm(wait); return; }
    if (timer !== null) { clock.cancel(timer); timer = null; }
    dirty = false;
    busy = true;
    sentAt = clock.now();
    post(value, sentAt).catch(() => {}).then(() => {
      busy = false;
      if (stopped) return;
      if (dirty) flush();
      else arm(REPEAT_MS);
    });
  };
  return {
    start() { stopped = false; },
    move(next: number) { value = next; dirty = true; flush(); },
    /** Locked, or the round is over: nothing more goes out. */
    stop() { stopped = true; if (timer !== null) clock.cancel(timer); timer = null; },
  };
}

/** This phone's sender while `active`. Its own request, so a dropped move never shows as an error. */
export function useLiveSender(roomCode: string | undefined, playerKey: string | undefined, active: boolean) {
  const sender = useMemo(() => {
    if (!active || !roomCode || !playerKey) return null;
    return createLiveSender((value, n) => fetch('/api/party/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode, playerId: playerKey, action: { type: 'SUBMIT_DIAL_LIVE', value, n } }),
    }));
  }, [active, roomCode, playerKey]);
  // Started here as well as stopped: React's development mode runs the cleanup once straight away.
  useEffect(() => { sender?.start(); return () => sender?.stop(); }, [sender]);
  return sender;
}
