'use client';

import { useEffect, useState } from 'react';
import type { DateKey } from '@/lib/habits/dates';

// The server ticks linked habits as each thing is saved, so going back over the week for
// anything missed (up to nine requests) only needs doing once a day on each device, after
// the page has settled. A new link counts as new, so it catches up the same day.

const KEY = 'habits:caught-up';
const SETTLE_MS = 4_000;

/** True once it's time for this account's linked habits to look back over the week. */
export function useCatchUpDue(account: boolean, today: DateKey, links: string): boolean {
  const [due, setDue] = useState('');
  const key = account && links ? `${today}|${links}` : '';
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => {
      try {
        if (localStorage.getItem(KEY) === key) return;
        // Without a connection it would only fail: leave it for the next visit.
        if (!navigator.onLine) return;
        localStorage.setItem(KEY, key);
      } catch { /* storage blocked: it runs each visit, as it used to */ }
      setDue(key);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return !!key && due === key;
}
