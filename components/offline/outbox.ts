'use client';

import { useSyncExternalStore } from 'react';
import { localToday } from '@/lib/habits/dates';
import {
  accountsWaiting, addChange, addNews, clearNews, dropAll, leaseLock, listChanges, newChangeId, readNews, removeChange, retryDelay, rewriteChange, sendChanges, settle, webLock,
  type Change, type Held, type Lane, type NewChange, type News, type SenderLock, type Trouble,
} from '@/lib/offline/outbox';
import { readAnswer, requestFor, type Answer } from '@/lib/offline/send';
import { ACCOUNT, browserStorage, deviceStore, forgetKnown, KNOWN, NEWS, OUT, readKnown, writeKnown } from '@/lib/offline/store';
import { keepAnswer, refusedText } from '@/lib/offline/views';
import { KITCHEN_CHANGED } from '@/lib/recipes/events';

// This page's side of lib/offline: one queue for habits, chores and the journal, sent when
// something is added, when the connection or the page comes back, and every so often while
// anything waits. Pages take their view from what's kept here and hear when it changes.

const SEND_TIMEOUT_MS = 15_000;
const LOAD_TIMEOUT_MS = 8_000;
/** Browsers allow 64 KB in all for requests that outlive the page. */
const KEEPALIVE_MAX = 20_000;
/** How long a page waits for the server before showing what this device last knew. */
export const PATIENCE_MS = 1_500;

export const store = deviceStore(browserStorage);

export type OfflineStatus = {
  account: string | null;
  /** Unsent changes that go by themselves once there's a connection. */
  waiting: number;
  /** Days written on two devices, or that couldn't be saved, waiting for the person. */
  asking: { date: string; why: Held['why'] }[];
  trouble: Trouble;
  /** Unsent changes of accounts that aren't signed in here now. */
  others: number;
  /** Changes held only by this page, as the device has no room. */
  full: boolean;
  news: News[];
};

const NOTHING: OfflineStatus = { account: null, waiting: 0, asking: [], trouble: null, others: 0, full: false, news: [] };
let status = NOTHING;
let trouble: Trouble = null;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
/** One more go after the one under way, however many ask for it. */
let queued: Promise<void> | null = null;
let queuedAll = false;
let started = false;
const watchers = new Set<() => void>();
const lanes: Record<Lane, Set<() => void>> = { habits: new Set(), chores: new Set(), journal: new Set() };
const retries = new Set<() => void>();
/** Answers taken in per lane: a load that began before one may be older than it. */
const answers: Record<Lane, number> = { habits: 0, chores: 0, journal: 0 };

/** The account this page is showing, once known; before that, the one this device last had. */
let here: string | null | undefined;
export const account = () => (here === undefined ? store.get(ACCOUNT) : here);
export const changesHere = (): Change[] => { const me = account(); return me ? listChanges(store, me) : []; };
export const answersSo = (lane: Lane) => answers[lane];
export const known = <T>(name: string): T | null => { const me = account(); return me ? readKnown<T>(store, me, name) : null; };
export const keep = (name: string, value: unknown) => { const me = account(); if (me) writeKnown(store, me, name, value); };

function refresh() {
  const me = account();
  const mine = me ? listChanges(store, me) : [];
  const next: OfflineStatus = {
    account: me,
    waiting: mine.filter((c) => !c.held).length,
    asking: mine.flatMap((c) => (c.held ? [{ date: String(c.body.date), why: c.held.why }] : [])),
    trouble,
    others: accountsWaiting(store).filter((a) => a !== me).reduce((sum, a) => sum + listChanges(store, a).length, 0),
    full: store.spilled(),
    news: me ? readNews(store, me) : [],
  };
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  for (const tell of [...watchers]) tell();
}

const tellLane = (lane: Lane) => { for (const tell of [...lanes[lane]]) tell(); };

const subscribe = (tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell); }; };
export const useOfflineStatus = () => useSyncExternalStore(subscribe, () => status, () => NOTHING);

/** Hear when a lane's known data or unsent changes were changed by an answer or another tab. */
export function onLane(lane: Lane, tell: () => void) { lanes[lane].add(tell); return () => { lanes[lane].delete(tell); }; }
/** Hear when it's worth asking the server again after it couldn't be reached. */
export function onRetry(tell: () => void) { retries.add(tell); return () => { retries.delete(tell); }; }

