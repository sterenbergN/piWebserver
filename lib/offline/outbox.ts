import type { DateKey } from '@/lib/habits/dates';
import { NEWS, OUT, readJsonKey, type KeyValue } from './store';

// Changes made on this device, kept until the server has them. Each account has its own,
// and each change its own key, so two tabs adding and removing can't write over each other.
//
// They go out in the order they were made, one at a time, a lane (habits, chores, journal)
// stopping at the first that should be tried again. A change keeps its id when it's sent
// again and the server remembers recent ids, so an answer lost on the way back does no harm.

export type Lane = 'habits' | 'chores' | 'journal';

/** Why a change waits for the person instead of the connection. */
export type Held = { why: 'clash'; clash: unknown } | { why: 'refused'; message: string };

export type Change = {
  id: string;
  lane: Lane;
  seq: number;
  /** The day on screen when it was made. */
  day: DateKey;
  /** What it was about, in case it can't be saved: "Vacuum". */
  label?: string;
  /** Changes with the same key are about the same thing, and a newer one can stand for an older. */
  key?: string;
  body: Record<string, unknown>;
  /** It has been sent at least once, so the server may have it. */
  tried?: true;
  /** Still being typed: not before this time. */
  ripeAt?: number;
  held?: Held;
};

export type NewChange = Pick<Change, 'lane' | 'day' | 'body'> & Partial<Pick<Change, 'label' | 'key' | 'ripeAt'>>;

export type Verdict =
  | { kind: 'sent'; answer: Record<string, unknown> }
  | { kind: 'again'; why: 'offline' | 'server' }
  | { kind: 'signed-out' }
  | { kind: 'refused'; message: string }
  | { kind: 'clash'; clash: unknown };

/** What went wrong with the last try; null when it's all getting through. */
export type Trouble = null | 'offline' | 'server' | 'signed-out';

export function newChangeId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; }
}

const prefix = (account: string) => `${OUT}${account}:`;
const byOrder = (a: Change, b: Change) => a.seq - b.seq || a.id.localeCompare(b.id);

/** One account's unsent changes, oldest first. */
export function listChanges(store: KeyValue, account: string): Change[] {
  return store.keys().filter((k) => k.startsWith(prefix(account)))
    .map((k) => readJsonKey<Change>(store, k))
    .filter((c): c is Change => !!c && typeof c.id === 'string' && !!c.body && typeof c.seq === 'number')
    .sort(byOrder);
}

/** The accounts with something unsent on this device. */
export function accountsWaiting(store: KeyValue): string[] {
  return [...new Set(store.keys().filter((k) => k.startsWith(OUT)).map((k) => k.slice(OUT.length, k.lastIndexOf(':'))))];
}

const put = (store: KeyValue, account: string, change: Change) => store.set(prefix(account) + change.id, JSON.stringify(change));
export const removeChange = (store: KeyValue, account: string, id: string) => store.remove(prefix(account) + id);
const readChange = (store: KeyValue, account: string, id: string) => readJsonKey<Change>(store, prefix(account) + id);

/** Keep a change. One about the same thing as the last in its lane (a count tapped up again) stands for both, unless that's already on its way. */
export function addChange(store: KeyValue, account: string, change: NewChange, newId = newChangeId): Change {
  const all = listChanges(store, account);
  const last = all.filter((c) => c.lane === change.lane).at(-1);
  const same = change.key && last?.key === change.key && !last.tried && last.day === change.day ? last : null;
  const next: Change = { ...change, id: same?.id ?? newId(), seq: same?.seq ?? (all.at(-1)?.seq ?? 0) + 1 };
  put(store, account, next);
  return next;
}

/**
 * Keep the latest version of something still being written. It gets an id of its own each time,
 * so the server never takes it for the version before.
 */
export function rewriteChange(store: KeyValue, account: string, key: string, write: (before: Change | null) => NewChange & { held?: Held }, newId = newChangeId): Change {
  const all = listChanges(store, account);
  const before = all.filter((c) => c.key === key);
  const latest = before.at(-1) ?? null;
  const next: Change = { ...write(latest), key, id: newId(), seq: latest?.seq ?? (all.at(-1)?.seq ?? 0) + 1 };
  put(store, account, next); // Before letting go of the old one, so there's always one of them.
  for (const old of before) removeChange(store, account, old.id);
  return next;
}

export function dropAll(store: KeyValue, account: string) {
  for (const change of listChanges(store, account)) removeChange(store, account, change.id);
  store.remove(NEWS + account);
}

