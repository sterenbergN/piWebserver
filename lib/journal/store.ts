import path from 'path';
import { readJson } from '@/lib/json-store';
import { ApiError } from '@/lib/workout/api';
import { emptyJournal, normalizeJournal } from './journal';

export function journalFile(userId: string) {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new ApiError(400, 'Invalid account');
  return path.join(process.cwd(), '.data', 'journal', `${userId}.json`);
}

/** The account's own journal. Nobody else's is ever read. */
export const readJournal = async (userId: string) => normalizeJournal(await readJson(journalFile(userId), emptyJournal()));
