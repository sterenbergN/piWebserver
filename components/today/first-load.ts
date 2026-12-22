'use client';

import { useEffect } from 'react';
import { localToday } from '@/lib/habits/dates';
import type { PartName, Summary, SummaryParts, SummaryView } from '@/lib/today-parts';

// Home and Today open with one request (GET /api/today/summary) in place of the 20-odd
// their cards used to make. Everything that loads there asks here first: the first time,
// it's handed its part of that answer; after that it asks its own route as it always has,
// so a refresh is a real one. A part that couldn't be read, and any other page, goes
// straight to the route.

type Visit = {
  view: SummaryView;
  path: string;
  /** null: it couldn't be had. 'signed-out': there's no account here. */
  answer: Promise<Summary | null | 'signed-out'>;
  /** When the answer came: 0 while it's on its way. */
  at: number;
  /** When each asker first took its part. */
  used: Map<string, number>;
};

const PATHS: Record<SummaryView, string> = { home: '/', today: '/today' };
/** After this an answer is old, and whoever asks wants a new one. */
const FRESH_MS = 10_000;
/** In development React runs every effect twice, straight after each other: the second gets the same part. */
const TWICE_MS = 100;

/** What only an account has: signed out, their routes answer 401, which the cards already handle. */
const ACCOUNT_ONLY = new Set<PartName>(['habits', 'chores', 'notes', 'help', 'study']);

let visit: Visit | null = null;

/** Ask for the page's summary, unless it's been asked for already. */
export function startSummary(view: SummaryView) {
  if (visit?.view === view && visit.path === window.location.pathname) return;
  const started: Visit = { view, path: PATHS[view], at: 0, used: new Map(), answer: Promise.resolve(null) };
  const params = new URLSearchParams({ view, today: localToday(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  started.answer = fetch(`/api/today/summary?${params}`, { cache: 'no-store' })
    .then(async (res) => {
      if (res.status === 401) return 'signed-out' as const;
      const body = res.ok ? await res.json() : null;
      return body?.success ? (body as Summary) : null;
    })
    .catch(() => null)
    .finally(() => { started.at = Date.now(); });
  visit = started;
}

/** The summary for the page that's open, if `who` may still take `part` from it. */
function current(who: string): Visit | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname;
  if (visit && visit.path !== path) visit = null;
  // Home may be showing to a visitor, so only its widgets start it (they know who's signed in).
  if (!visit && path === PATHS.today) startSummary('today');
  if (!visit || (visit.at && Date.now() - visit.at > FRESH_MS)) return null;
  const first = visit.used.get(who);
  if (first === undefined) visit.used.set(who, Date.now());
  else if (Date.now() - first > TWICE_MS) return null;
  return visit;
}

async function take<K extends PartName>(part: K, who: string): Promise<SummaryParts[K] | null | 'signed-out'> {
  const answer = await current(`${part} ${who}`)?.answer;
  if (!answer || answer === 'signed-out') return answer ?? null;
  const held = answer.parts[part];
  return held?.ok ? (held.data as SummaryParts[K]) : null;
}

/** This part of the page's first answer, once for each `who`. Null: ask the part's own route. */
export async function summaryPart<K extends PartName>(part: K, who = ''): Promise<SummaryParts[K] | null> {
  const held = await take(part, who);
  return held === 'signed-out' ? null : held;
}

/** `fetch(url)`, answered from the page's first answer when it can be. */
export async function firstFetch(part: PartName, url: string, who = ''): Promise<Response> {
  const held = await take(part, who);
  if (held === 'signed-out' && ACCOUNT_ONLY.has(part)) return Response.json({ success: false }, { status: 401 });
  return held && held !== 'signed-out' ? Response.json({ success: true, ...held }) : fetch(url, { cache: 'no-store' });
}

/** Whether the page's first answer came from an account, even if some of it couldn't be read. */
export async function summaryHasAccount(): Promise<boolean> {
  const answer = await current('account')?.answer;
  return !!answer && answer !== 'signed-out';
}

/** On the page itself: leaving it lets go of the answer, so coming back asks again. */
export function useSummaryVisit() {
  useEffect(() => {
    clearTimeout(leaving);
    return () => {
      const left = visit;
      // Not at once: in development React takes every effect down and straight up again.
      leaving = setTimeout(() => { if (visit === left) visit = null; }, 0);
    };
  }, []);
}
let leaving: ReturnType<typeof setTimeout> | undefined;

const asking = new Map<string, Promise<unknown>>();

/** A route's answer, or null. Several cards wanting the same one at the same time make one request. */
export function sharedJson<T>(url: string): Promise<T | null> {
  const held = asking.get(url);
  if (held) return held as Promise<T | null>;
  const answer = fetch(url, { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).catch(() => null).finally(() => asking.delete(url));
  asking.set(url, answer);
  return answer as Promise<T | null>;
}
