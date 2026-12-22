'use client';

import { dayOnDevice, fetchDay, fetchList, listOnDevice } from '@/components/journal/kept';
import { account, keep, known, store } from '@/components/offline/outbox';
import type { DateKey } from '@/lib/habits/dates';
import type { KnownList } from '@/lib/journal/device';
import { putSummary } from '@/lib/journal/device';
import { summarize, type JournalEntry, type Mood } from '@/lib/journal/journal';
import { keepDay, knownDay } from '@/lib/offline/views';
import { daysBefore } from '@/lib/today-cards';
import { summaryPart } from './first-load';

// The journal on Today. The page's first answer brings today's entry and the follow-ups, and
// they go into the device's copy of the journal (components/journal/kept.ts), so the cards
// show that copy with whatever's unsent on top, the same as the journal page. Signing out clears it.

export type JournalCardData = { written: boolean; text: string; mood: Mood | null; /** Days in a row with an entry, today's included. */ streak: number };

const list = () => known<KnownList>('journal') ?? { entries: [], todo: [], questions: [] };

function keepToday(me: string, today: DateKey, entry: JournalEntry | null) {
  // It comes without the talks' transcripts: the ones already here stay.
  const had = new Map((knownDay(store, me, today)?.talks ?? []).map((t) => [t.id, t.transcript]));
  const whole = entry?.talks ? { ...entry, talks: entry.talks.map((t) => ({ ...t, transcript: had.get(t.id) ?? '' })) } : entry;
  keepDay(store, me, today, whole);
  const held = list();
  keep('journal', { ...held, entries: putSummary(held.entries, today, whole && summarize(today, whole)) });
}

/** Bring today's entry and the streak up to date. null: the site couldn't be reached. */
export async function fetchToday(today: DateKey): Promise<true | 'signed-out' | null> {
  const part = await summaryPart('journal');
  const me = account();
  if (part && me) {
    keepToday(me, today, part.entry);
    keep('journal-streak', { today, before: part.before });
    return true;
  }
  const [day, days] = await Promise.all([fetchDay(today), fetchList()]);
  if (days === true) keep('journal-streak', { today, before: daysBefore(list().entries.map((s) => s.date), today) });
  return day;
}

/** Bring the open follow-ups up to date. */
export async function fetchFollowUps() {
  const part = await summaryPart('followUps');
  if (part) keep('journal', { ...list(), todo: part.todo });
  else await fetchList();
}

/** Today's card as this device has it. Null: today hasn't been seen here. */
export function todayOnDevice(today: DateKey): JournalCardData | null {
  const { entry, seen, unsent } = dayOnDevice(today);
  if (!seen && !unsent) return null;
  const kept = known<{ today: DateKey; before: number }>('journal-streak');
  const before = kept?.today === today ? kept.before : daysBefore((listOnDevice()?.entries ?? []).map((s) => s.date), today);
  return { written: !!entry, text: entry?.text ?? '', mood: entry?.mood ?? null, streak: before + (entry ? 1 : 0) };
}
