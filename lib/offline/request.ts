import { addDays, isDateKey, type DateKey } from '@/lib/habits/dates';
import { ApiError } from '@/lib/workout/api';

// The server's side of changes kept on a device until there was a connection
// (lib/offline/outbox.ts). Each comes with an id made on the device, the account it was
// made in and the day it was made on, and can arrive days late or twice.

/** How late a change can arrive and still count for the day it was made. */
const LATE_DAYS = 90;
/** Ids kept per file. A device sends one change at a time, so a repeat is always of a recent one. */
const KEEP_IDS = 400;

const serverDay = () => new Date().toISOString().slice(0, 10);

/** The person's own day as their browser reports it, if it's within a day of the server's. */
export function userToday(value: unknown): DateKey {
  const day = serverDay();
  return isDateKey(value) && value >= addDays(day, -1) && value <= addDays(day, 1) ? value : day;
}

export type SentChange = {
  /** Today, for reading the file. Reading it as of an earlier day would drop everything logged since. */
  today: DateKey;
  /** The day the change was made, for applying it. */
  madeOn: DateKey;
  /** The device's id for it; undefined from pages that send straight away. */
  id?: string;
};

/**
 * Who and when a change is from. One made in another account is turned away as "not signed in",
 * so the device keeps it: a page left open while someone else signed in must not write to theirs.
 */
export function sentChange(body: Record<string, unknown>, userId: string): SentChange {
  if (body.account !== undefined && body.account !== userId) throw new ApiError(401, 'That was made in another account');
  const today = userToday(body.today);
  const id = typeof body.change === 'string' && /^[\w-]{8,64}$/.test(body.change) ? body.change : undefined;
  const madeOn = id && isDateKey(body.madeOn) && body.madeOn >= addDays(serverDay(), -LATE_DAYS) && body.madeOn <= addDays(serverDay(), 1) ? body.madeOn : today;
  return { today, madeOn, ...(id ? { id } : {}) };
}

type Remembers = { recentChanges?: unknown };

const idsIn = (stored: Remembers): string[] => (Array.isArray(stored.recentChanges) ? stored.recentChanges.filter((id): id is string => typeof id === 'string') : []);

/** Already in this file: its answer was lost on the way back and the device sent it again. */
export const hasChange = (stored: object, id: string | undefined) => !!id && idsIn(stored).includes(id);

/** Written with the change itself, in the same save, so the two can't come apart. */
export function rememberChange(stored: object, id: string | undefined) {
  if (id) (stored as Remembers).recentChanges = [...idsIn(stored), id].slice(-KEEP_IDS);
}
