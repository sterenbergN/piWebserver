import path from 'path';
import { readJson, updateJson, withLock } from '@/lib/json-store';
import type { DateKey } from '@/lib/habits/dates';
import { emptyKitchen, normalizeKitchen, type KitchenState } from '@/lib/recipes/kitchen';
import { householdKitchenFile } from '@/lib/recipes/kitchen-store';
import { normalizeRecipesData, type RecipesData } from '@/lib/recipes/recipes';
import { generateId } from '@/lib/workout/data';
import { emptyChoresData, normalizeChoresData, type ChoresData } from './chores';
import { choresFile, type Household } from './households';
import { applyMealChanges, applyMealTicks, mealChanges, mealTicks, type MealChange, type MealTick } from './meals';

// Saving a household's meal plan and its chores so a meal and its chore stay in step.
//
// They're two files, and a restart between the two writes mustn't leave one
// behind. So a change is saved together with a note of what it means for the
// other file (`mealsWaiting`, which never leaves the server); then the other file is
// changed, then the note is cleared. Whatever is still waiting is finished first
// the next time either is read or changed.
//
// Locks: one per household around all of it, and inside it only ever one file's
// lock at a time, so the two pages can't end up waiting on each other.

const MAX_WAITING = 200;
type Waiting<T> = { mealsWaiting?: T[] };
type KitchenFile = KitchenState & Waiting<MealChange>;
type ChoresFile = ChoresData & Waiting<MealTick>;
type Homes = Pick<Household, 'id' | 'members'>;

const together = <R>(household: Homes, run: () => Promise<R>) => withLock(`${choresFile(household.id)}#meals`, run);
const waitingIn = <T>(stored: Waiting<T> | null): T[] => (Array.isArray(stored?.mealsWaiting) ? stored.mealsWaiting : []);
const keepWaiting = <T>(stored: Waiting<T>, more: T[]) => { if (more.length) stored.mealsWaiting = [...waitingIn(stored), ...more].slice(-MAX_WAITING); };

const clearWaiting = (file: string) => updateJson<Waiting<unknown>, boolean>(file, {}, (stored) => {
  if (!stored.mealsWaiting) return false;
  delete stored.mealsWaiting;
  return true;
});

/** The recipes the household can see, to know what cooking one uses. */
async function recipesOf(household: Homes) {
  const file = path.join(process.cwd(), '.data', 'recipes', 'recipes.json');
  return normalizeRecipesData(await readJson<RecipesData | null>(file, null)).recipes.filter((r) => !r.private || (!!r.ownerId && household.members.includes(r.ownerId)));
}

/** Finish anything waiting, in either direction. Holds the household's lock already. True if the other list changed. */
async function finish(household: Homes, today: DateKey): Promise<boolean> {
  const [kitchen, chores] = [householdKitchenFile(household.id), choresFile(household.id)];
  let changed = false;
  const changes = waitingIn(await readJson<KitchenFile | null>(kitchen, null));
  if (changes.length) {
    changed = await updateJson<ChoresFile, boolean>(chores, emptyChoresData(), (stored) => {
      const next = normalizeChoresData(stored, today);
      if (!applyMealChanges(next, changes, today, generateId)) return false;
      Object.assign(stored, next);
      return true;
    });
    await clearWaiting(kitchen);
  }
  const ticks = waitingIn(await readJson<ChoresFile | null>(chores, null));
  if (ticks.length) {
    const recipes = await recipesOf(household).catch(() => []);
    changed = await updateJson<KitchenFile, boolean>(kitchen, emptyKitchen(), (stored) => {
      const out = applyMealTicks(normalizeKitchen(stored), ticks, recipes);
      if (out.changed) Object.assign(stored, out.kitchen);
      return out.changed;
    }) || changed;
    await clearWaiting(chores);
  }
  return changed;
}

/** Best effort: the save it goes with has happened, and what's waiting is tried again next time. */
const tryFinish = (household: Homes, today: DateKey) => finish(household, today).catch((error) => {
  console.error('Keeping meals and chores in step failed:', error);
  return false;
});

/** Before reading either: finish what a restart left waiting, if anything. */
export async function settleMeals(household: Homes, today: DateKey) {
  const files = [householdKitchenFile(household.id), choresFile(household.id)];
  const stored = await Promise.all(files.map((f) => readJson<Waiting<unknown> | null>(f, null).catch(() => null)));
  if (stored.some((s) => waitingIn(s).length)) await together(household, () => tryFinish(household, today));
}

/** Change the household's kitchen, and its chores for any meal that changed. `linked`: the chores changed too. */
export function changeKitchen(household: Homes, who: { by: string | null; date: DateKey }, change: (kitchen: KitchenState) => KitchenState) {
  return together(household, async () => {
    await tryFinish(household, who.date);
    // Most meals have no chore; those need nothing remembered. If the chores can't be read, remember them all.
    const withChore = await readJson<ChoresData | null>(choresFile(household.id), null)
      .then((data) => new Set((data?.chores ?? []).flatMap((c) => (c?.meal ? [c.meal.id] : []))), () => null);
    let waiting = false;
    const kitchen = await updateJson<KitchenFile, KitchenState>(householdKitchenFile(household.id), emptyKitchen(), (stored) => {
      const before = normalizeKitchen(stored);
      const next = change(before);
      const changes = mealChanges(before, next, who).filter((c) => !withChore || withChore.has(c.id));
      Object.assign(stored, next);
      keepWaiting(stored, changes);
      waiting = changes.length > 0;
      return next;
    });
    return { kitchen, linked: waiting && await tryFinish(household, who.date) };
  });
}

/**
 * Change the household's chores, and the plan for any meal's chore done or undone. `linked`: the plan changed too.
 * `change` gets the chores, and the file as stored for what's kept beside them.
 */
export function changeChores(household: Homes, today: DateKey, change: (chores: ChoresData, stored: object) => void) {
  return together(household, async () => {
    await tryFinish(household, today);
    let waiting = false;
    const data = await updateJson<ChoresFile, ChoresData>(choresFile(household.id), emptyChoresData(), (stored) => {
      const next = normalizeChoresData(stored, today);
      const before = structuredClone(next);
      change(next, stored);
      const ticks = mealTicks(before, next);
      Object.assign(stored, next);
      keepWaiting(stored, ticks);
      waiting = ticks.length > 0;
      return next;
    });
    return { data, linked: waiting && await tryFinish(household, today) };
  });
}
