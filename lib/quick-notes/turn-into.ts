import { addDays, dayOfWeek, localToday, type DateKey } from '@/lib/habits/dates';
import type { ChoreInput } from '@/lib/chores/chores';
import { spotId } from '@/lib/search-mine-kinds';
import type { BecameKind, QuickNote } from './quick-notes';

// What a quick note can be turned into, and how its words become one: a chore's due day
// from "tomorrow" or "Friday", one grocery item a line. Pure; the requests are in
// components/quick-notes/turnInto.ts.

export const TURNS: { kind: BecameKind; icon: string; label: string; /** "Now a chore". */ now: string }[] = [
  { kind: 'chore', icon: '🧹', label: 'Chore', now: 'a chore' },
  { kind: 'grocery', icon: '🛒', label: 'Grocery item', now: 'on the grocery list' },
  { kind: 'lookup', icon: '❓', label: 'Look up later', now: 'in your lookups' },
  { kind: 'worklog', icon: '🗂️', label: 'To-do for today', now: 'on today’s work log' },
  { kind: 'habit', icon: '✅', label: 'Habit…', now: 'a habit' },
];
export const turnOf = (kind: BecameKind) => TURNS.find((t) => t.kind === kind)!;

/** Where the thing a note became is opened. */
export function becamePath(kind: BecameKind, id: string): string {
  switch (kind) {
    case 'chore': return `/chores#${spotId(id)}`;
    case 'grocery': return '/recipes?view=list';
    case 'lookup': return `/skills?view=inquiries&lookup=${encodeURIComponent(id)}`;
    // A to-do is a line on a page, so its place is the day.
    case 'worklog': return `/worklog?date=${id}`;
    case 'habit': return `/habits#${spotId(id)}`;
  }
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// "sat" and "sun" are words of their own ("sat down", "sun cream"), so those days are only known by their full names.
const SHORT: Record<string, number> = { mon: 1, tue: 2, tues: 2, wed: 3, weds: 3, thu: 4, thur: 4, thurs: 4, fri: 5 };
const DAY = `(${[...DAY_NAMES, ...Object.keys(SHORT)].join('|')})`;
const dayNumber = (name: string) => SHORT[name] ?? DAY_NAMES.indexOf(name);
const COUNT: Record<string, number> = { a: 1, one: 1, two: 2, three: 3 };
const LEAD = '(?:(?:by|on|for|due|before)\\s+)?';
/** Whole words only, and not "tomorrow’s" or "Friday's". */
const said = (pattern: string) => new RegExp(`(?<![\\w'’-])${LEAD}${pattern}(?![\\w-]|['’]\\w)`, 'i');

const WHEN: { find: RegExp; day: (m: RegExpExecArray, written: DateKey) => { due: DateKey; weekly?: boolean } }[] = [
  { find: said(`every\\s+${DAY}`), day: (m, written) => ({ due: nextDay(written, dayNumber(m[1].toLowerCase()), true), weekly: true }) },
  { find: said('(?:the\\s+)?day after tomorrow'), day: (_m, written) => ({ due: addDays(written, 2) }) },
  { find: said('tomorrow'), day: (_m, written) => ({ due: addDays(written, 1) }) },
  { find: said('(?:today|tonight)'), day: (_m, written) => ({ due: written }) },
  { find: said('in\\s+(\\d{1,2}|a|one|two|three)\\s+(day|week)s?'), day: (m, written) => ({ due: addDays(written, (COUNT[m[1].toLowerCase()] ?? Number(m[1])) * (m[2].toLowerCase() === 'week' ? 7 : 1)) }) },
  {
    // "next Friday" is the one in next week, which starts on Monday; "Friday" is the one coming up.
    find: said(`next\\s+${DAY}`), day: (m, written) => {
      const monday = addDays(written, 7 - ((dayOfWeek(written) + 6) % 7));
      return { due: addDays(monday, (dayNumber(m[1].toLowerCase()) + 6) % 7) };
    },
  },
  { find: said(`(?<!last\\s)(?:this\\s+)?${DAY}`), day: (m, written) => ({ due: nextDay(written, dayNumber(m[1].toLowerCase())) }) },
];

/** The first such weekday after `from` (or on it, with `same`). */
function nextDay(from: DateKey, weekday: number, same = false): DateKey {
  const ahead = (weekday - dayOfWeek(from) + 7) % 7;
  return addDays(from, ahead || (same ? 0 : 7));
}

/**
 * The day a note names, counted from the day it was written ("tomorrow" jotted on Monday
 * is Tuesday, whenever it's read), and the words without it when it's at either end.
 */
export function dayNamed(text: string, written: DateKey): { due: DateKey; weekly: boolean; text: string } | null {
  for (const { find, day } of WHEN) {
    const m = find.exec(text);
    if (!m) continue;
    const { due, weekly = false } = day(m, written);
    const before = text.slice(0, m.index).trim();
    const after = text.slice(m.index + m[0].length).trim();
    // In the middle, the words round it need it: "ask if Friday still works".
    const rest = !/\w/.test(after) ? before.replace(/[\s,;:(–—-]+$/, '') : !/\w/.test(before) ? after.replace(/^[\s,;:.)–—-]+/, '') : text;
    return { due, weekly, text: rest.trim() || text };
  }
  return null;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** At most `max` letters, cut between words. */
function cut(text: string, max: number) {
  if (text.length <= max) return text;
  const short = text.slice(0, max - 1);
  const space = short.lastIndexOf(' ');
  return `${(space > max / 2 ? short.slice(0, space) : short).trimEnd()}…`;
}

const NAME = 60;

/** A chore from a note: its first line, due the day it names (today at the earliest), the rest kept in the chore's notes. */
export function choreFrom(note: Pick<QuickNote, 'text' | 'createdAt'>, today: DateKey): ChoreInput {
  const [first, ...rest] = note.text.trim().split('\n');
  const written = localToday(new Date(note.createdAt));
  const when = dayNamed(first, written) ?? dayNamed(rest.join('\n'), written);
  const words = capital((dayNamed(first, written)?.text ?? first).trim());
  const name = cut(words, NAME);
  // Weekly from a day long gone: the next one, not today.
  let due = when?.due ?? null;
  if (due && when!.weekly) while (due < today) due = addDays(due, 7);
  else if (due && due < today) due = today;
  return {
    name,
    due,
    notes: (name === words ? rest.join('\n').trim() : note.text.trim()).slice(0, 300),
    ...(when?.weekly ? { repeat: { every: 1, unit: 'week' }, fromDone: false } : {}),
  };
}

/** What goes on the grocery list: each line of the note, without "buy" or a bullet. */
export function groceriesFrom(text: string): string[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const items = lines.filter((l) => lines.length === 1 || !l.endsWith(':')).map((l) => {
    const bare = l.replace(/^(?:[-*•·]|\[[ x]?\])\s*/i, '').replace(/^(?:(?:need|remember) to\s+)?(?:buy|get|grab|pick up|need)\s+(?:some\s+)?/i, '').trim();
    return (bare || l).slice(0, 120);
  });
  return [...new Set(items)].slice(0, 20);
}

/** One line, for things that are one line. */
export const oneLine = (text: string, max: number) => cut(text.replace(/\s+/g, ' ').trim(), max);

/** "today", "tomorrow", "Fri, Jan 8": a chore's due day in the result. */
export function dueWords(due: DateKey, today: DateKey) {
  if (due === today) return 'today';
  if (due === addDays(today, 1)) return 'tomorrow';
  return new Date(`${due}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
