'use client';

import { useEffect, useId, useState } from 'react';
import { sharedJson, summaryPart } from '@/components/today/first-load';

// How many of your tickets have a reply or status change you haven't read yet, for the
// feedback button and the Today card. Opening My tickets marks them read and says so with
// the `site:tickets-read` event, so every badge on the page clears at once.

export const TICKETS_READ_EVENT = 'site:tickets-read';

/** Open the feedback sheet on My tickets. */
export const openMyTickets = () => window.dispatchEvent(new CustomEvent('site:feedback', { detail: { tab: 'mine' } }));

/** `who` is asking: the footer's button and Today's card each get the count from the page's first answer once. */
export async function fetchUnreadTickets(who = ''): Promise<number> {
  // The footer can be ready before Home is; a moment lets Home ask for everything together.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const unread = (await summaryPart('tickets', who))?.unread ?? (await sharedJson<{ unread?: number }>('/api/tickets?unread=1'))?.unread;
  return typeof unread === 'number' ? unread : 0;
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
  const who = useId();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => { void fetchUnreadTickets(who).then((n) => { if (alive) setUnread(n); }); };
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
  }, [enabled, who]);
  return unread;
}