/** Ask the site something. null when it can't be reached (no signal, no answer in time, or down). */
export async function reach(url: string, init: RequestInit = {}, timeoutMs = LOAD_TIMEOUT_MS): Promise<Answer> {
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', ...init, signal: stop.signal });
    const body = await res.json().catch(() => null) as Record<string, unknown> | null;
    return { status: res.status, body };
  } catch {
    return null;
  } finally {
    clearTimeout(limit);
  }
}

/**
 * A page's first GET, by what it means for the page. `first`: an answer the page may already
 * have (Today's one request); undefined when it hasn't.
 */
export async function load(url: string, first?: () => Promise<Answer | undefined>): Promise<{ ok: Record<string, unknown> & { account: string } } | 'signed-out' | null> {
  const had = await first?.();
  const verdict = readAnswer(had === undefined ? await reach(url) : had);
  if (verdict.kind === 'signed-out') { signedOut(); return 'signed-out'; }
  if (verdict.kind !== 'sent' || typeof verdict.answer.account !== 'string') { noteTrouble(verdict.kind === 'again' ? verdict.why : 'server'); return null; }
  signedIn(verdict.answer.account);
  return { ok: verdict.answer as Record<string, unknown> & { account: string } };
}

const post = (change: Change, me: string) => {
  const { url, method, body } = requestFor(change, me, localToday());
  return reach(url, { method, headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < KEEPALIVE_MAX }, SEND_TIMEOUT_MS).then(readAnswer);
};

const handlers = (me: string) => ({
  store,
  account: me,
  onSent(change: Change, answer: Record<string, unknown>) {
    keepAnswer(store, me, change, answer, localToday());
    answers[change.lane]++;
    // The chore was a meal's: the plan has changed too.
    if (answer.linked) window.dispatchEvent(new Event(KITCHEN_CHANGED));
    if (me === account()) tellLane(change.lane);
  },
  onRefused(change: Change, message: string) {
    addNews(store, me, refusedText(change, message));
    if (me !== account()) return;
    tellLane(change.lane);
    // It was made against something that's gone: get it as it is now.
    for (const tell of [...retries]) tell();
  },
});

let lock: SenderLock | null = null;
const senderLock = () => (lock ??= navigator.locks ? webLock(navigator.locks) : leaseLock(store, newChangeId()));

/** Send what's waiting. `all`: also what's still being typed. */
export function flush(all = false): Promise<void> {
  if (!running) return sendRound(all);
  queuedAll ||= all;
  return (queued ??= running.then(() => {
    const everything = queuedAll;
    queued = null;
    queuedAll = false;
    return flush(everything);
  }));
}

function sendRound(all: boolean): Promise<void> {
  running = (async () => {
    const me = account();
    if (!me) return;
    const mine = listChanges(store, me);
    if (!mine.some((c) => !c.held)) return;
    let reached = false;
    const send = async (change: Change, as: string) => {
      const verdict = await post(change, as);
      if (verdict.kind !== 'again' && verdict.kind !== 'signed-out') reached = true;
      return verdict;
    };
    const result = await sendChanges({ ...handlers(me), send, lock: senderLock(), all, current: () => account() === me }).catch(() => ({ trouble: 'server' as Trouble, busy: false }));
    if (me !== account()) return;
    if (result.busy) schedule(1_500);
    else if (result.trouble) trouble = result.trouble;
    else if (reached) allClear();
    if (mine.some((c) => c.lane === 'journal')) tellLane('journal');
  })().finally(() => {
    running = null;
    refresh();
    if (!queued) plan();
  });
  return running;
}

/** Send a day's writing without waiting for the queue or its lock: the page may be about to go. The id keeps a second copy harmless. */
export function sendWritingNow() {
  const me = account();
  if (!me) return;
  for (const change of listChanges(store, me).filter((c) => c.lane === 'journal' && c.body.op === 'write' && !c.held && !c.tried)) {
    store.set(`${OUT}${me}:${change.id}`, JSON.stringify({ ...change, tried: true }));
    void post(change, me).then((verdict) => { settle(handlers(me), change, verdict); refresh(); });
  }
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // Hidden pages rest; coming back tries at once.
    if (document.visibilityState === 'visible') tryAgain();
  }, ms);
}

