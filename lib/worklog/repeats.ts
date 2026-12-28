import type { DateKey } from '@/lib/habits/dates';
import { dayOfWeek } from '@/lib/habits/dates';
import type { Priority } from './parse';

// To-dos that come round again: every day, on work days, once a month, or whenever there's time.
// The first three are written onto the day's page by themselves the first time the work log is
// opened on a day they're due; the last wait in a list until they're put on a day. Once written
// they're ordinary to-dos on that page. Kept in the account's work log file (kept.ts).

export const EVERY = {
  daily: { label: 'Every day', heading: 'Every day' },
  weekdays: { label: 'Mon to Fri', heading: 'Monday to Friday' },
  monthly: { label: 'Every month', heading: 'Every month' },
  whenever: { label: 'When there’s time', heading: 'When there’s time' },
} as const;
export type Every = keyof typeof EVERY;
export const isEvery = (value: unknown): value is Every => typeof value === 'string' && Object.hasOwn(EVERY, value);

export type Repeat = {
  id: string;
  text: string;
  every: Every;
  priority?: Priority;
  /** The last day it was put on. Taking it off that day doesn't bring it back until it's next due. */
  last?: DateKey;
  createdAt: number;
};

/** One as the page shows it: a monthly one says when it was done this month. */
export type RepeatNow = Repeat & { doneOn?: DateKey };

/** Whether it should be written onto `date`, that being today. */
export function isDue({ every, last }: Pick<Repeat, 'every' | 'last'>, date: DateKey) {
  if (every === 'whenever') return false;
  if (every === 'monthly') return !last || last.slice(0, 7) < date.slice(0, 7);
  if (every === 'weekdays' && (dayOfWeek(date) === 0 || dayOfWeek(date) === 6)) return false;
  return !last || last < date;
}

/**
 * What to offer putting on the day shown: everything for when there's time, and this month's
 * that aren't done yet, less what's already on the day (`onDay`, as `sameWords` has them).
 */
export const upNext = (repeats: RepeatNow[], onDay: Set<string>, words: (text: string) => string) =>
  repeats.filter((repeat) => (repeat.every === 'whenever' || (repeat.every === 'monthly' && !repeat.doneOn)) && !onDay.has(words(repeat.text)));
