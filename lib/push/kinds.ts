// The kinds of notification, their switches and when each comes. Shared by the
// Reminders page and the server. Everything read from storage or a browser goes
// through `readSettings`, so a bad value is a default, never a crash.

import { clock, isTimeZone, readClock } from '@/lib/agenda/zone';

export const PUSH_KINDS = ['chores', 'exams', 'dinner', 'habits', 'streak', 'prices', 'replies', 'rest'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

type KindInfo = { icon: string; label: string; note: string; on: boolean; /** When it comes, on the person's own clock. None: it comes when it happens. */ at?: string };

/** Few are on to begin with: a phone that keeps buzzing gets switched off altogether. */
export const KIND_INFO: Record<PushKind, KindInfo> = {
  chores: { icon: '🧹', label: 'Chores due', note: 'What’s due today: yours, and the ones for anyone', on: true, at: '08:00' },
  exams: { icon: '📝', label: 'Exams and deadlines', note: 'Three days before, and the day before', on: true, at: '09:00' },
  dinner: { icon: '🍳', label: 'Tonight’s dinner', note: 'What’s on the meal plan today', on: false, at: '16:00' },
  habits: { icon: '✅', label: 'Habits left', note: 'How many are still to do today', on: false, at: '20:00' },
  streak: { icon: '🔥', label: 'Question streak', note: 'Only when you have a streak and haven’t answered yet', on: false, at: '20:30' },
  prices: { icon: '🏷️', label: 'Wishlist price drops', note: 'When something on your own list gets cheaper', on: false, at: '12:00' },
  replies: { icon: '💬', label: 'Replies to your feedback', note: 'When there’s an answer to something you sent in', on: true },
  rest: { icon: '⏱️', label: 'Rest timer', note: 'When your rest is up and your phone is locked or in another app', on: false },
};

export type KindSetting = { on: boolean; at?: string };
export type QuietHours = { on: boolean; from: string; to: string };
export type ReminderSettings = {
  /** Where they are, as their phone says. Nothing timed is sent until it's known. */
  timeZone: string | null;
  quiet: QuietHours;
  kinds: Record<PushKind, KindSetting>;
};

const readAt = (value: unknown, fallback: string) => {
  const minutes = readClock(value);
  return minutes === null ? fallback : clock(minutes);
};

export function readSettings(value: unknown): ReminderSettings {
  const raw = value && typeof value === 'object' ? (value as { timeZone?: unknown; quiet?: Partial<QuietHours>; kinds?: Record<string, Partial<KindSetting>> }) : {};
  const quiet = raw.quiet && typeof raw.quiet === 'object' ? raw.quiet : {};
  const kinds = raw.kinds && typeof raw.kinds === 'object' ? raw.kinds : {};
  return {
    timeZone: isTimeZone(raw.timeZone) ? raw.timeZone : null,
    quiet: { on: typeof quiet.on === 'boolean' ? quiet.on : true, from: readAt(quiet.from, '22:00'), to: readAt(quiet.to, '07:00') },
    kinds: Object.fromEntries(PUSH_KINDS.map((kind) => {
      const { on, at } = KIND_INFO[kind];
      const saved = kinds[kind];
      return [kind, { on: typeof saved?.on === 'boolean' ? saved.on : on, ...(at ? { at: readAt(saved?.at, at) } : {}) }];
    })) as Record<PushKind, KindSetting>,
  };
}

/** Settings with some changes from a browser on top: `{ kinds: { chores: { on: false } }, quiet: { from } }`. */
export function changeSettings(current: ReminderSettings, change: unknown): ReminderSettings {
  const c = change && typeof change === 'object' ? (change as { quiet?: object; kinds?: Record<string, object> }) : {};
  return readSettings({
    ...current,
    quiet: { ...current.quiet, ...(c.quiet && typeof c.quiet === 'object' ? c.quiet : {}) },
    kinds: Object.fromEntries(PUSH_KINDS.map((k) => [k, { ...current.kinds[k], ...(c.kinds?.[k] && typeof c.kinds[k] === 'object' ? c.kinds[k] : {}) }])),
  });
}

/** Whether a time of day falls in the quiet hours, which usually run past midnight. */
export function isQuiet(minutes: number, quiet: QuietHours): boolean {
  const from = readClock(quiet.from);
  const to = readClock(quiet.to);
  if (!quiet.on || from === null || to === null || from === to) return false;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

/** "iPhone", "Chrome on Windows": enough to tell your own devices apart. */
export function deviceName(userAgent: string, touchPoints = 0): string {
  if (/iPhone|iPod/.test(userAgent)) return 'iPhone';
  // An iPad says it's a Mac, but no Mac has a touch screen.
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'iPad';
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? 'Android phone' : 'Android tablet';
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  const system = /Windows/.test(userAgent) ? 'Windows' : /Macintosh/.test(userAgent) ? 'Mac' : /Linux|CrOS/.test(userAgent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}
