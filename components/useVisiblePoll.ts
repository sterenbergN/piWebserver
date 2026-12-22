'use client';

import { useEffect, useRef } from 'react';

type Page = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/** Runs `load` now and every `everyMs`, but not while the tab is hidden; coming back runs it at once. Returns the stop. */
export function pollWhileVisible(load: () => void, everyMs: number, page: Page = document): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const start = () => { timer ??= setInterval(load, everyMs); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const onChange = () => {
    if (page.hidden) { stop(); return; }
    if (!timer) { load(); start(); }
  };
  load();
  if (!page.hidden) start();
  page.addEventListener('visibilitychange', onChange);
  return () => { stop(); page.removeEventListener('visibilitychange', onChange); };
}

/** pollWhileVisible for as long as the component is up. */
export function useVisiblePoll(load: () => void, everyMs: number) {
  const latest = useRef(load);
  useEffect(() => { latest.current = load; });
  useEffect(() => pollWhileVisible(() => latest.current(), everyMs), [everyMs]);
}
