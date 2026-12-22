import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { isTimeZone } from '@/lib/agenda/zone';
import { readJson, withLock } from '@/lib/json-store';
import { updateSecretJson } from '@/lib/push/secret-file';

// The key to a household's wall screen, one file per household in .data/wall. A spare
// tablet has no account, so the long random key in its link is all there is between the
// internet and the household's dinner plans. Like a calendar address, it's replaced on
// request and left out of backups: an old one could bring back a link that was turned off.

export const WALL_FOLDER = '.data/wall/';
export type WallLink = { token: string | null; timeZone: string; createdAt?: string };

const dir = () => path.join(process.cwd(), '.data', 'wall');
const TOKEN = /^[\w-]{43}$/;
const wallFile = (householdId: string) => {
  if (!/^[\w-]{1,64}$/.test(householdId)) throw new Error('Invalid household');
  return path.join(dir(), `${householdId}.json`);
};

const clean = (raw: unknown): WallLink => {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    token: typeof r.token === 'string' && TOKEN.test(r.token) ? r.token : null,
    timeZone: isTimeZone(r.timeZone) ? r.timeZone : 'UTC',
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
  };
};

export const readWall = async (householdId: string) => clean(await readJson<unknown>(wallFile(householdId), null));

function updateWall(householdId: string, change: (link: WallLink) => void) {
  return updateSecretJson<Partial<WallLink>, WallLink>(wallFile(householdId), { token: null }, (stored) => {
    const next = clean(stored);
    change(next);
    for (const key of Object.keys(stored) as (keyof WallLink)[]) delete stored[key];
    Object.assign(stored, next);
    return next;
  });
}

/** Turn the link on, or swap it for a new one; the old one stops working at once. "Today" on the wall is `timeZone`'s. */
export const newWallLink = (householdId: string, timeZone: unknown, now = new Date()) => updateWall(householdId, (link) => {
  link.token = crypto.randomBytes(32).toString('base64url');
  link.createdAt = now.toISOString();
  if (isTimeZone(timeZone)) link.timeZone = timeZone;
});
export const turnWallOff = (householdId: string) => updateWall(householdId, (link) => { link.token = null; delete link.createdAt; });

/** Someone left, or the household is gone: whoever still has the link doesn't get to keep it. */
export async function removeWall(householdId: string) {
  const file = wallFile(householdId);
  await withLock(file, () => fs.rm(file, { force: true }));
}

const digest = (value: string) => crypto.createHash('sha256').update(value).digest();

/** The household this key opens, or null. Every one is compared, in constant time, so timing says nothing about a guess. */
export async function findWall(token: string): Promise<{ householdId: string; timeZone: string } | null> {
  if (!TOKEN.test(token)) return null;
  const wanted = digest(token);
  let found: { householdId: string; timeZone: string } | null = null;
  for (const name of await fs.readdir(dir()).catch(() => [] as string[])) {
    if (!/^[\w-]{1,64}\.json$/.test(name)) continue;
    const householdId = name.slice(0, -5);
    const link = await readWall(householdId).catch(() => null);
    if (link?.token && crypto.timingSafeEqual(digest(link.token), wanted)) found = { householdId, timeZone: link.timeZone };
  }
  return found;
}
