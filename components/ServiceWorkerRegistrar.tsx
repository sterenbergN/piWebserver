'use client';

import { useEffect } from 'react';

/** Changes made with no signal and not sent yet (lib/offline/store.ts). */
const LEFTOVERS = 'offline:out:';

/**
 * Registers the service worker in production so the site can be installed and opened offline,
 * and sends changes an earlier visit left waiting, whichever page is opened next.
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    try {
      // The queue's code only loads when there's something in it.
      if (Object.keys(localStorage).some((key) => key.startsWith(LEFTOVERS))) void import('./offline/outbox').then((m) => m.sendLeftovers()).catch(() => {});
    } catch { /* Storage blocked: nothing was kept. */ }
  }, []);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) r.unregister();
      }).catch(() => {});
      return;
    }
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Not fatal: the site works without it (e.g. plain-HTTP LAN access).
    });
  }, []);
  return null;
}
