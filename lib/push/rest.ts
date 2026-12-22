// "Rest's up": phones stop a web page's timers when it's off screen, so the server
// keeps time for it. The workout page says when a rest ends and whether it's on screen;
// if it isn't when the rest is up, the phone gets a message. Kept in memory: a rest
// is over in minutes, and one lost to a restart isn't worth a file.

import { restMessage } from './messages';
import { sendToAccount, sendWebPush, type PushSender } from './send';
import { loadSettings, loadState } from './store';

const MAX_REST_MS = 20 * 60_000;

export type RestUpdate = {
  /** The page it's from, and a number that goes up: requests can overtake each other on a bad connection. */
  page: string;
  seq: number;
  /** Time left. Left out: there's no rest to wait for any more. */
  inMs?: number;
  /** The page is on screen, so it beeps by itself. */
  visible?: boolean;
};
type Waiting = { page: string; seq: number; timer: ReturnType<typeof setTimeout> | null };

const holder = globalThis as { _restTimers?: Map<string, Waiting> };
const timers = () => (holder._restTimers ??= new Map());

export function readRestUpdate(value: unknown): RestUpdate | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  if (typeof raw.page !== 'string' || !/^[\w-]{1,40}$/.test(raw.page) || !Number.isSafeInteger(raw.seq)) return null;
  const inMs = typeof raw.inMs === 'number' && raw.inMs >= 0 && raw.inMs <= MAX_REST_MS ? raw.inMs : undefined;
  return { page: raw.page, seq: raw.seq as number, ...(inMs === undefined ? {} : { inMs }), visible: raw.visible === true };
}

/** Whether this account wants to hear about rests at all, so the page can stop asking. */
export async function wantsRest(userId: string) {
  const [settings, state] = await Promise.all([loadSettings(userId), loadState(userId)]);
  return settings.kinds.rest.on && state.devices.length > 0;
}

export function setRest(userId: string, update: RestUpdate, deviceId?: string, send: PushSender = sendWebPush) {
  const before = timers().get(userId);
  // An older request that arrived late, or a page that's gone calling off a rest it doesn't own.
  if (before && (before.page === update.page ? update.seq <= before.seq : update.inMs === undefined)) return;
  if (before?.timer) clearTimeout(before.timer);
  const waiting: Waiting = { page: update.page, seq: update.seq, timer: null };
  timers().set(userId, waiting);
  if (update.inMs === undefined || update.visible) return;
  waiting.timer = setTimeout(() => {
    waiting.timer = null;
    void (async () => {
      // Asked again: it may have been switched off, or the phone signed out, while resting.
      if (!(await wantsRest(userId))) return;
      const here = deviceId && (await loadState(userId)).devices.some((d) => d.id === deviceId) ? deviceId : undefined;
      // A rest message that arrives minutes later is only confusing, so the service gives up quickly.
      await sendToAccount(userId, restMessage(), { ttl: 60, urgent: true, deviceId: here }, send);
    })().catch((error) => console.error('Notifications: rest timer failed:', error instanceof Error ? error.message : 'unknown error'));
  }, update.inMs);
  waiting.timer.unref?.();
}

export function forgetRest(userId: string) {
  const waiting = timers().get(userId);
  if (waiting?.timer) clearTimeout(waiting.timer);
  timers().delete(userId);
}
