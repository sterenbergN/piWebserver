import fs from 'fs/promises';
import path from 'path';
import { updateJson } from '@/lib/json-store';

// Files that work like passwords (the push keys, each device's push address, a
// calendar's private address): readable only by the account the site runs as. Backups
// and "Download my data" leave their folders out (see lib/backup.ts).

/** Like updateJson, in a folder and a file nobody else on the server can read. */
export async function updateSecretJson<T, R>(file: string, fallback: T, mutator: (data: T) => R | Promise<R>): Promise<R> {
  const dir = path.dirname(file);
  // The folder first, so the file is never readable by others, not even while it's being written.
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(dir, 0o700);
  const result = await updateJson(file, fallback, mutator);
  await fs.chmod(file, 0o600).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
  return result;
}
