import { hasChange, rememberChange, type SentChange } from '@/lib/offline/request';
import { applyHabitAction, normalizeHabitsData, type HabitAction, type HabitsData } from './habits';

/** Make one change to a stored habits file, once, as of the day it was made. Throws HabitInputError for one that isn't allowed. */
export function saveHabitChange(stored: HabitsData, action: HabitAction, sent: SentChange, newId: () => string): HabitsData {
  const next = normalizeHabitsData(stored, sent.today);
  if (hasChange(stored, sent.id)) return next;
  applyHabitAction(next, action, sent.madeOn, newId);
  Object.assign(stored, next);
  rememberChange(stored, sent.id);
  return next;
}
