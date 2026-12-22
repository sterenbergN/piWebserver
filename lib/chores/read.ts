import path from 'path';
import type { DateKey } from '@/lib/habits/dates';
import { readJson } from '@/lib/json-store';
import { emptyChoresData, normalizeChoresData } from './chores';

/** A household's chores, read only: nothing is made or moved. Apart from households.ts, which it would otherwise import in a circle. */
export async function choresOf(householdId: string, today: DateKey) {
  if (!/^[\w-]{1,64}$/.test(householdId)) throw new Error('Invalid household');
  return normalizeChoresData(await readJson(path.join(process.cwd(), '.data', 'chores', `${householdId}.json`), emptyChoresData()), today);
}
