import { readJson } from '@/lib/json-store';
import { describeHousehold, householdFor } from '@/lib/chores/households';
import { settleMeals } from '@/lib/chores/meal-sync';
import type { DateKey } from '@/lib/habits/dates';
import { normalizeKitchen, type KitchenState } from './kitchen';
import { foldKitchen, householdKitchenFile, personalKitchenFile } from './kitchen-store';

/** Where the account's household keeps its kitchen. One from before they were shared moves in the first time it's opened. */
export async function openHouseholdKitchen(userId: string) {
  const household = await householdFor(userId);
  const file = householdKitchenFile(household.id);
  await foldKitchen(personalKitchenFile(userId), file);
  return { file, userId, household };
}

/** The household's kitchen, as /api/recipes/kitchen and Today's summary send it. Null when nothing's been saved. */
export async function readKitchen(userId: string, today: DateKey) {
  const { file, household } = await openHouseholdKitchen(userId);
  await settleMeals(household, today);
  const stored = await readJson<KitchenState | null>(file, null);
  return { kitchen: stored ? normalizeKitchen(stored) : null, household: await describeHousehold(household, userId) };
}
