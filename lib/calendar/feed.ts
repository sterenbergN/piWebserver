import crypto from 'crypto';
import type { AgendaItem, AgendaKind } from '@/lib/agenda/agenda';
import { loadAgenda } from '@/lib/agenda/load';
import { localMoment, momentOf, readClock } from '@/lib/agenda/zone';
import { addDays, type DateKey } from '@/lib/habits/dates';
import type { CalendarChoices, CalendarPart } from './choices';
import { writeCalendar, type CalendarEvent } from './ics';

// One account's days as a calendar file: a rolling window, so old things drop off.

export const DAYS_BACK = 30;
export const DAYS_AHEAD = 120;
/** Habits come round every day: past a month ahead they'd only be noise. */
const HABIT_DAYS = 30;

const KINDS: Record<CalendarPart, AgendaKind[]> = { chores: ['chore'], meals: ['meal'], exams: ['exam', 'deadline'], wishlist: ['wishlist'], habits: ['habit'] };
const ICON: Partial<Record<AgendaKind, string>> = { chore: '🧹', meal: '🍳', exam: '📝', deadline: '📌', wishlist: '🎁' };

/** The same thing keeps the same id for good; the account is mixed in so two people's calendars side by side don't clash. */
const uidFor = (userId: string, id: string) => `${crypto.createHash('sha256').update(`${userId}\n${id}`).digest('hex').slice(0, 32)}@reminders`;

/** Agenda items as calendar events. Gift ideas kept for someone else never go in: calendars get shared. */
export function toEvents(items: AgendaItem[], { userId, today, timeZone, origin }: { userId: string; today: DateKey; timeZone: string; origin: string }): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const habits = new Map<DateKey, string[]>();
  for (const item of items) {
    if (item.private) continue;
    if (item.kind === 'habit') {
      if (item.day >= today && item.day <= addDays(today, HABIT_DAYS)) habits.set(item.day, [...(habits.get(item.day) ?? []), item.title]);
      continue;
    }
    // Only things that can be ticked off get a tick: an exam that's past isn't one she finished.
    const ticked = item.done && (item.kind === 'chore' || item.kind === 'meal');
    const minutes = item.allDay ? null : readClock(item.time);
    events.push({
      uid: uidFor(userId, item.id),
      title: [ticked ? '✓' : ICON[item.kind], item.title, item.who ? `(${item.who})` : ''].filter(Boolean).join(' '),
      day: item.day,
      ...(minutes === null ? {} : { start: momentOf(item.day, minutes, timeZone) }),
      ...(item.detail ? { description: item.detail } : {}),
      url: `${origin}${item.href}`,
    });
  }
  for (const [day, names] of habits) events.push({ uid: uidFor(userId, `habits:${day}`), title: `✅ ${names.join(', ')}`, day, url: `${origin}/habits` });
  return events.sort((a, b) => a.day.localeCompare(b.day));
}

/** The calendar file, or null when something it should hold couldn't be read: better an old copy than one with gaps. */
export async function buildFeed(userId: string, { include, timeZone, origin, now = new Date() }: { include: CalendarChoices; timeZone: string; origin: string; now?: Date }): Promise<string | null> {
  const today = localMoment(now, timeZone).day;
  const kinds = (Object.keys(KINDS) as CalendarPart[]).filter((p) => include[p]).flatMap((p) => KINDS[p]);
  const { items, failed } = await loadAgenda(userId, { from: addDays(today, -DAYS_BACK), to: addDays(today, DAYS_AHEAD), today, timeZone, kinds });
  if (failed.length) return null;
  return writeCalendar({ name: 'My days', events: toEvents(items, { userId, today, timeZone, origin }), now });
}
