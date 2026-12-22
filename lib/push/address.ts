import crypto from 'crypto';

// A push address comes from a browser, and the server then sends requests to it. So it's
// held to the four services browsers really use, or anyone signed in could point the
// server at an address of their choosing.

const HOSTS = [/^fcm\.googleapis\.com$/, /^[\w-]+(\.[\w-]+)*\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[\w-]+(\.[\w-]+)*\.notify\.windows\.com$/];

export type PushAddress = { endpoint: string; keys: { p256dh: string; auth: string } };

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1024) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash && url.pathname.length > 1
      // As typed, too: what's checked here has to be exactly what's requested.
      && url.href === value && HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const bytes = (value: unknown) => (typeof value === 'string' && /^[\w-]{1,200}={0,2}$/.test(value) ? Buffer.from(value, 'base64url') : null);

/** A browser's subscription, checked: a known push service, and keys of the right shape. Null when it isn't one. */
export function readPushAddress(value: unknown): PushAddress | null {
  const raw = value && typeof value === 'object' ? (value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }) : {};
  const p256dh = bytes(raw.keys?.p256dh);
  const auth = bytes(raw.keys?.auth);
  if (!isPushEndpoint(raw.endpoint) || p256dh?.length !== 65 || p256dh[0] !== 4 || auth?.length !== 16) return null;
  return { endpoint: raw.endpoint, keys: { p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') } };
}

/** A device's id: a fingerprint of its address, so the page can tell which device in the list it is without the address being sent back. */
export const deviceIdOf = (endpoint: string) => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
