import { hasChange, rememberChange, type SentChange } from '@/lib/offline/request';
import { applyChoreAction, countedAlready, type ChoreAction, type ChoreEntry, type ChoresData } from './chores';

/**
 * Make one change to a household's chores, once, as of the day it was made. `next` is what's
 * in `stored`, cleaned up, and is what gets saved. Returns the entry a tick is already
 * counted by, when someone else got to the chore first. Throws ChoreInputError for a change that isn't allowed.
 */
export function saveChoreChange(next: ChoresData, stored: object, action: ChoreAction, sent: SentChange, newId: () => string): ChoreEntry | null {
  const already = countedAlready(next, action);
  if (hasChange(stored, sent.id)) return already;
  applyChoreAction(next, action, sent.madeOn, newId);
  rememberChange(stored, sent.id);
  return already;
}
