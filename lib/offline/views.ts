import { applyChoreAction, normalizeChoresData, type ChoreAction, type ChoreEntry, type ChoresData } from '@/lib/chores/chores';
import { applyHabitAction, normalizeHabitsData, type HabitAction, type HabitsData } from '@/lib/habits/habits';
import type { DateKey } from '@/lib/habits/dates';
import type { EntryWrite } from '@/lib/journal/entry-write';
import { KEEP_DAYS, putSummary, type KnownList } from '@/lib/journal/device';
import type { JournalEntry, JournalSummary, JournalTalk, OpenFollowUp } from '@/lib/journal/journal';
import { addNews, newChangeId, type Change } from './outbox';
import { KNOWN, readKnown, writeKnown, type KeyValue } from './store';

// What a page shows: the server's last word with the unsent changes put on top by the same
// rules the server will use. When an answer comes back it becomes the last word, whichever
// page is open, and the pages work out their view again.

export type KnownChores<H = unknown> = { data: ChoresData; household: H };

/** Each change on top of the last. One that can't be made any more is left out; the server will say so. */
function onTop<D extends object, A>(server: D, changes: Change[], apply: (data: D, action: A, day: DateKey, newId: () => string) => D): D {
  return changes.reduce((data, c) => { try { return apply(data, c.body.action as A, c.day, newChangeId); } catch { return data; } }, structuredClone(server));
}

export const habitsView = (server: HabitsData, changes: Change[]) => onTop<HabitsData, HabitAction>(server, changes.filter((c) => c.lane === 'habits'), applyHabitAction);
export const choresView = (server: ChoresData, changes: Change[]) => onTop<ChoresData, ChoreAction>(server, changes.filter((c) => c.lane === 'chores'), applyChoreAction);

export const dayName = (date: DateKey) => `day:${date}`;

/** Keep a day's full text, letting go of the oldest ones. */
export function keepDay(store: KeyValue, account: string, date: DateKey, entry: JournalEntry | null) {
  writeKnown(store, account, dayName(date), { entry });
  const start = `${KNOWN}${account}:day:`;
  for (const key of store.keys().filter((k) => k.startsWith(start)).sort().reverse().slice(KEEP_DAYS)) {
    if (key !== start + date) store.remove(key);
  }
}
/** undefined: never seen on this device. */
export const knownDay = (store: KeyValue, account: string, date: DateKey) => readKnown<{ entry: JournalEntry | null }>(store, account, dayName(date))?.entry;

/** Take in the answer to a change that went through. */
export function keepAnswer(store: KeyValue, account: string, change: Change, answer: Record<string, unknown>, today: DateKey) {
  if (change.lane === 'habits') writeKnown(store, account, 'habits', normalizeHabitsData(answer.data, today));
  if (change.lane === 'chores') {
    const known = readKnown<KnownChores>(store, account, 'chores');
    writeKnown(store, account, 'chores', { data: normalizeChoresData(answer.data, today), household: known?.household ?? null });
    const already = answer.already as ChoreEntry | undefined;
    if (already) addNews(store, account, alreadyText(already, known?.household, change));
  }
  if (change.lane === 'journal') keepJournalAnswer(store, account, change, answer);
}

function alreadyText(entry: ChoreEntry, household: unknown, change: Change) {
  const home = household as { me?: string; members?: { id: string; name: string }[] } | null | undefined;
  const who = entry.by && entry.by === home?.me ? 'You' : home?.members?.find((m) => m.id === entry.by)?.name ?? 'Someone';
  return `${who} had already ${entry.skipped ? 'skipped' : 'done'} ${change.label ? `“${change.label}”` : 'that chore'}, so it counts once.`;
}

function keepJournalAnswer(store: KeyValue, account: string, change: Change, answer: Record<string, unknown>) {
  const date = change.body.date as DateKey;
  const day = knownDay(store, account, date);
  const list = readKnown<KnownList>(store, account, 'journal');
  const summary = (answer.summary ?? null) as JournalSummary | null;
  if (change.body.op === 'write') {
    const { text, mood } = change.body as unknown as EntryWrite;
    // A mood set on a day whose words aren't here says nothing about them.
    if (day !== undefined || text !== undefined) {
      const { mood: oldMood, ...rest } = day ?? { text: '', createdAt: '', updatedAt: '' };
      const nextMood = mood === undefined ? oldMood : mood;
      // The words, if this device didn't know the day's talks, come with the next look at it.
      keepDay(store, account, date, summary ? { ...rest, ...(text !== undefined ? { text } : {}), ...(nextMood ? { mood: nextMood } : {}), updatedAt: summary.updatedAt } : null);
    }
  } else if (day?.talks && answer.talk) {
    const talk = answer.talk as JournalTalk;
    keepDay(store, account, date, { ...day, talks: day.talks.map((t) => (t.id === talk.id ? talk : t)) });
  }
  if (list) writeKnown(store, account, 'journal', { ...list, entries: putSummary(list.entries, date, summary), todo: (answer.todo as OpenFollowUp[] | undefined) ?? list.todo });
}

/** A change the server wouldn't take, in words. */
export function refusedText(change: Change, message: string) {
  return change.label ? `“${change.label}” wasn’t saved: ${message}` : `A change wasn’t saved: ${message}`;
}
