import crypto from 'crypto';
import path from 'path';
import { readJson, updateJson } from '@/lib/json-store';
import type { DateKey } from '@/lib/habits/dates';
import { sameWords, type Priority } from './parse';
import { isDue, type Every, type Repeat } from './repeats';

// What the work log keeps that isn't on its pages, since there's no way to write it there that
// the reader could be trusted with, or no page for it to be on: which log entries were for which
// to-do, a note on a to-do (how it ended), what was taken off a day and why, and the to-dos that
// come round again. Items are known by the anchors parse.ts gives them (the id of their first
// piece of writing), which stay put while that writing does. One small file per account, in
// backups and the account export.

/** Something taken off a day's page with a word on why. */
export type Dropped = { anchor: string; kind: 'todo' | 'log'; text: string; note: string; at: number };

export type Kept = {
  ties: Record<string, { todo: string; date: DateKey }>;
  notes?: Record<string, { text: string; date: DateKey }>;
  dropped?: Record<string, Omit<Dropped, 'anchor'> & { date: DateKey }>;
  /** Log entries said to be a break, or said not to be one, whatever their words. */
  breaks?: Record<string, { on: boolean; date: DateKey }>;
  repeats?: Repeat[];
};

/** Of each kind; the oldest days go first past it. */
const MAX_KEPT = 20_000;
export const MAX_REPEATS = 100;
export const MAX_NOTE_CHARS = 500;
export const isAnchor = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}(\.\d{1,3})?$/.test(value);

function keptFile(userId: string) {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  return path.join(process.cwd(), '.data', 'worklog', `${userId}.json`);
}

const readKept = (userId: string) => readJson<Partial<Kept>>(keptFile(userId), {});
const change = <R>(userId: string, mutator: (file: Kept) => R) => updateJson<Kept, R>(keptFile(userId), { ties: {} }, mutator);

function trim(held: Record<string, { date: DateKey }>) {
  const keys = Object.keys(held);
  if (keys.length > MAX_KEPT) for (const key of keys.sort((a, b) => held[a].date.localeCompare(held[b].date)).slice(0, keys.length - MAX_KEPT)) delete held[key];
}

const ofDay = <T extends { date: DateKey }>(held: Record<string, T> | undefined, date: DateKey) => Object.entries(held ?? {}).filter(([, value]) => value?.date === date);

/** What's kept about a day: its ties (log entry to to-do), notes by to-do, and what was taken off it. */
export async function readKeptDay(userId: string, date: DateKey) {
  const file = await readKept(userId);
  return {
    ties: Object.fromEntries(ofDay(file.ties, date).map(([entry, tie]) => [entry, tie.todo])),
    notes: Object.fromEntries(ofDay(file.notes, date).map(([anchor, note]) => [anchor, note.text])),
    dropped: ofDay(file.dropped, date).map(([anchor, { kind, text, note, at }]): Dropped => ({ anchor, kind, text, note, at })).sort((a, b) => a.at - b.at),
    breaks: Object.fromEntries(ofDay(file.breaks, date).map(([anchor, held]) => [anchor, held.on])),
    /** Something that comes round again hasn't been written onto this day yet (if it's today). */
    due: (file.repeats ?? []).some((repeat) => isDue(repeat, date)),
  };
}

/** Tie a log entry to a to-do, or untie it (`todo` null). */
export async function setTie(userId: string, date: DateKey, entry: string, todo: string | null) {
  await change(userId, (file) => {
    file.ties = file.ties ?? {};
    if (todo) file.ties[entry] = { todo, date };
    else delete file.ties[entry];
    trim(file.ties);
  });
}

/** Say a log entry is a break (not time worked), or that it isn't. */
export async function setBreak(userId: string, date: DateKey, entry: string, on: boolean) {
  await change(userId, (file) => {
    file.breaks = file.breaks ?? {};
    file.breaks[entry] = { on, date };
    trim(file.breaks);
  });
}

const cleanNote = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_CHARS);

/** A note on a to-do, or (nothing in it) none. */
export async function setNote(userId: string, date: DateKey, anchor: string, text: string) {
  const note = cleanNote(text);
  await change(userId, (file) => {
    file.notes = file.notes ?? {};
    if (note) file.notes[anchor] = { text: note, date };
    else delete file.notes[anchor];
    trim(file.notes);
  });
}

/** Why something was taken off, kept with the day it was decided on; an empty note forgets it. */
export async function setDropped(userId: string, date: DateKey, { anchor, kind, text, note }: Omit<Dropped, 'at'>, now = Date.now()) {
  const why = cleanNote(note);
  await change(userId, (file) => {
    file.dropped = file.dropped ?? {};
    if (why) file.dropped[anchor] = { date: file.dropped[anchor]?.date ?? date, kind, text: cleanNote(text), note: why, at: file.dropped[anchor]?.at ?? now };
    else delete file.dropped[anchor];
    trim(file.dropped);
  });
}

// ── To-dos that come round again ─────────────────────────────────────────────

export const readRepeats = async (userId: string) => (await readKept(userId)).repeats ?? [];

/** Add one. Said again with another "how often", the one there changes rather than being doubled. */
export async function addRepeat(userId: string, { text, every, priority, last }: Pick<Repeat, 'text' | 'every' | 'priority' | 'last'>) {
  return change(userId, (file) => {
    const repeats = file.repeats = file.repeats ?? [];
    const held = repeats.find((repeat) => sameWords(repeat.text) === sameWords(text));
    if (held) {
      Object.assign(held, { text, every }, priority ? { priority } : {});
      return held;
    }
    if (repeats.length >= MAX_REPEATS) return null;
    const made: Repeat = { id: crypto.randomBytes(8).toString('hex'), text, every, ...(priority ? { priority } : {}), ...(last ? { last } : {}), createdAt: Date.now() };
    repeats.push(made);
    return made;
  });
}

export async function changeRepeat(userId: string, id: string, next: { text?: string; every?: Every; priority?: Priority; last?: DateKey }) {
  return change(userId, (file) => {
    const held = file.repeats?.find((repeat) => repeat.id === id);
    if (!held) return null;
    if (next.text) held.text = next.text;
    if (next.every) held.every = next.every;
    if (next.priority !== undefined) held.priority = next.priority;
    if (next.last && (!held.last || held.last < next.last)) held.last = next.last;
    return { ...held };
  });
}

export const removeRepeat = (userId: string, id: string) => change(userId, (file) => {
  const before = file.repeats?.length ?? 0;
  file.repeats = (file.repeats ?? []).filter((repeat) => repeat.id !== id);
  return file.repeats.length < before ? true : null;
});

/**
 * What's due on `date`, marked as put there in the same step, so two devices opening the day at
 * once don't both write it. `release` marks it as not put there after all.
 */
export async function claimDue(userId: string, date: DateKey) {
  if (!(await readRepeats(userId)).some((repeat) => isDue(repeat, date))) return { due: [] as Repeat[], release: async () => {} };
  const due = await change(userId, (file) => {
    const found = (file.repeats ?? []).filter((repeat) => isDue(repeat, date));
    const were = found.map((repeat) => ({ ...repeat }));
    for (const repeat of found) repeat.last = date;
    return were;
  });
  return {
    due,
    release: () => change(userId, (file) => {
      for (const was of due) {
        const held = file.repeats?.find((repeat) => repeat.id === was.id);
        if (held?.last !== date) continue;
        if (was.last) held.last = was.last;
        else delete held.last;
      }
    }),
  };
}
