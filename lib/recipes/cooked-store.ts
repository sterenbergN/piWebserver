import fs from 'fs/promises';
import path from 'path';
import { choresOf } from '@/lib/chores/read';
import type { DateKey } from '@/lib/habits/dates';
import { readJson, updateJson } from '@/lib/json-store';
import { cleanDiary, cookedNow, emptyDiary, toSettle, type CookedDiary, type CookedMeal } from './cooked';
import { normalizeKitchen } from './kitchen';
import { householdKitchenFile, personalKitchenFile } from './kitchen-store';

/** The household's diary of cooked meals (see cooked.ts): .data/recipes/cooked/<household>.json */
export function cookedFile(householdId: string) {
  if (!/^[\w-]{1,64}$/.test(householdId)) throw new Error('Invalid household');
  return path.join(process.cwd(), '.data', 'recipes', 'cooked', `${householdId}.json`);
}

/** Every meal the household has cooked, oldest first. Puts the settled ones in the diary on the way. */
export async function loadCooked(who: { householdId: string | null; userId: string }, today: DateKey): Promise<CookedMeal[]> {
  const { householdId, userId } = who;
  // A kitchen from before they were shared stays in the personal file until it's next opened.
  const stored = (householdId ? await readJson<unknown>(householdKitchenFile(householdId), null) : null) ?? await readJson<unknown>(personalKitchenFile(userId), null);
  const now = cookedNow(normalizeKitchen(stored, today), householdId ? await choresOf(householdId, today) : null, today);
  let diary = householdId ? cleanDiary(await readJson<unknown>(cookedFile(householdId), null)) : {};
  if (householdId && Object.keys(toSettle(diary, now, today)).length) {
    await updateJson<CookedDiary, void>(cookedFile(householdId), emptyDiary(), (file) => {
      const kept = cleanDiary(file);
      Object.assign(file, { version: 1, meals: { ...kept, ...toSettle(kept, now, today) } });
      diary = file.meals;
    });
  }
  return Object.values({ ...diary, ...now }).sort((a, b) => a.on.localeCompare(b.on));
}

/** Someone who lived alone joined another household: what they cooked comes along, as their kitchen does. */
export async function foldCooked(from: string, into: string) {
  const moving = cleanDiary(await readJson<unknown>(cookedFile(from), null));
  if (Object.keys(moving).length) {
    await updateJson<CookedDiary, void>(cookedFile(into), emptyDiary(), (file) => { file.meals = { ...moving, ...cleanDiary(file) }; });
  }
  await removeCooked(from);
}

export const removeCooked = (householdId: string) => fs.rm(cookedFile(householdId), { force: true });
