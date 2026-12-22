// What each notification says. Pure. These show on a locked phone, where anyone can
// read them, so habits are only counted, replies aren't quoted, and nothing from the
// journal or notes is ever in one. Null means there's nothing to say, and nothing is sent.

import { openToday, type AgendaItem } from '@/lib/agenda/agenda';
import { addDays, daysBetween, type DateKey } from '@/lib/habits/dates';
import type { PushMessage } from './send';
import type { PriceDrop } from './store';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Vacuum, Bins and 3 more". */
function listed(names: string[], show = 4) {
  if (names.length <= show) return names.join(', ');
  return `${names.slice(0, show - 1).join(', ')} and ${names.length - show + 1} more`;
}

/** What the number on the app's icon counts: things to tick off today. */
const BADGE_KINDS = new Set(['chore', 'habit', 'study', 'deadline']);
export const badgeCount = (items: AgendaItem[], today: DateKey) => openToday(items, today).filter((i) => BADGE_KINDS.has(i.kind)).length;

export function choresMessage(items: AgendaItem[], today: DateKey): PushMessage | null {
  const due = openToday(items, today).filter((i) => i.kind === 'chore');
  if (!due.length) return null;
  const names = due.map((i) => {
    const late = daysBetween(i.day, today);
    return late > 0 ? `${i.title} (${plural(late, 'day')} late)` : i.title;
  });
  return { title: `${plural(due.length, 'chore')} for today`, body: listed(names), url: '/chores', tag: 'chores' };
}

/** Days ahead that exams and deadlines are announced. */
export const EXAM_NOTICE = [1, 3];

export function examsMessage(items: AgendaItem[], today: DateKey): PushMessage | null {
  const coming = EXAM_NOTICE.flatMap((days) => items
    .filter((i) => (i.kind === 'exam' || i.kind === 'deadline') && !i.done && i.day === addDays(today, days))
    .map((i) => ({ title: i.title, detail: i.detail, when: days === 1 ? 'tomorrow' : `in ${days} days` })));
  if (!coming.length) return null;
  if (coming.length === 1) {
    const [{ title, detail, when }] = coming;
    return { title: `${title}: ${when}`, body: detail || 'Open your plan to see what’s left.', url: '/study/plan', tag: 'exams' };
  }
  return { title: `${coming.length} dates coming up`, body: listed(coming.map((c) => `${c.title} ${c.when}`)), url: '/study/plan', tag: 'exams' };
}

export function dinnerMessage(items: AgendaItem[], today: DateKey): PushMessage | null {
  const meals = items.filter((i) => i.kind === 'meal' && !i.done && i.day === today).map((i) => i.title);
  if (!meals.length) return null;
  return { title: 'On the menu today', body: listed(meals), url: '/recipes?view=week', tag: 'dinner' };
}

export function habitsMessage(items: AgendaItem[], today: DateKey): PushMessage | null {
  const left = items.filter((i) => i.kind === 'habit' && !i.done && i.day === today).length;
  if (!left) return null;
  return { title: `${plural(left, 'habit')} left today`, body: 'There’s still time to tick them off.', url: '/habits', tag: 'habits' };
}

export function streakMessage(streak: { current: number; doneToday: boolean }, hasQuestion: boolean): PushMessage | null {
  if (!hasQuestion || streak.doneToday || streak.current < 1) return null;
  return { title: `Keep your ${streak.current}-day streak`, body: 'Today’s question is waiting.', url: '/daily', tag: 'streak' };
}

const money = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(amount);
  } catch {
    return amount.toFixed(2);
  }
};

export function pricesMessage(drops: PriceDrop[]): PushMessage | null {
  if (!drops.length) return null;
  const said = drops.map((d) => `${d.title}: ${money(d.from, d.currency)} → ${money(d.to, d.currency)}`);
  return { title: drops.length === 1 ? 'Price drop on your wishlist' : `${drops.length} price drops on your wishlist`, body: listed(said, 3), url: '/wishlist', tag: 'prices' };
}

export const repliesMessage = (count: number): PushMessage => ({
  title: count === 1 ? 'News on your feedback' : `News on ${count} of your feedback tickets`,
  body: 'Open the site and tap Feedback to read it.',
  url: '/today',
  tag: 'replies',
});

export const restMessage = (): PushMessage => ({ title: 'Rest’s up', body: 'Time for your next set.', url: '/workout/active', tag: 'rest' });
export const testMessage = (): PushMessage => ({ title: 'It works', body: 'This device gets your reminders.', url: '/reminders', tag: 'test' });
