// A reply still being written when you leave the page. The job keeps running on the site,
// so the page remembers its id (in this browser) and picks it up when you come back:
// still writing, ready to use, or gone. Finished jobs are kept on the site for 15 minutes.

import type { AiTask } from './tasks';

export type PendingJob = { id: string; at: number };

/** Long enough for the slowest reply plus the time the site keeps it. */
export const PENDING_MAX_AGE_MS = 20 * 60_000;

/** One per page and task, so a meal plan doesn't turn up in a recipe box. */
export const pendingKey = (task: AiTask, path: string) => `ai-pending:${task}:${path}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readPending(store: Store | null | undefined, key: string, now = Date.now()): PendingJob | null {
  try {
    const raw = store?.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingJob>;
    if (typeof value?.id !== 'string' || !value.id || typeof value.at !== 'number' || now - value.at > PENDING_MAX_AGE_MS || value.at > now + 60_000) {
      store?.removeItem(key);
      return null;
    }
    return { id: value.id, at: value.at };
  } catch {
    return null;
  }
}

export function savePending(store: Store | null | undefined, key: string, job: PendingJob) {
  try { store?.setItem(key, JSON.stringify(job)); } catch { /* private mode: it just won't be remembered */ }
}

export function clearPending(store: Store | null | undefined, key: string) {
  try { store?.removeItem(key); } catch { /* nothing to clear */ }
}
