'use client';

import { account, add, answersSo, changesHere, keep, known, load, rewrite, store } from '@/components/offline/outbox';
import { localToday, type DateKey } from '@/lib/habits/dates';
import { dayView, entryKey, listView, nextWrite, putSummary, settledWrite, type DayView, type KnownList } from '@/lib/journal/device';
import { type JournalEntry, type JournalSummary, type JournalTalk, type Mood, type OpenFollowUp } from '@/lib/journal/journal';
import { keepDay, knownDay } from '@/lib/offline/views';

// The journal's copy on this device: the days last opened here and anything written that
// hasn't been sent, for the journal page and the Today card. Signing out clears it.

const NO_LIST: KnownList = { entries: [], todo: [], questions: [] };
const dayHere = (date: DateKey) => { const me = account(); return me ? knownDay(store, me, date) : undefined; };

/** The day as this device has it. `seen`: it has been opened here, so an empty one really is empty. */
export function dayOnDevice(date: DateKey): DayView & { seen: boolean; /** The server's words, without what's unsent. */ saved: string } {
  const day = dayHere(date);
  return { ...dayView(day, changesHere(), date), seen: day !== undefined, saved: day?.text ?? '' };
}

export function listOnDevice(): KnownList | null {
  const list = known<KnownList>('journal');
  return list || changesHere().some((c) => c.lane === 'journal') ? listView(list ?? NO_LIST, changesHere(), dayHere) : null;
}

/** Bring a day up to date from the server. null: it couldn't be reached. */
export async function fetchDay(date: DateKey): Promise<true | 'signed-out' | null> {
  const before = answersSo('journal');
  const got = await load(`/api/journal?date=${date}`);
  if (!got || got === 'signed-out') return got;
  // Something was saved while this was on its way, so it may be from before that: ask again.
  if (answersSo('journal') !== before) return fetchDay(date);
  keepDay(store, got.ok.account, date, got.ok.entry as JournalEntry | null);
  return true;
}

export async function fetchList(): Promise<true | 'signed-out' | null> {
  const before = answersSo('journal');
  const got = await load(`/api/journal?today=${localToday()}`);
  if (!got || got === 'signed-out') return got;
  if (answersSo('journal') !== before) return fetchList();
  const { entries, todo, questions } = got.ok as unknown as Partial<KnownList>;
  keep('journal', { entries: entries ?? [], todo: todo ?? [], questions: questions ?? [] });
  return true;
}

/** Keep what was typed or tapped, to go out once it settles. `shown`: the server's words it was begun from. */
export function writeDay(date: DateKey, edit: { text?: string; mood?: Mood | null }, shown: string, waitMs: number) {
  rewrite(entryKey(date), (before) => nextWrite(before, date, edit, shown, localToday(), Date.now() + waitMs));
}

/** They've chosen what the day should say. */
export const settleDay = (date: DateKey, text: string) => rewrite(entryKey(date), (before) => settledWrite(before!, text));

export const tickFollowUp = (date: DateKey, talkId: string, followUp: number, done: boolean, label?: string) =>
  add({ lane: 'journal', day: localToday(), label, body: { op: 'tick', date, talkId, followUp, done } });

/** After a talk was added, changed or removed with a connection. */
export function keepTalks(date: DateKey, talks: JournalTalk[], summary: JournalSummary | null, more: { todo?: OpenFollowUp[]; questions?: string[] } = {}) {
  const me = account();
  if (!me) return;
  const day = dayHere(date);
  const { talks: _old, ...rest } = day ?? { text: '', createdAt: '', updatedAt: '' };
  if (day !== undefined) keepDay(store, me, date, summary ? { ...rest, ...(talks.length ? { talks } : {}), updatedAt: summary.updatedAt } : null);
  const list = known<KnownList>('journal') ?? NO_LIST;
  keep('journal', { entries: putSummary(list.entries, date, summary), todo: more.todo ?? list.todo, questions: more.questions ?? list.questions });
}

/** The whole day was deleted. */
export function forgetDay(date: DateKey) {
  const me = account();
  if (!me) return;
  keepDay(store, me, date, null);
  const list = known<KnownList>('journal') ?? NO_LIST;
  keep('journal', { ...list, entries: putSummary(list.entries, date, null), todo: list.todo.filter((f) => f.date !== date) });
}
