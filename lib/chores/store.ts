import { readJson } from '@/lib/json-store';
import type { DateKey } from '@/lib/habits/dates';
import { emptyChoresData, normalizeChoresData } from './chores';
import { choresFile, describeHousehold, householdFor } from './households';
import { settleMeals } from './meal-sync';

/** The account's household chores, as /api/chores and Today's summary send them. */
export async function readChores(userId: string, today: DateKey) {
  const household = await householdFor(userId);
  await settleMeals(household, today);
  const data = normalizeChoresData(await readJson(choresFile(household.id), emptyChoresData()), today);
  return { data, household: await describeHousehold(household, userId) };
}
