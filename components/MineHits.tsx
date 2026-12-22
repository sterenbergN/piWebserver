'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MINE_KINDS, type MineGroup } from '@/lib/search-mine-kinds';

// The person's own things in the Explore panel's results: notes, journal, books, chores…
// Asked for apart from the site's own results, so neither waits for the other.

export type MineResults = { q: string; groups: MineGroup[]; failed?: boolean };

/** What on this account matches. Sent in the request's body, never in an address. */
export function useMineHits(q: string, on: boolean) {
  const [results, setResults] = useState<MineResults>({ q: '', groups: [] });
  const asking = on && q.length > 1;
  useEffect(() => {
    if (!asking) { setResults({ q: '', groups: [] }); return; }
    const controller = new AbortController();
    const t = setTimeout(() => {
      fetch('/api/search/mine', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }), signal: controller.signal })
        .then(async (res) => {
          const body = await res.json();
          if (!res.ok) throw new Error('failed');
          setResults({ q, groups: body.groups ?? [] });
        })
        .catch(() => { if (!controller.signal.aborted) setResults({ q, groups: [], failed: true }); });
    }, 200);
    return () => { clearTimeout(t); controller.abort(); };
  }, [q, asking]);
  return { ...results, waiting: asking && results.q !== q };
}

/**
 * Open a result. Notes, the Reader and others only read their address as they load, so
 * a result on the page you're already on loads it afresh (or, for a # place, tells the page).
 */
export function openMine(url: string, push: (url: string) => void) {
  const to = new URL(url, window.location.origin);
  if (to.pathname !== window.location.pathname) { push(url); return; }
  if (to.search !== window.location.search || !to.hash) { window.location.assign(url); return; }
  if (to.hash === window.location.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else window.location.hash = to.hash;
}

export default function MineHits({ groups, onOpen }: { groups: MineGroup[]; onOpen: (url: string) => void }) {
  return (
    <div className="lc-mine" role="group" aria-label="Your things">
      {groups.map((group) => {
        const { label, icon } = MINE_KINDS[group.kind];
        return (
          <section key={group.kind} aria-label={label}>
            <h2>{label}{group.total > group.hits.length && <span className="lc-mine-more">{group.hits.length} of {group.total}</span>}</h2>
            {group.hits.map((hit, i) => (
              <Link data-lc key={`${hit.url}-${i}`} className="lc-row" href={hit.url} prefetch={false}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onOpen(hit.url);
                }}>
                <span className="lc-icon" aria-hidden>{icon}</span>
                <span className="lc-text">
                  <strong>{hit.title}</strong>
                  {hit.subtitle && <small>{hit.subtitle}</small>}
                  {hit.snippet && <small className="lc-snippet">{hit.snippet}</small>}
                </span>
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}
