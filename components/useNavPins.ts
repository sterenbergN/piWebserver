'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { countVisit, readUsage } from '@/lib/nav-usage';
import { defaultPins } from './nav-links';

// The pages you've pinned (on this device), shown in the header and the phone
// dock, the ones you've been to lately, and every place you've found so far,
// shown in the Explore panel.

const PINS_KEY = 'nav:pins';
const RECENT_KEY = 'nav:recent';
const FOUND_KEY = 'nav:found';
const VISITS_KEY = 'nav:visits';
const RECENT_KEPT = 6;

const listeners = new Set<() => void>();
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
};
const read = (key: string) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const parse = (raw: string | null): string[] | null => {
  try {
    const list = JSON.parse(raw || 'null');
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : null;
  } catch {
    return null;
  }
};
const write = (key: string, list: string[]) => {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* lasts until the page closes */ }
  listeners.forEach((fn) => fn());
};

export function useNavPins(signedIn: boolean, studyHome = false) {
  const raw = useSyncExternalStore(subscribe, () => read(PINS_KEY), () => null);
  const pins = parse(raw) ?? defaultPins(signedIn, studyHome);
  const togglePin = useCallback((href: string) => {
    const current = parse(read(PINS_KEY)) ?? defaultPins(signedIn, studyHome);
    write(PINS_KEY, current.includes(href) ? current.filter((p) => p !== href) : [...current, href]);
  }, [signedIn, studyHome]);
  return { pins, togglePin };
}

export function useRecentPages() {
  const raw = useSyncExternalStore(subscribe, () => read(RECENT_KEY), () => null);
  return parse(raw) ?? [];
}

/** Everywhere you've been, or null until the page has loaded in the browser. */
export function useFoundPlaces(): Set<string> | null {
  const raw = useSyncExternalStore(subscribe, () => read(FOUND_KEY) ?? read(RECENT_KEY) ?? '[]', () => null);
  return useMemo(() => (raw === null ? null : new Set(parse(raw) ?? [])), [raw]);
}

/** Tick places off as you reach them. Says which were new, and whether you'd found anything before. */
export function markFound(hrefs: string[]) {
  const found = read(FOUND_KEY);
  const current = parse(found ?? read(RECENT_KEY)) ?? [];
  const fresh = hrefs.filter((h) => !current.includes(h));
  // Until there's a found list it starts from the recent pages, which already hold this page (the
  // navbar notes it as recent first). Save it now: waiting for something fresh left it unsaved, so
  // "found" stayed the last six pages and older ones came back as new places.
  if (fresh.length || found === null) write(FOUND_KEY, [...current, ...fresh]);
  return { fresh, all: [...current, ...fresh], firstVisit: current.length === 0 };
}

/** Note a page as just visited (newest first). */
export function rememberPage(href: string) {
  const current = parse(read(RECENT_KEY)) ?? [];
  if (current[0] === href) return;
  write(RECENT_KEY, [href, ...current.filter((p) => p !== href)].slice(0, RECENT_KEPT));
}

/** Count a visit to a place, for "Your usual" in the Explore panel. Stays on this device. */
export function countPlace(href: string, now = Date.now()) {
  const before = readUsage(read(VISITS_KEY));
  const after = countVisit(before, href, now);
  if (after === before) return;
  try { localStorage.setItem(VISITS_KEY, JSON.stringify(after)); } catch { /* storage blocked: no usual row */ }
}

/** The counts as they are now: read once when the panel opens, so the row never moves under a finger. */
export const readVisits = () => readUsage(read(VISITS_KEY));
