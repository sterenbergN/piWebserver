'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/**
 * False on the server and for the browser's first render of the server's page, then true at
 * once (and from the start on a page opened from another). For anything that depends on this
 * device: its clock, time zone or language. The server's may differ, and so may a page the
 * service worker kept from another day, and React throws the page away when the words don't match.
 */
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false);

export function greetingAt(now: Date) {
  const h = now.getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** A blank that holds the line's height, so nothing jumps when the words arrive. */
const BLANK = '\u00a0';

/** "Good morning" and "Monday, December 28" for the top of a day's page, once this device's clock can be asked. */
export function useDayWords(day?: string) {
  if (!useHydrated()) return { greeting: BLANK, date: BLANK };
  const now = new Date();
  return {
    greeting: greetingAt(now),
    date: (day ? new Date(`${day}T12:00:00`) : now).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
  };
}