/** When to look next: as soon as typing has settled, or after a pause that grows while nothing gets through. */
function plan() {
  const waiting = changesHere().filter((c) => !c.held);
  if (trouble === 'signed-out') return;
  if (trouble) {
    if (!timer) schedule(retryDelay(++failures));
    return;
  }
  const ripe = waiting.map((c) => c.ripeAt ?? 0);
  if (ripe.length) schedule(Math.max(50, Math.min(...ripe) - Date.now()));
}

function tryAgain() {
  if (trouble) for (const tell of [...retries]) tell();
  void flush();
}

function noteTrouble(next: Trouble) {
  trouble = next;
  refresh();
  if (!running) plan();
}

function allClear() {
  trouble = null;
  failures = 0;
}

/** Keep a change and send it. */
export function add(change: NewChange) {
  const me = account();
  if (!me) return;
  addChange(store, me, change);
  refresh();
  void flush();
}

/** Keep the latest version of something being written; it's sent once `ripeAt` has passed. */
export function rewrite(key: string, write: (before: Change | null) => NewChange & { held?: Held }) {
  const me = account();
  if (!me) return;
  rewriteChange(store, me, key, write);
  refresh();
  if (!running && !trouble) plan();
}

export function discard(change: Change) {
  const me = account();
  if (me) removeChange(store, me, change.id);
  refresh();
}

export function readTheNews() {
  const me = account();
  if (me) clearNews(store, me);
  refresh();
}

/** The server said who this is. Another account's copies go; its unsent changes wait for it. */
export function signedIn(id: string) {
  start();
  here = id;
  if (store.get(ACCOUNT) !== id) store.set(ACCOUNT, id);
  forgetKnown(store, { allBut: id });
  // A change the server is having trouble with isn't cured by a page loading.
  if (trouble !== 'server' || !changesHere().some((c) => !c.held)) allClear();
  refresh();
  void flush();
}

/** The server said nobody is signed in: show nobody's copies. What wasn't sent stays for when they're back. */
export function signedOut() {
  start();
  here = null;
  store.remove(ACCOUNT);
  forgetKnown(store, { allBut: null });
  allClear();
  refresh();
}

export function start() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => { failures = 0; tryAgain(); });
  window.addEventListener('pagehide', sendWritingNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendWritingNow();
    else { failures = 0; tryAgain(); }
  });
  // Another tab sent, changed or finished something.
  window.addEventListener('storage', (e) => {
    if (e.key !== null && ![OUT, KNOWN, NEWS, ACCOUNT].some((p) => e.key!.startsWith(p))) return;
    refresh();
    if (e.key === null || e.key.startsWith(OUT) || e.key.startsWith(KNOWN)) for (const lane of ['habits', 'chores', 'journal'] as const) tellLane(lane);
  });
  refresh();
}

/** From any page: send what an earlier visit left waiting, finding out first whose it may be. */
export async function sendLeftovers() {
  start();
  if (!accountsWaiting(store).length) return;
  if (account()) return flush();
  const answer = await reach('/api/workout/auth');
  const id = (answer?.body?.user as { id?: unknown } | undefined)?.id;
  if (typeof id === 'string') signedIn(id);
}

type Ask = (options: { title: string; message: string; confirmLabel: string; cancelLabel: string; danger: boolean }) => Promise<boolean>;

/** Before signing out: send what can be sent, and ask about the rest. False to stay signed in. */
export async function readyToLeave(ask: Ask): Promise<boolean> {
  if (!accountsWaiting(store).length) return true;
  await Promise.race([sendLeftovers().then(() => flush(true)), new Promise((r) => setTimeout(r, 5_000))]);
  const left = changesHere().length;
  if (!left) return true;
  return ask({
    title: left === 1 ? 'One change hasn’t been sent' : `${left} changes haven’t been sent`,
    message: `${left === 1 ? 'It’s' : 'They’re'} only on this device. Signing out deletes ${left === 1 ? 'it' : 'them'}, so nobody else who uses it can see what you wrote. Stay signed in and ${left === 1 ? 'it' : 'they'} will be sent once there’s a connection.`,
    confirmLabel: 'Sign out and delete',
    cancelLabel: 'Stay signed in',
    danger: true,
  });
}

/** Signed out: nothing of this account's stays on the device. */
export function forgetAccount() {
  const me = account();
  if (me) { dropAll(store, me); forgetKnown(store, { only: me }); }
  here = null;
  store.remove(ACCOUNT);
  refresh();
}
