import fs from 'fs/promises';
import path from 'path';
import { readJson, writeJsonAtomic } from '@/lib/json-store';

// The site's push keys: the private one signs every message, and each phone only takes
// messages signed by the key it was turned on with. Made once, on the server, and never
// sent anywhere. New keys would mean every device has to be turned on again.

export type PushKeys = { publicKey: string; privateKey: string };

const keysFile = () => path.join(process.cwd(), '.data', 'push', 'keys.json');
const valid = (k: Partial<PushKeys> | null): k is PushKeys => !!k && /^[\w-]{80,100}$/.test(k.publicKey ?? '') && /^[\w-]{40,50}$/.test(k.privateKey ?? '');

export async function pushKeys(): Promise<PushKeys> {
  const file = keysFile();
  const saved = await readJson<PushKeys | null>(file, null);
  if (valid(saved)) return saved;
  const { generateVAPIDKeys } = await import('web-push');
  const made = generateVAPIDKeys();
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.chmod(path.dirname(file), 0o700);
  try {
    // Fails if the file is there: two pages opening at once must end up with the same keys.
    await fs.writeFile(file, JSON.stringify(made), { flag: 'wx', mode: 0o600 });
    return made;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const theirs = await readJson<PushKeys | null>(file, null).catch(() => null);
  if (valid(theirs)) return theirs;
  // There, but empty or half-written (the power went while it was being made).
  await writeJsonAtomic(file, made);
  await fs.chmod(file, 0o600);
  return made;
}

/** Who the messages say they're from: the site's address, never a person's email. */
export function pushSubject(siteUrl = process.env.SITE_URL): string {
  try {
    const url = new URL(siteUrl || '');
    if (url.protocol === 'https:' && url.hostname !== 'localhost') return url.origin;
  } catch { /* not set, or not an address */ }
  return 'https://noahstuf.com';
}
