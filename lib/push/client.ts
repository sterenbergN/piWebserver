// The browser's side of notifications: whether this one can have them, and turning it
// on and off. Only ever called from effects and taps, never while rendering.

import { deviceName } from './kinds';

/** Where this browser stands. */
export type DeviceStatus =
  | 'on' | 'off'
  /** Said no when asked: only the phone's or browser's own settings can undo that. */
  | 'denied'
  /** An iPhone or iPad in Safari: only an app on the home screen can have notifications. */
  | 'needs-home-screen'
  /** Can't have them at all (an old iPhone, a browser without them, no https). */
  | 'unsupported'
  /** Could, but the site's background worker isn't there (a first visit, or a copy run for development). */
  | 'no-worker';

export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Not `serviceWorker.ready`: that waits for ever where there's no worker. */
const worker = () => ('serviceWorker' in navigator ? navigator.serviceWorker.getRegistration().then((r) => r ?? null, () => null) : Promise.resolve(null));
const subscription = async () => (await worker())?.pushManager?.getSubscription().catch(() => null) ?? null;

export async function post(body: object) {
  const res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** The same fingerprint the server names devices by (deviceIdOf). */
async function idOf(endpoint: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** This browser's status, and its id if it has a push address (whether or not the account still knows it). */
export async function lookAtDevice(): Promise<{ status: DeviceStatus; id: string | null }> {
  const nowhere = (status: DeviceStatus) => ({ status, id: null });
  if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) return nowhere(isApple() && !isInstalled() ? 'needs-home-screen' : 'unsupported');
  if (Notification.permission === 'denied') return nowhere('denied');
  // On a first visit the worker is still being set up.
  let ready = await worker();
  for (let i = 0; !ready && i < 6; i++) {
    await new Promise((r) => setTimeout(r, 400));
    ready = await worker();
  }
  if (!ready) return nowhere('no-worker');
  const sub = await subscription();
  return sub ? { status: 'on', id: await idOf(sub.endpoint) } : nowhere('off');
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((v, i) => v === b[i]);

/** Turn this browser on. Call it straight from the tap: phones only show the question then. */
export async function turnOn(publicKey: string): Promise<{ status: DeviceStatus; message?: string }> {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return { status: answer === 'denied' ? 'denied' : 'off' };
  const registration = await worker();
  if (!registration) return { status: 'no-worker' };
  const key = keyBytes(publicKey);
  let sub = await registration.pushManager.getSubscription();
  // One made with keys the site no longer has can't be sent to.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { body } = await post({ action: 'on', subscription: sub.toJSON(), name: deviceName(navigator.userAgent, navigator.maxTouchPoints), timeZone: deviceZone() });
  if (body.success) return { status: 'on' };
  await sub.unsubscribe().catch(() => {});
  return { status: 'off', message: body.message || 'That didn’t work. Try again.' };
}

/** This browser gives up its push address, so nothing can reach it any more. */
export async function letGo() {
  const gone = subscription().then((sub) => sub?.unsubscribe()).catch(() => {});
  // It asks the push service, which can be slow; signing out shouldn't wait on that for long.
  await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
}

const CHECKED_IN = 'push:checked-in';

/** Today was opened: the number on the app's icon has been seen, and once a day the server hears this device is still in use. */
export async function checkIn() {
  if ('clearAppBadge' in navigator) await navigator.clearAppBadge().catch(() => {});
  const sub = await subscription();
  if (!sub) return;
  const stamp = `${new Date().toDateString()} ${deviceZone()} ${sub.endpoint.slice(-12)}`;
  try { if (localStorage.getItem(CHECKED_IN) === stamp) return; } catch { /* asks every time instead */ }
  const { status, body } = await post({ action: 'seen', subscription: sub.toJSON(), timeZone: deviceZone() });
  // Taken off the list from another device, or it was someone else's: this end lets go too.
  if (status === 200 && body.on === false) await letGo();
  else if (body.success) try { localStorage.setItem(CHECKED_IN, stamp); } catch { /* as above */ }
}