export type News = { id: string; text: string };
export const readNews = (store: KeyValue, account: string): News[] => readJsonKey<News[]>(store, NEWS + account) ?? [];
export function addNews(store: KeyValue, account: string, text: string) {
  const rest = readNews(store, account).filter((n) => n.text !== text);
  store.set(NEWS + account, JSON.stringify([...rest, { id: newChangeId(), text }].slice(-6)));
}
export const clearNews = (store: KeyValue, account: string) => store.remove(NEWS + account);

/** Wait before trying again: 5 seconds, doubling up to 5 minutes. */
export const retryDelay = (failures: number) => Math.min(300_000, 5_000 * 2 ** Math.max(0, failures - 1));

/** Runs `job` if no other tab is sending; false if one is. */
export type SenderLock = (account: string, job: () => Promise<void>) => Promise<boolean>;

export type SendOptions = {
  store: KeyValue;
  account: string;
  send: (change: Change, account: string) => Promise<Verdict>;
  lock: SenderLock;
  now?: () => number;
  /** Also what's still being typed. */
  all?: boolean;
  /** False once this page has moved to another account: stop. */
  current?: () => boolean;
  onSent?: (change: Change, answer: Record<string, unknown>) => void;
  onRefused?: (change: Change, message: string) => void;
};

/** Send what's waiting. `busy`: another tab is at it. */
export async function sendChanges(o: SendOptions): Promise<{ trouble: Trouble; busy: boolean }> {
  const { store, account } = o;
  const now = o.now ?? Date.now;
  let trouble: Trouble = null;
  const got = await o.lock(account, async () => {
    const stopped = new Set<Lane>();
    // Read afresh each time: changes keep coming in, and typing replaces the one being sent.
    for (;;) {
      if (o.current && !o.current()) return;
      const change = listChanges(store, account).find((c) => !c.held && !stopped.has(c.lane) && (o.all || !c.ripeAt || c.ripeAt <= now()));
      if (!change) return;
      if (!change.tried) put(store, account, { ...change, tried: true });
      const verdict = await o.send(change, account);
      settle(o, change, verdict);
      if (verdict.kind === 'signed-out') { trouble = 'signed-out'; return; }
      if (verdict.kind === 'again') {
        trouble = verdict.why;
        if (verdict.why === 'offline') return;
        stopped.add(change.lane);
      }
    }
  });
  return { trouble, busy: !got };
}

/** Act on the answer to one change. */
export function settle(o: Pick<SendOptions, 'store' | 'account' | 'onSent' | 'onRefused'>, change: Change, verdict: Verdict) {
  const { store, account } = o;
  if (verdict.kind === 'sent') {
    removeChange(store, account, change.id);
    o.onSent?.(change, verdict.answer);
  } else if (verdict.kind === 'clash' || verdict.kind === 'refused') {
    const still = readChange(store, account, change.id);
    // Writing is never thrown away: it waits, with the reason, for the person to decide.
    const written = change.lane === 'journal' && change.body.op === 'write';
    const held: Held = verdict.kind === 'clash' ? { why: 'clash', clash: verdict.clash } : { why: 'refused', message: verdict.message };
    if (written) { if (still) put(store, account, { ...still, held }); return; }
    removeChange(store, account, change.id);
    if (still) o.onRefused?.(change, verdict.kind === 'refused' ? verdict.message : 'It changed somewhere else.');
  }
}

/**
 * One sender at a time without Web Locks (they need https): a lease in storage that runs out by
 * itself if its tab dies. Two tabs could still slip through together, and then the ids keep it harmless.
 */
export function leaseLock(store: KeyValue, me: string, { now = Date.now, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), leaseMs = 25_000 } = {}): SenderLock {
  return async (account, job) => {
    const key = `offline:lease:${account}`;
    const held = () => readJsonKey<{ by: string; until: number }>(store, key);
    const take = () => store.set(key, JSON.stringify({ by: me, until: now() + leaseMs }));
    const current = held();
    if (current && current.by !== me && current.until > now()) return false;
    take();
    await wait(60);
    if (held()?.by !== me) return false;
    const renew = setInterval(take, leaseMs / 3);
    try { await job(); } finally {
      clearInterval(renew);
      if (held()?.by === me) store.remove(key);
    }
    return true;
  };
}

/** The browser's own lock where there is one. */
export function webLock(locks: LockManager): SenderLock {
  return async (account, job) => {
    let got = false;
    await locks.request(`offline:${account}`, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      got = true;
      await job();
    });
    return got;
  };
}
