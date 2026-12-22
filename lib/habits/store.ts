import { readJson } from '@/lib/json-store';
import { ApiError } from '@/lib/workout/api';
import type { DateKey } from './dates';
import { emptyHabitsData, normalizeHabitsData } from './habits';
import { habitsFileForUser } from './sync';

/** One account's habits, as /api/habits and Today's summary send them. */
export async function readHabits(userId: string, today: DateKey) {
  const file = habitsFileForUser(userId);
  if (!file) throw new ApiError(400, 'Invalid account');
  return normalizeHabitsData(await readJson(file, emptyHabitsData()), today);
}
