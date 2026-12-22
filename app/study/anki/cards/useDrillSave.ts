'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { localToday } from '@/lib/habits/dates';
import type { DrillMark } from '@/lib/study/drill';

const SEND_AFTER_MS = 1200;
const RETRY_MS = 6000;

const post = (deckId: string, marks: DrillMark[]) => fetch('/api/study/anki/cards', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'drill', deckId, marks, today: localToday() }),
  // Closing the page mid-send still saves it.
  keepalive: true,
});

/**
 * Sends a drill's marks as she goes, a few at a time, and whatever's left when she
 * leaves. Marks carry ids, so sending one again after a lost answer is harmless.
 */
export function useDrillSave(deckId: string) {
  const waiting = useRef<DrillMark[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sending = useRef<Promise<void> | null>(null);
  const [failed, setFailed] = useState(false);

  const send = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (sending.current) return sending.current.then(() => (waiting.current.length ? send() : undefined));
    const batch = waiting.current.slice(0, 200);
    if (!batch.length) return Promise.resolve();
    const run = post(deckId, batch).then((res) => {
      // Refused outright (the deck's gone): the same again would be too.
      if (!res.ok && (res.status >= 500 || res.status === 401 || res.status === 429)) throw new Error();
      waiting.current = waiting.current.slice(batch.length);
      setFailed(false);
    }).catch(() => {
      setFailed(true);
      if (!timer.current) timer.current = setTimeout(() => { timer.current = null; void send(); }, RETRY_MS);
    }).finally(() => { sending.current = null; });
    sending.current = run;
    return run;
  }, [deckId]);

  const add = useCallback((mark: DrillMark) => {
    waiting.current.push(mark);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void send(); }, SEND_AFTER_MS);
  }, [send]);

  useEffect(() => {
    // The page may be gone before an answer comes, so this doesn't wait its turn.
    const leaving = () => {
      if (document.visibilityState === 'hidden' && waiting.current.length) post(deckId, waiting.current.slice(0, 200)).catch(() => {});
    };
    document.addEventListener('visibilitychange', leaving);
    return () => {
      document.removeEventListener('visibilitychange', leaving);
      void send();
    };
  }, [deckId, send]);

  return { add, flush: send, failed };
}
