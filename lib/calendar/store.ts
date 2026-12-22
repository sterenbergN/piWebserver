import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { withLock, readJson } from '@/lib/json-store';
import { updateSecretJson } from '@/lib/push/secret-file';
import { DEFAULT_CHOICES, readChoices, type CalendarChoices } from './choices';

// Each account's private calendar address, one file per account in .data/calendar. The
// token in it is the only thing between the internet and someone's plans, so it's long
// and random, replaced on request, and left out of backups: restoring an old one would
// bring back an address its owner had switched off.

export const CALENDAR_FOLDER = '.data/calendar/';
export type CalendarFeed = { token: string | null; include: CalendarChoices; createdAt?: string };

const dir = () => path.join(process.cwd(), '.data', 'calendar');
const TOKEN = /^[\w-]{43}$/;
const feedFile = (userId: string) => {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  return path.join(dir(), `${userId}.json`);
};

const clean = (raw: unknown): CalendarFeed => {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    token: typeof r.token === 'string' && TOKEN.test(r.token) ? r.token : null,
    include: readChoices(r.include),
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
  };
};

export const readFeed = async (userId: string) => clean(await readJson<unknown>(feedFile(userId), null));

function updateFeed(userId: string, change: (feed: CalendarFeed) => void): Promise<CalendarFeed> {
  return updateSecretJson<Partial<CalendarFeed>, CalendarFeed>(feedFile(userId), { token: null, include: { ...DEFAULT_CHOICES } }, (stored) => {
    const next = clean(stored);
    change(next);
    Object.assign(stored, next);
    return next;
  });
}

/** Turn the address on, or swap it for a new one; the old one stops working at once. */
export const newFeedAddress = (userId: string, now = new Date()) => updateFeed(userId, (feed) => {
  feed.token = crypto.randomBytes(32).toString('base64url');
  feed.createdAt = now.toISOString();
});
export const turnFeedOff = (userId: string) => updateFeed(userId, (feed) => { feed.token = null; delete feed.createdAt; });
export const chooseFeedParts = (userId: string, include: unknown) => updateFeed(userId, (feed) => { feed.include = readChoices({ ...feed.include, ...(include && typeof include === 'object' ? include : {}) }); });

export async function deleteFeed(userId: string) {
  const file = feedFile(userId);
  await withLock(file, () => fs.rm(file, { force: true }));
}

const digest = (value: string) => crypto.createHash('sha256').update(value).digest();

/** Whose address this is, or null. Every account is compared, in constant time, so timing says nothing about a guess. */
export async function findFeed(token: string): Promise<{ userId: string; feed: CalendarFeed } | null> {
  if (!TOKEN.test(token)) return null;
  const wanted = digest(token);
  let found: { userId: string; feed: CalendarFeed } | null = null;
  for (const name of await fs.readdir(dir()).catch(() => [] as string[])) {
    if (!/^[\w-]{1,64}\.json$/.test(name)) continue;
    const userId = name.slice(0, -5);
    // One account's damaged file doesn't stop the others' calendars.
    const feed = await readFeed(userId).catch(() => null);
    if (feed?.token && crypto.timingSafeEqual(digest(feed.token), wanted)) found = { userId, feed };
  }
  return found;
}
