import path from 'path';
import { readJson } from '@/lib/json-store';
import { ApiError } from '@/lib/workout/api';
import { emptyQuickNotes, normalizeQuickNotes } from './quick-notes';

export function quickNotesFile(userId: string) {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new ApiError(400, 'Invalid account');
  return path.join(process.cwd(), '.data', 'quick-notes', `${userId}.json`);
}

export const readQuickNotes = async (userId: string) => normalizeQuickNotes(await readJson(quickNotesFile(userId), emptyQuickNotes()));
