// Days and times in a person's own time zone. The Pi's own clock zone is never used
// for anything a person sees: their phone says where they are.

import { type DateKey } from '@/lib/habits/dates';

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string) {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    formats.set(timeZone, format);
  }
  return format;
}

/** A named zone this server knows ("America/Chicago"). Offsets like "+02:00" don't know about daylight saving, so they don't count. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 60 || !/^[A-Za-z][\w+\-/]*$/.test(value)) return false;
  try {
    formatFor(value);
    return true;
  } catch {
    return false;
  }
}

export type LocalMoment = { day: DateKey; /** Minutes since midnight on the wall clock. */ minutes: number };

/** What the calendar and the clock on the wall say in `timeZone` at a moment. */
export function localMoment(at: number | Date, timeZone: string): LocalMoment {
  const part: Record<string, string> = {};
  for (const { type, value } of formatFor(timeZone).formatToParts(at)) part[type] = value;
  return { day: `${part.year}-${part.month}-${part.day}`, minutes: Number(part.hour) * 60 + Number(part.minute) };
}

/** 485 → "08:05". */
export const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "08:05" → 485; null for anything that isn't a time of day. */
export function readClock(value: unknown): number | null {
  const m = typeof value === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The moment the clock on the wall in `timeZone` says `minutes` past midnight on `day`. */
export function momentOf(day: DateKey, minutes: number, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  let at = wall;
  // Twice: the first guess can land on the other side of a clock change.
  for (let i = 0; i < 2; i++) {
    const there = localMoment(at, timeZone);
    const [ty, tm, td] = there.day.split('-').map(Number);
    at += wall - Date.UTC(ty, tm - 1, td, 0, there.minutes);
  }
  return new Date(at);
}
