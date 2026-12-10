'use client';

import { useEffect, useState } from 'react';

// How many of your tickets have a reply or status change you haven't read yet, for the
// feedback button and the Today card. Opening My tickets marks them read and says so with
// the `site:tickets-read` event, so every badge on the page clears at once.

export const TICKETS_READ_EVENT = 'site:tickets-read';

/** Open the feedback sheet on My tickets. */
export const openMyTickets = () => window.dispatchEvent(new CustomEvent('site:feedback', { detail: { tab: 'mine' } }));

export async function fetchUnreadTickets(): Promise<number> {
  try {
    const res = await fetch('/api/tickets?unread=1', { cache: 'no-store' });
    if (!res.ok) return 0;
    const body = await res.json();
    return typeof body?.unread === 'number' ? body.unread : 0;
  } catch {
    return 0;
  }
}

/** Tell the server they've read their tickets, then every badge. */
export async function markTicketsRead() {
  try {
    await fetch('/api/tickets', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) });
  } catch {
    /* It stays unread until the next look. */
  }
  window.dispatchEvent(new Event(TICKETS_READ_EVENT));
}

/** The unread count, loaded after mount (`enabled` false skips the request) and kept current. */
export function useUnreadTickets(enabled = true) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => { void fetchUnreadTickets().then((n) => { if (alive) setUnread(n); }); };
    const cleared = () => setUnread(0);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    load();
    window.addEventListener(TICKETS_READ_EVENT, cleared);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.removeEventListener(TICKETS_READ_EVENT, cleared);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
  return unread;
}
