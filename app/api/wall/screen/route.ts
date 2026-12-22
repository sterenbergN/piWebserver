import { NextResponse } from 'next/server';
import { householdById } from '@/lib/chores/read';
import { clientAddress, createLimiter } from '@/lib/security/rate-limit';
import { loadWall } from '@/lib/wall/load';
import { findWall } from '@/lib/wall/store';
import { handleApiError } from '@/lib/workout/api';

// What a household's wall shows, for whoever has its key (in the x-wall-key header, so it's
// in no address). Read only, and 404 as soon as the link is turned off or replaced.

export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
// A screen asks once a minute. Guesses are counted apart, so they can't use up a real screen's share.
const reads = createLimiter({ max: 30, windowMs: 60_000 });
const guesses = createLimiter({ max: 30, windowMs: 60_000 });

const slowDown = (seconds: number) => NextResponse.json({ success: false }, { status: 429, headers: { ...HEADERS, 'Retry-After': String(seconds) } });

export async function GET(request: Request) {
  try {
    const found = await findWall(request.headers.get('x-wall-key') ?? '');
    const home = found && await householdById(found.householdId);
    if (!found || !home) {
      const from = clientAddress(request);
      const wait = guesses.retryAfter(from);
      if (wait) return slowDown(wait);
      guesses.hit(from);
      // `off` tells the page this is the site's own answer, not something in between that's down.
      return NextResponse.json({ success: false, off: true }, { status: 404, headers: HEADERS });
    }
    const wait = reads.retryAfter(home.id);
    if (wait) return slowDown(wait);
    reads.hit(home.id);
    return NextResponse.json({ success: true, data: await loadWall(home, found.timeZone) }, { headers: HEADERS });
  } catch (error) {
    return handleApiError(error, 'Load wall screen failed');
  }
}
