import type { DateKey } from '@/lib/habits/dates';
import { STALE_MS } from './calendar';
import { readPlan, readProgress, readTests } from './store';
import { dueMisses } from './study';

/** The planner as the browser gets it: the plan, and what's needed to work out the plate. */
export async function planAnswer(userId: string, today: DateKey) {
  const [plan, progress, tests] = await Promise.all([readPlan(userId), readProgress(userId), readTests(userId)]);
  const fetched = plan.calendar.lastFetchedAt ? Date.parse(plan.calendar.lastFetchedAt) : 0;
  return {
    plan,
    reviewsDue: dueMisses(progress, today).length,
    reviewedToday: progress.reviewDays.includes(today),
    tests: tests.tests.map((t) => ({ id: t.id, title: t.title, course: t.course })),
    calendarStale: plan.calendar.connected && plan.calendar.source === 'url' && Date.now() - fetched > STALE_MS,
  };
}
