// Every meal a household is known to have cooked. The kitchen forgets: it keeps 26 weeks
// of plans and its last 60 cooks. So once a meal is old enough that nobody will untick it,
// a line about it goes in a diary of its own, and a year (or a garden) can still be counted.

import type { ChoresData } from '@/lib/chores/chores';
import { addDays, isDateKey, type DateKey } from '@/lib/habits/dates';
import type { KitchenState } from './kitchen';

export type CookedMeal = { on: DateKey; recipeId?: string; title?: string };
export type CookedMeals = Record<string, CookedMeal>;
export type CookedDiary = { version: 1; meals: CookedMeals };

export const emptyDiary = (): CookedDiary => ({ version: 1, meals: {} });

/** A meal can be unticked for a while; after this it goes in the diary for good. */
export const SETTLED_DAYS = 28;

/** What the kitchen and the chores say was cooked. A meal on the plan, its cook and its chore are one meal. */
export function cookedNow(kitchen: Pick<KitchenState, 'plans' | 'log'>, chores: Pick<ChoresData, 'chores' | 'log'> | null, today: DateKey): CookedMeals {
  const meals: CookedMeals = {};
  const unticked = new Set<string>();
  const note = (key: string, meal: CookedMeal) => { meals[key] = { ...meals[key], ...meal }; };
  for (const [week, entries] of Object.entries(kitchen.plans)) for (const entry of entries) {
    if (!entry.cooked) { unticked.add(`plan-${entry.id}`); continue; }
    const day = addDays(week, entry.day ?? 0);
    note(`plan-${entry.id}`, { on: day > today ? today : day, recipeId: entry.recipeId });
  }
  const mealOf = new Map((chores?.chores ?? []).flatMap((c) => (c.meal ? [[c.id, c.meal.id] as const] : [])));
  for (const done of chores?.log ?? []) {
    const meal = mealOf.get(done.choreId);
    if (meal && !done.skipped && !unticked.has(`plan-${meal}`)) note(`plan-${meal}`, { on: done.date });
  }
  // Last, since the cook itself knows the day best.
  for (const cook of kitchen.log) {
    if (cook.kind !== 'cook') continue;
    const key = cook.entry ? `plan-${cook.entry.id}` : `cook-${cook.id}`;
    if (unticked.has(key)) continue;
    note(key, { on: cook.at, ...(cook.recipeId ? { recipeId: cook.recipeId } : {}), ...(cook.title ? { title: cook.title } : {}) });
  }
  return meals;
}

/** What belongs in the diary now and isn't there yet. */
export function toSettle(diary: CookedMeals, now: CookedMeals, today: DateKey): CookedMeals {
  const before = addDays(today, -SETTLED_DAYS);
  return Object.fromEntries(Object.entries(now).filter(([key, meal]) => meal.on < before && !diary[key]));
}

/** The diary as read from the drive: a damaged line costs itself. */
export function cleanDiary(raw: unknown): CookedMeals {
  const meals = raw && typeof raw === 'object' ? (raw as { meals?: unknown }).meals : null;
  if (!meals || typeof meals !== 'object') return {};
  return Object.fromEntries(Object.entries(meals as Record<string, Partial<CookedMeal> | null>).flatMap(([key, m]) => (m && isDateKey(m.on)
    ? [[key, { on: m.on, ...(typeof m.recipeId === 'string' ? { recipeId: m.recipeId } : {}), ...(typeof m.title === 'string' ? { title: m.title } : {}) }]] : [])));
}
