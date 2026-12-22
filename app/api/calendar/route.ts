import { NextResponse } from 'next/server';
import { chooseFeedParts, newFeedAddress, readFeed, turnFeedOff, type CalendarFeed } from '@/lib/calendar/store';
import { loadSettings, saveSettings } from '@/lib/push/store';
import { siteOrigin } from '@/lib/site-content';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';

// The signed-in account's private calendar address: on, off, swapped for a new one, and
// what's in it. The calendar itself is at feed/[token].

export const dynamic = 'force-dynamic';
const PRIVATE = { 'Cache-Control': 'no-store, private' };

const answer = (request: Request, feed: CalendarFeed) => NextResponse.json({
  success: true,
  address: feed.token ? `${siteOrigin(request.headers)}/api/calendar/feed/${feed.token}.ics` : null,
  include: feed.include,
}, { headers: PRIVATE });

export async function GET(request: Request) {
  try {
    return answer(request, await readFeed(await requireWorkoutUserId()));
  } catch (error) {
    return handleApiError(error, 'Load calendar address failed');
  }
}

/** `new` turns the address on or replaces it, `off` stops it, `include` changes what's in it. */
export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    if (body.action === 'new') {
      // "Today" in the calendar is theirs, not the Pi's.
      if (!(await loadSettings(userId)).timeZone) await saveSettings(userId, null, body.timeZone);
      return answer(request, await newFeedAddress(userId));
    }
    if (body.action === 'off') return answer(request, await turnFeedOff(userId));
    if (body.action === 'include') return answer(request, await chooseFeedParts(userId, body.include));
    throw new ApiError(400, 'Unknown change');
  } catch (error) {
    return handleApiError(error, 'Save calendar address failed');
  }
}
