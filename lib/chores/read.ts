import path from 'path';
import type { DateKey } from '@/lib/habits/dates';
import { readJson } from '@/lib/json-store';
import { emptyChoresData, normalizeChoresData } from './chores';

/** A household's chores, read only: nothing is made or moved. Apart from households.ts, which it would otherwise import in a circle. */
export async function choresOf(householdId: string, today: DateKey) {
  if (!/^[\w-]{1,64}$/.test(householdId)) throw new Error('Invalid household');
  return normalizeChoresData(await readJson(path.join(process.cwd(), '.data', 'chores', `${householdId}.json`), emptyChoresData()), today);
}

/** One household by its id, or null when it's gone. */
export async function householdById(id: string): Promise<{ id: string; members: string[] } | null> {
  const index = await readJson<{ households?: { id: string; members: string[] }[] }>(path.join(process.cwd(), '.data', 'chores', 'households.json'), {});
  return index.households?.find((h) => h.id === id && h.members.length > 0) ?? null;
}
