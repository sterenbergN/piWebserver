import { buildFeed } from '@/lib/calendar/feed';
import { findFeed } from '@/lib/calendar/store';
import { loadSettings } from '@/lib/push/store';
import { clientAddress, createLimiter } from '@/lib/security/rate-limit';
import { siteOrigin } from '@/lib/site-content';
import { findWorkoutUser } from '@/lib/workout/users';

// A person's days as a calendar, for whoever holds the address: calendars can't sign in,
// so the long random token in it is the key. It's never logged, and errors are caught
// here rather than left to Next.js, which would file a ticket with the whole address in it.

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};
// Calendars look every few hours. Guesses are counted apart, so they can't use up a real calendar's share.
const reads = createLimiter({ max: 20, windowMs: 60_000 });
const guesses = createLimiter({ max: 30, windowMs: 60_000 });

const plain = (status: number, text: string, extra: Record<string, string> = {}) =>
  new Response(text, { status, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra } });
const slowDown = (seconds: number) => plain(429, 'Too many requests', { 'Retry-After': String(seconds) });

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const token = (await params).token.replace(/\.ics$/, '');
    const found = await findFeed(token);
    if (!found || !(await findWorkoutUser(found.userId))) {
      const from = clientAddress(request);
      const wait = guesses.retryAfter(from);
      if (wait) return slowDown(wait);
      guesses.hit(from);
      return plain(404, 'Not found');
    }
    const wait = reads.retryAfter(found.userId);
    if (wait) return slowDown(wait);
    reads.hit(found.userId);

    const { timeZone } = await loadSettings(found.userId);
    const calendar = await buildFeed(found.userId, { include: found.feed.include, timeZone: timeZone ?? 'UTC', origin: siteOrigin(request.headers) });
    // Calendars keep what they had when an answer fails; an empty one would wipe it.
    if (calendar === null) return plain(503, 'Try again later', { 'Retry-After': '900' });
    return new Response(calendar, { headers: { ...HEADERS, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="my-days.ics"' } });
  } catch (error) {
    console.error('Calendar feed failed:', error instanceof Error ? error.message : 'unknown error');
    return plain(503, 'Try again later', { 'Retry-After': '900' });
  }
}
