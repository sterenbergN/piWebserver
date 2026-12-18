import path from 'path';
import { readJson, updateJson } from '@/lib/json-store';

// Which log entries were for which to-do: the one thing about the work log that isn't on its
// pages, since there's no way to write it there that the reader could be trusted with. Kept by
// the anchors parse.ts gives each item (the id of its first piece of writing), which stay put
// while that writing does. One small file per account, in backups and the account export.

export type Ties = { ties: Record<string, { todo: string; date: string }> };

const MAX_TIES = 20_000;
export const isAnchor = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}(\.\d{1,3})?$/.test(value);

function tiesFile(userId: string) {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  return path.join(process.cwd(), '.data', 'worklog', `${userId}.json`);
}

/** A day's ties: log entry anchor to to-do anchor. */
export async function readTies(userId: string, date: string) {
  const file = await readJson<Partial<Ties>>(tiesFile(userId), {});
  const out: Record<string, string> = {};
  for (const [entry, tie] of Object.entries(file.ties ?? {})) if (tie?.date === date) out[entry] = tie.todo;
  return out;
}

/** Tie a log entry to a to-do, or untie it (`todo` null). */
export async function setTie(userId: string, date: string, entry: string, todo: string | null) {
  await updateJson<Ties>(tiesFile(userId), { ties: {} }, (file) => {
    file.ties = file.ties ?? {};
    if (todo) file.ties[entry] = { todo, date };
    else delete file.ties[entry];
    // Oldest days go first if it ever gets this big.
    const keys = Object.keys(file.ties);
    if (keys.length > MAX_TIES) {
      for (const key of keys.sort((a, b) => file.ties[a].date.localeCompare(file.ties[b].date)).slice(0, keys.length - MAX_TIES)) delete file.ties[key];
    }
  });
}
