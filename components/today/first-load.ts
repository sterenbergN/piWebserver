'use client';

import { useEffect } from 'react';
import { account, answersSo, reach, signedIn, signedOut } from '@/components/offline/outbox';
import { localToday } from '@/lib/habits/dates';
import type { Lane } from '@/lib/offline/outbox';
import type { Answer } from '@/lib/offline/send';
import type { PartName, Summary, SummaryParts, SummaryView } from '@/lib/today-parts';

// Home and Today open with one request (GET /api/today/summary) in place of the 20-odd
// their cards used to make. Everything that loads there asks here first: the first time,
// it's handed its part of that answer; after that it asks its own route as it always has,
// so a refresh is a real one. A part that couldn't be read, and any other page, goes
// straight to the route.
//
// The answer says whose it is, which tells the queue of unsent changes (components/offline/outbox.ts)
// whose copies to keep and show, as the pages' own requests do.

type Visit = {
  view: SummaryView;
  path: string;
  /** null: it couldn't be had. 'signed-out': there's no account here. 'offline': the site couldn't be reached. */
  answer: Promise<Summary | null | 'signed-out' | 'offline'>;
  /** How many changes had gone through when it was asked for, by lane. */
  sent: Record<Lane, number>;
  /** When the answer came: 0 while it's on its way. */
  at: number;
  /** When each asker first took its part. */
  used: Map<string, number>;
};

const PATHS: Record<SummaryView, string> = { home: '/', today: '/today' };
/** After this an answer is old, and whoever asks wants a new one. */
const FRESH_MS = 10_000;
/** It reads a dozen things, so it gets longer than one route; what this device kept shows meanwhile. */
const TIMEOUT_MS = 12_000;
/** In development React runs every effect twice, straight after each other: the second gets the same part. */
const TWICE_MS = 100;

/** What only an account has: signed out, their routes answer 401, which the cards already handle. */
const ACCOUNT_ONLY = new Set<PartName>(['habits', 'chores', 'notes', 'help', 'study']);

/** Whose changes each part has in it: once one has gone through since, the part is out of date. */
const LANE_OF: Partial<Record<PartName, Lane>> = { habits: 'habits', habitCount: 'habits', chores: 'chores', choresDue: 'chores', journal: 'journal', wrote: 'journal', followUps: 'journal' };
const sentSoFar = () => ({ habits: answersSo('habits'), chores: answersSo('chores'), journal: answersSo('journal') });

let visit: Visit | null = null;

/** Ask for the page's summary, unless it's been asked for already. */
export function startSummary(view: SummaryView) {
  if (visit?.view === view && visit.path === window.location.pathname) return;
  const started: Visit = { view, path: PATHS[view], at: 0, used: new Map(), sent: sentSoFar(), answer: Promise.resolve(null) };
  const params = new URLSearchParams({ view, today: localToday(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  started.answer = reach(`/api/today/summary?${params}`, {}, TIMEOUT_MS)
    .then((res) => {
      if (!res) return 'offline' as const;
      if (res.status === 401) { signedOut(); return 'signed-out' as const; }
      const body = res.body as (Summary & { success?: boolean }) | null;
      if (!body?.success || typeof body.account !== 'string') return null;
      signedIn(body.account);
      return body;
    })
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

async function take<K extends PartName>(part: K, who: string): Promise<{ data: SummaryParts[K]; account: string } | null | 'signed-out' | 'offline'> {
  const from = current(`${part} ${who}`);
  const answer = await from?.answer;
  if (!from || !answer) return null;
  if (typeof answer === 'string') return answer;
  const held = answer.parts[part];
  const lane = LANE_OF[part];
  if (!held?.ok || answer.account !== account() || (lane && answersSo(lane) !== from.sent[lane])) return null;
  return { data: held.data as SummaryParts[K], account: answer.account };
}

/** This part of the page's first answer, once for each `who`. Null: ask the part's own route. */
export async function summaryPart<K extends PartName>(part: K, who = ''): Promise<SummaryParts[K] | null> {
  const held = await take(part, who);
  return !held || typeof held === 'string' ? null : held.data;
}

/**
 * This part as its own route would have answered, for `load` in components/offline/outbox.ts:
 * null when the site couldn't be reached, undefined to ask the route.
 */
export async function firstAnswer(part: 'habits' | 'chores'): Promise<Answer | undefined> {
  const held = await take(part, '');
  if (!held) return undefined;
  if (held === 'offline') return null;
  if (held === 'signed-out') return { status: 401, body: { success: false } };
  return { status: 200, body: { success: true, account: held.account, ...held.data } };
}

/** `fetch(url)`, answered from the page's first answer when it can be. */
export async function firstFetch(part: PartName, url: string, who = ''): Promise<Response> {
  const held = await take(part, who);
  if (held === 'signed-out' && ACCOUNT_ONLY.has(part)) return Response.json({ success: false }, { status: 401 });
  return held && typeof held !== 'string' ? Response.json({ success: true, ...held.data }) : fetch(url, { cache: 'no-store' });
}

/** Whether the page's first answer came from an account, even if some of it couldn't be read. */
export async function summaryHasAccount(): Promise<boolean> {
  const answer = await current('account')?.answer;
  return !!answer && typeof answer !== 'string';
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
  return shared(url, () => fetch(url, { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).catch(() => null));
}

/** The same for any way of asking: whoever comes while it's on its way gets the same answer. */
export function shared<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const held = asking.get(key);
  if (held) return held as Promise<T>;
  const answer = ask().finally(() => asking.delete(key));
  asking.set(key, answer);
  return answer;
}
