'use client';

import { useEffect, useSyncExternalStore } from 'react';

// Code a page loads when it needs it (the chart library, a party game's screens). Used instead of
// next/dynamic for two reasons: once the code is in, the first render already has it (no frame of
// a placeholder), and code that can't load (no signal, or a new release replaced it) leaves a note
// where it would have been, where next/dynamic throws and takes the whole page with it.
//
// The bundler remembers a file that failed for as long as the page is open, so asking again can't
// work: the way out is loading the page again.

export type LazyModule<T> = {
  load: () => Promise<T | null>;
  /** The module, null while it loads, or 'failed'. */
  peek: () => T | 'failed' | null;
  subscribe: (tell: () => void) => () => void;
};

export function lazyModule<T extends object>(load: () => Promise<T>): LazyModule<T> {
  let value: T | 'failed' | null = null;
  let loading: Promise<T | null> | null = null;
  const listeners = new Set<() => void>();
  const settle = (next: T | 'failed') => {
    value = next;
    for (const tell of [...listeners]) tell();
  };
  return {
    load: () => (loading ??= load().then(
      (loaded) => { settle(loaded); return loaded; },
      (error) => { console.warn('A part of the page didn’t load', error); settle('failed'); return null; },
    )),
    peek: () => value,
    subscribe: (tell) => { listeners.add(tell); return () => { listeners.delete(tell); }; },
  };
}

const none = () => () => {};
const nothing = () => null;

/** What `peek` says, kept current. Starts loading on mount; null (no module wanted) loads nothing. */
export function useLazyModule<T extends object>(module: LazyModule<T> | null): T | 'failed' | null {
  useEffect(() => { void module?.load(); }, [module]);
  return useSyncExternalStore(module?.subscribe ?? none, module?.peek ?? nothing, nothing);
}
