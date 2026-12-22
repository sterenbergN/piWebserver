import type { Change, Held, NewChange } from '@/lib/offline/outbox';
import type { DateKey } from '@/lib/habits/dates';
import { textMark, type EntryClash, type EntryWrite } from './entry-write';
import { summarize, type JournalEntry, type JournalSummary, type JournalTalk, type Mood, type OpenFollowUp } from './journal';

// The journal as this device shows it: what the server last said, with whatever
// hasn't been sent yet on top. The same rules give the page, the Today card and the tests.

export type KnownList = { entries: JournalSummary[]; todo: OpenFollowUp[]; questions: string[] };
export type FollowUpTick = { op: 'tick'; date: DateKey; talkId: string; followUp: number; done: boolean };

/** How many days' full text a device keeps. */
export const KEEP_DAYS = 30;
export const entryKey = (date: DateKey) => `entry:${date}`;

const isWrite = (c: Change) => c.lane === 'journal' && c.body.op === 'write';
const writeOf = (c: Change) => c.body as unknown as EntryWrite;
const ticksOf = (changes: Change[]) => changes.filter((c) => c.lane === 'journal' && c.body.op === 'tick').map((c) => c.body as unknown as FollowUpTick);

export const unsentWrite = (changes: Change[], date: DateKey) => changes.find((c) => isWrite(c) && c.key === entryKey(date)) ?? null;

/** The next version of a day's unsent writing. `shown` is the server's text it was begun from. */
export function nextWrite(before: Change | null, date: DateKey, edit: { text?: string; mood?: Mood | null }, shown: string, day: DateKey, ripeAt: number): NewChange & { held?: Held } {
  const old = before ? writeOf(before) : null;
  const bases = old?.bases ?? [textMark(shown)];
  // The version before may have reached the server without us hearing, so this one may go over it.
  if (before?.tried && old?.text !== undefined) bases.push(textMark(old.text));
  const text = edit.text ?? old?.text;
  const mood = edit.mood !== undefined ? edit.mood : old?.mood;
  return {
    lane: 'journal',
    day: before?.day ?? day,
    ripeAt,
    body: { op: 'write', date, ...(text !== undefined ? { text } : {}), ...(mood !== undefined ? { mood } : {}), bases: [...new Set(bases)].slice(-20) },
    // Still two versions until they choose. A refusal (too long) is worth another go once it's changed.
    ...(before?.held?.why === 'clash' ? { held: before.held } : {}),
  };
}

/** The version to send once they've chosen, which may replace the other device's. */
export function settledWrite(before: Change, text: string): NewChange {
  const { mood, date } = writeOf(before);
  const theirs = before.held?.why === 'clash' ? (before.held.clash as EntryClash).text : '';
  return { lane: 'journal', day: before.day, body: { op: 'write', date, text, ...(mood !== undefined ? { mood } : {}), bases: [textMark(theirs)] } };
}

/** Both texts, one after the other, for keeping everything. */
export function bothTexts(theirs: string, mine: string) {
  return !mine.trim() ? theirs : !theirs.trim() ? mine : `${theirs.trimEnd()}\n\n---\n\n${mine.trimStart()}`;
}

export type DayView = { entry: JournalEntry | null; /** The words exactly as typed, even when they're only a space so far. */ text: string; /** The other device's version, while they haven't chosen. */ clash: EntryClash | null; refused: string | null; unsent: boolean };

/** A day as it should show. `known` undefined: this device has never seen it. */
export function dayView(known: JournalEntry | null | undefined, changes: Change[], date: DateKey): DayView {
  const change = unsentWrite(changes, date);
  const write = change ? writeOf(change) : null;
  const text = write?.text ?? known?.text ?? '';
  const mood = write?.mood !== undefined ? write.mood : known?.mood;
  const talks = withTicks(known?.talks ?? [], ticksOf(changes).filter((t) => t.date === date));
  const entry = text.trim() || mood || talks.length
    ? { text, ...(mood ? { mood } : {}), ...(talks.length ? { talks } : {}), createdAt: known?.createdAt ?? '', updatedAt: known?.updatedAt ?? '' }
    : null;
  return {
    entry,
    text,
    clash: change?.held?.why === 'clash' ? (change.held.clash as EntryClash) : null,
    refused: change?.held?.why === 'refused' ? change.held.message : null,
    unsent: !!change,
  };
}

function withTicks(talks: JournalTalk[], ticks: FollowUpTick[]): JournalTalk[] {
  return ticks.reduce((list, t) => list.map((talk) => (talk.id !== t.talkId || !talk.followUps ? talk : {
    ...talk, followUps: talk.followUps.map((f, i) => (i === t.followUp ? { ...f, done: t.done } : f)),
  })), talks);
}

/** The list of days and the to-dos, with the unsent writing and ticks in them. */
export function listView(known: KnownList, changes: Change[], knownDay: (date: DateKey) => JournalEntry | null | undefined): KnownList {
  let entries = known.entries;
  for (const change of changes.filter(isWrite)) {
    const { date } = writeOf(change);
    const day = knownDay(date);
    const old = entries.find((s) => s.date === date);
    // A mood on a day whose words aren't here: change just the mood.
    const summary = day === undefined && old && writeOf(change).text === undefined
      ? { ...old, mood: writeOf(change).mood ?? undefined }
      : (({ entry }) => (entry ? summarize(date, entry) : null))(dayView(day, changes, date));
    entries = putSummary(entries, date, summary);
  }
  // The last tick counts: one taken back before it was sent is still to do.
  const done = new Map(ticksOf(changes).map((t) => [`${t.talkId}:${t.followUp}`, t.done]));
  return { ...known, entries, todo: known.todo.filter((f) => !done.get(`${f.talkId}:${f.index}`)) };
}

export function putSummary(entries: JournalSummary[], date: DateKey, summary: JournalSummary | null) {
  const rest = entries.filter((s) => s.date !== date);
  return (summary ? [...rest, summary] : rest).sort((a, b) => b.date.localeCompare(a.date));
}
