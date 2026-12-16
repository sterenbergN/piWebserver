'use client';

import { useEffect, useRef, useState } from 'react';

// The live connection every party screen (TV, phone, audience) keeps to its room, and the
// fallback that moves a timed phase on if the server's own timer didn't.
//
// An EventSource can die without telling anyone: a phone wakes up on a connection the server
// dropped long ago, a Wi-Fi switch strands it, a proxy closes it quietly. The server sends a
// named `ping` every 15 s (lib/party/sse.ts), so a stream silent for STREAM_STALE_MS is dead and
// is opened again. Coming back to the tab (visibilitychange, or a page restored from the back/
// forward cache) opens a fresh one straight away rather than waiting to find out.

/** Two missed pings and a bit: past this with nothing heard, the stream is reopened. */
export const STREAM_STALE_MS = 35_000;

/** Whether a stream last heard from at `lastSeen` should be given up on. */
export const isStreamStale = (lastSeen: number, now = Date.now()) => now - lastSeen > STREAM_STALE_MS;

export function usePartyStream(
  url: string | null,
  handlers: {
    /** Each room payload. A payload with `error` ends the stream for good (removed, room closed). */
    onData: (data: any) => void;
    /** Named events besides the room payload (e.g. the TV's `reactions`). */
    events?: Record<string, (data: any) => void>;
  },
) {
  const [reconnecting, setReconnecting] = useState(false);
  /** Goes up every time the stream (re)opens, so effects can re-arm after a reconnect. */
  const [epoch, setEpoch] = useState(0);
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; });

  useEffect(() => {
    if (!url) return;
    let source: EventSource | null = null;
    let lastSeen = Date.now();
    let finished = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const heard = () => { lastSeen = Date.now(); };
    const open = () => {
      if (finished) return;
      source?.close();
      heard();
      const es = new EventSource(url);
      source = es;
      es.onopen = () => {
        heard();
        setReconnecting(false);
        setEpoch((n) => n + 1);
      };
      es.onerror = () => {
        if (finished || source !== es) return;
        setReconnecting(true);
        // The browser retries on its own unless it gave up (CLOSED); then it's on us.
        if (es.readyState === EventSource.CLOSED) {
          if (retry) clearTimeout(retry);
          retry = setTimeout(open, 2000);
        }
      };
      es.onmessage = (event) => {
        heard();
        let data: any;
        try { data = JSON.parse(event.data); } catch { return; }
        setReconnecting(false);
        if (data?.error) {
          finished = true;
          es.close();
        }
        handlersRef.current.onData(data);
      };
      es.addEventListener('ping', heard);
      for (const name of Object.keys(handlersRef.current.events || {})) {
        es.addEventListener(name, (event) => {
          heard();
          let data: any;
          try { data = JSON.parse((event as MessageEvent).data); } catch { return; }
          handlersRef.current.events?.[name]?.(data);
        });
      }
    };

    const watchdog = setInterval(() => {
      if (!finished && isStreamStale(lastSeen)) {
        setReconnecting(true);
        open();
      }
    }, 5000);
    const onVisible = () => { if (document.visibilityState === 'visible') open(); };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted || isStreamStale(lastSeen)) open(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    open();

    return () => {
      finished = true;
      clearInterval(watchdog);
      if (retry) clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
      source?.close();
    };
  }, [url]);

  return { reconnecting, epoch };
}

/**
 * Call `send` until it reports success, up to `attempts` times, `delayMs` apart, while `isCurrent`
 * still says the attempt matters (the phase hasn't moved on). Resolves whether it got through.
 */
export async function sendWithRetry(
  send: () => Promise<boolean>,
  { attempts = 5, delayMs = 2000, isCurrent = () => true, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }:
  { attempts?: number; delayMs?: number; isCurrent?: () => boolean; wait?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    if (!isCurrent()) return false;
    const ok = await send().catch(() => false);
    if (ok) return true;
    if (i < attempts - 1) await wait(delayMs);
  }
  return false;
}

/**
 * The page's fallback for a timed phase: the server fires `autoAdvanceAt` itself, but if it
 * didn't (a restart, a sleeping process), the TV or the VIP's phone sends the action with the
 * deadline it's for (the server ignores it if the game has moved on). A failed send is retried,
 * and a reconnected stream (`epoch`) re-arms it, firing at once if the deadline has passed.
 */
export function useAutoAdvanceFallback(
  at: number | null | undefined,
  action: string | null | undefined,
  send: (action: { type: string; deadline: number }) => Promise<boolean>,
  { enabled = true, epoch = 0 }: { enabled?: boolean; epoch?: number } = {},
) {
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });
  const current = useRef<number | null>(null);
  useEffect(() => {
    current.current = typeof at === 'number' ? at : null;
    if (!enabled || typeof at !== 'number' || !action) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      sendWithRetry(() => sendRef.current({ type: action, deadline: at }), {
        isCurrent: () => !cancelled && current.current === at,
      });
    }, Math.max(at - Date.now(), 250));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [at, action, enabled, epoch]);
}
