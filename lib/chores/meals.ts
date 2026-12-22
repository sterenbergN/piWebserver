// A dinner on the meal plan can have a chore ("Cook: tacos"), and the two are one
// job: ticking either ticks the other, undoing either undoes both, and a meal
// taken off the plan or moved takes its open chore along. This works out what a
// change to one means for the other; meal-sync.ts saves it. Every step says how
// things should end up, so doing it twice changes nothing.

import { addDays, isDateKey, type DateKey } from '../habits/dates';
import { applyKitchenAction, COOK_LOOK, mealDue, normalizeKitchen, PREP_LOOK, recipesFor, usedIn, type KitchenState } from '../recipes/kitchen';
import type { Recipe } from '../recipes/recipes';
import { applyChoreAction, DONE_WINDOW_DAYS, isChoreDone, isOpen, latestEntry, type ChoresData } from './chores';

/** What happened to a planned meal, waiting to reach its chore. */
export type MealChange = {
  id: string;
  /** The person's day it happened, and who did it. */
  date: DateKey;
  by: string | null;
  cooked?: boolean;
  gone?: true;
  /** On the plan again after being taken off. */
  back?: true;
  /** Where it moved to. */
  to?: { week: DateKey; day: number | null };
};

/** What happened to a meal's chore, waiting to reach the plan. */
export type MealTick = { week: DateKey; id: string; cooked: boolean };

const planned = (kitchen: KitchenState) =>
  new Map(Object.entries(kitchen.plans).flatMap(([week, entries]) => entries.map((e) => [e.id, { week, day: e.day, cooked: !!e.cooked }] as const)));

/** What changed on the plan between two saves. */
export function mealChanges(before: KitchenState, after: KitchenState, who: { by: string | null; date: DateKey }): MealChange[] {
  const [was, now] = [planned(before), planned(after)];
  const changes: MealChange[] = [];
  for (const [id, old] of was) {
    const entry = now.get(id);
    if (!entry) { changes.push({ id, ...who, gone: true }); continue; }
    const moved = entry.day !== old.day || entry.week !== old.week;
    if (!moved && entry.cooked === old.cooked) continue;
    changes.push({ id, ...who, ...(moved ? { to: { week: entry.week, day: entry.day } } : {}), ...(entry.cooked !== old.cooked ? { cooked: entry.cooked } : {}) });
  }
  for (const [id, entry] of now) if (!was.has(id)) changes.push({ id, ...who, back: true, to: { week: entry.week, day: entry.day } });
  return changes;
}

/** Bring the chores in line with what happened on the plan. Changes `data`; true if anything did. */
export function applyMealChanges(data: ChoresData, changes: MealChange[], today: DateKey, newId: () => string): boolean {
  let changed = false;
  for (const change of changes) {
    for (const chore of data.chores.filter((c) => c.meal?.id === change.id)) {
      if (change.gone && isOpen(chore)) {
        // Kept for now, so an Undo on the plan brings it back as it was.
        chore.archivedOn = today;
        changed = true;
      }
      if (change.back && !isOpen(chore) && !isChoreDone(data, chore)) {
        delete chore.archivedOn;
        changed = true;
      }
      if (change.to && isOpen(chore)) {
        const due = mealDue(change.to.week, change.to.day, change.date);
        const [from, look] = change.to.day === null ? [COOK_LOOK, PREP_LOOK] : [PREP_LOOK, COOK_LOOK];
        if (chore.due !== due || chore.name.startsWith(from.prefix)) {
          chore.due = due;
          chore.meal = { ...chore.meal!, week: change.to.week };
          // Only the name it was given: one typed since stays.
          if (chore.name.startsWith(from.prefix)) Object.assign(chore, { name: look.prefix + chore.name.slice(from.prefix.length), emoji: look.emoji, color: look.color });
          changed = true;
        }
      }
      if (change.cooked === true && isOpen(chore)) {
        const oldest = addDays(today, -DONE_WINDOW_DAYS);
        const date = change.date > today ? today : change.date < oldest ? oldest : change.date;
        applyChoreAction(data, { type: 'done', id: chore.id, date, by: change.by }, today, newId);
        changed = true;
      }
      if (change.cooked === false && isChoreDone(data, chore)) {
        applyChoreAction(data, { type: 'undo', entryId: latestEntry(data, chore.id)!.id }, today, newId);
        changed = true;
      }
    }
  }
  if (changed) {
    // Meals taken off the plan a while ago: nobody is going to undo that now.
    const old = addDays(today, -7);
    data.chores = data.chores.filter((c) => !(c.meal && c.archivedOn && c.archivedOn < old && !latestEntry(data, c.id)));
  }
  return changed;
}

/** Meals whose chore was done or undone between two saves. */
export function mealTicks(before: ChoresData, after: ChoresData): MealTick[] {
  const old = new Map(before.chores.map((c) => [c.id, c]));
  return after.chores.flatMap((chore) => {
    const was = old.get(chore.id);
    if (!chore.meal || !was) return [];
    const cooked = isChoreDone(after, chore);
    return cooked === isChoreDone(before, was) ? [] : [{ ...chore.meal, cooked }];
  });
}

/** Tick (or untick) the meals on the plan the way the planner itself does, shelf included. */
export function applyMealTicks(kitchen: KitchenState, ticks: MealTick[], recipes: Recipe[]): { kitchen: KitchenState; changed: boolean } {
  let next = kitchen;
  let changed = false;
  for (const { id, week: wasIn, cooked } of ticks) {
    // Weeks and ids come from a chore anyone in the household can edit: only ever a meal that's really there.
    const week = [wasIn, ...Object.keys(next.plans)].find((w) => isDateKey(w) && next.plans[w]?.some((e) => e.id === id));
    const entry = week && next.plans[week].find((e) => e.id === id);
    if (!week || !entry || !!entry.cooked === cooked) continue;
    const recipe = cooked ? recipesFor(recipes, next).find((r) => r.id === entry.recipeId) : undefined;
    next = applyKitchenAction(next, cooked
      ? { type: 'cook', id: `plan:${id}`, recipeId: entry.recipeId, title: recipe?.title, servings: entry.servings, used: recipe ? usedIn(recipe, entry.servings) : [], entry: { week, id } }
      : { type: 'cook-undo', id: `plan:${id}` });
    next = normalizeKitchen(applyKitchenAction(next, { type: 'plan-change', week, ids: [id], patch: { cooked } }));
    changed = true;
  }
  return { kitchen: next, changed };
}
