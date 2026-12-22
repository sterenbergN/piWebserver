import type { cookies } from 'next/headers';
import { deleteFeed } from '@/lib/calendar/store';
import { forgetRest } from './rest';
import { deletePushAccount, removeDeviceEverywhere } from './store';

// Which device a browser is, kept in a cookie so that signing out (or someone else
// signing in) can stop its notifications on the server, whatever the page manages to do.

type Jar = Awaited<ReturnType<typeof cookies>>;
const COOKIE = 'push_device';

export const thisDeviceId = (jar: Jar) => {
  const id = jar.get(COOKIE)?.value;
  return id && /^[0-9a-f]{32}$/.test(id) ? id : undefined;
};

export function rememberThisDevice(jar: Jar, id: string) {
  jar.set(COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 400 });
}

/** Signed out, or signed in as `userId`: this browser gets nothing meant for anyone else. Never stops the sign-in or sign-out itself. */
export async function releaseThisDevice(jar: Jar, userId?: string) {
  const id = thisDeviceId(jar);
  if (!id) return;
  await removeDeviceEverywhere(id, userId).catch((error) => console.error('Notifications: couldn’t release a device:', error instanceof Error ? error.message : 'unknown error'));
  if (!userId) jar.delete(COOKIE);
}

/** An account was deleted: no more notifications, and its calendar address stops working. */
export async function forgetReminders(userId: string) {
  forgetRest(userId);
  await deletePushAccount(userId);
  await deleteFeed(userId);
}
