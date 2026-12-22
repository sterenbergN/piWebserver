'use client';

import { useEffect } from 'react';
import { charts } from '@/components/charts/load';

// Getting Today, Habits, Chores and the Journal to open with no signal. The service worker
// (public/sw.js) fetches the four pages as they look to someone signed out, so no person's
// page is ever kept, with the code they name. Code a page loads later only shows up once it
// has run, so each page hands over what it used.

/** After the page has settled: what it still loads for itself comes first. */
const DELAY_MS = 6_000;

function loadedCode() {
  const entries = performance.getEntriesByType('resource').map((entry) => entry.name);
  const tags = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[href]')].map((el) => ('src' in el ? el.src : el.href));
  const out = new Set<string>();
  for (const url of [...entries, ...tags]) {
    try {
      const parsed = new URL(url);
      if (parsed.origin === location.origin && parsed.pathname.startsWith('/_next/static/')) out.add(parsed.pathname + parsed.search);
    } catch { /* Not a real address. */ }
  }
  return [...out];
}

export function useKeepOffline(page: '/today' | '/habits' | '/chores' | '/journal') {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
    const timer = setTimeout(async () => {
      // Only asks: browsers decide. On a home-screen app this keeps unsent changes from being cleared for space.
      void navigator.storage?.persist?.().catch(() => false);
      const registration = await navigator.serviceWorker.ready;
      if (page === '/habits') await charts.load(); // the Stats tab
      registration.active?.postMessage({ type: 'daily-offline', page, code: loadedCode() });
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [page]);
}
