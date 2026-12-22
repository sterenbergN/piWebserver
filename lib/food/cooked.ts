// "Log it to your food", offered when a recipe is marked cooked. Only for people
// who keep the food log, and once per cooked meal: the entry remembers what it
// was cooked from (`plan`), so a second tick, or a retry, never logs it twice.

import { addDays, type DateKey } from '../habits/dates';
import type { RecipeCategory } from '../recipes/recipes';
import { suggestedServings, type RecipeSummary } from './recipe-match';
import type { FoodUserData, LogEntry, Meal } from './types';

/** Logged something this recently: they use the food log. */
const ACTIVE_DAYS = 60;

export type CookedOffer = {
  recipe: RecipeSummary;
  meal: Meal;
  /** One person's likely share of what was cooked. */
  share: number;
  /** What's logged from this meal already. */
  logged: { date: DateKey; id: string; servings: number; meal: Meal } | null;
};

/** The entry logged from this planned meal (or this one cook), whatever day it went on. */
export function loggedFrom(data: Pick<FoodUserData, 'days'>, plan: string | undefined): { date: DateKey; entry: LogEntry } | null {
  if (!plan) return null;
  for (const [date, entries] of Object.entries(data.days)) {
    const entry = entries.find((e) => e.plan === plan);
    if (entry) return { date, entry };
  }
  return null;
}

const MEAL_OF: Partial<Record<RecipeCategory, Meal>> = { breakfast: 'breakfast', lunch: 'lunch', dessert: 'snack', drink: 'snack' };

export function cookedOffer(data: FoodUserData, recipe: RecipeSummary, cook: { plan?: string; date: DateKey; servings?: number; householdSize: number }): CookedOffer | null {
  const since = addDays(cook.date, -ACTIVE_DAYS);
  if (!Object.entries(data.days).some(([day, entries]) => day >= since && entries.length)) return null;
  const found = loggedFrom(data, cook.plan);
  return {
    recipe,
    meal: MEAL_OF[recipe.category as RecipeCategory] ?? 'dinner',
    share: suggestedServings(cook.servings, cook.householdSize),
    logged: found ? { date: found.date, id: found.entry.id, servings: found.entry.amount, meal: found.entry.meal } : null,
  };
}

/** The day a planned meal was eaten: its own day, or today when that's still to come or it's meal prep. */
export function eatenOn(week: DateKey, day: number | null, today: DateKey): DateKey {
  const date = day === null ? today : addDays(week, day);
  return date > today ? today : date;
}
