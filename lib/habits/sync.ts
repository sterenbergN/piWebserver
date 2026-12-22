import fs from 'fs/promises';
import path from 'path';
import { updateJson } from '@/lib/json-store';
import { addDays, dayAtOffset, isDateKey, type DateKey } from './dates';
import { EDIT_WINDOW_DAYS, emptyHabitsData, isActive, normalizeHabitsData, type HabitLink, type HabitsData } from './habits';

export function habitsFileForUser(userId: string, baseDir = process.cwd()): string | null {
  if (!/^[\w-]{1,64}$/.test(userId)) return null;
  return path.join(baseDir, '.data', 'habits', `${userId}.json`);
}

type Options = { /** The person's own day, when the request says. */ today?: DateKey; baseDir?: string };

/**
 * Tick the habits linked to something that has just been saved, on the day (the
 * person's own, not the Pi's) it belongs to. Called after the save it follows, so
 * it never throws: a failure is logged, and useHabits catches up within a week.
 *
 * It only ever adds ticks, and never makes a habits file for someone who has none.
 * A day more than a week old (a round or workout sent late) counts only for a
 * habit that was already there then, so old records don't fill in days before it.
 */
export async function tickLinkedHabits(userId: string, link: HabitLink, dates: DateKey | null | (DateKey | null)[], options: Options = {}): Promise<boolean> {
  // The latest day it can be anywhere. Loading with an earlier one would drop the ticks after it.
  const latest = addDays(new Date().toISOString().slice(0, 10), 1);
  const today = options.today && options.today < latest ? options.today : latest;
  const days = [...new Set([dates].flat())].filter((d): d is DateKey => isDateKey(d) && d <= today);
  const file = habitsFileForUser(userId, options.baseDir);
  if (!file || !days.length) return false;

  try {
    try {
      await fs.access(file);
    } catch {
      return false;
    }
    return await updateJson<HabitsData, boolean>(file, emptyHabitsData(), (stored) => {
      const data = normalizeHabitsData(stored, latest);
      const recent = addDays(today, -EDIT_WINDOW_DAYS);
      let changed = false;
      for (const habit of data.habits) {
        if (!isActive(habit) || habit.link !== link) continue;
        for (const day of days) {
          if (data.log[day]?.[habit.id] || (day < recent && day < habit.createdOn)) continue;
          (data.log[day] ??= {})[habit.id] = 1;
          changed = true;
        }
      }
      if (changed) Object.assign(stored, data);
      return changed;
    });
  } catch (error) {
    console.error(`Ticking ${link} habits failed:`, error);
    return false;
  }
}

/** Today where the person is, from the browser's `getTimezoneOffset()`. Undefined when it didn't say. */
export const todayAtOffset = (tzOffset: unknown): DateKey | undefined =>
  (typeof tzOffset === 'number' ? dayAtOffset(Date.now(), tzOffset) ?? undefined : undefined);
