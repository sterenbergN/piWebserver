import { NextResponse } from 'next/server';
import { isTimeZone, localMoment } from '@/lib/agenda/zone';
import { loadGarden } from '@/lib/garden/load';
import { handleApiError, requireWorkoutUserId } from '@/lib/workout/api';

// The signed-in account's garden, and its household's as totals. `zone` is the browser's
// time zone, so today is the person's own.

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const zone = new URL(request.url).searchParams.get('zone');
    const timeZone = isTimeZone(zone) ? zone : 'UTC';
    const { day: today, minutes } = localMoment(Date.now(), timeZone);
    return NextResponse.json({ success: true, today, minutes, garden: await loadGarden(userId, { today, timeZone }) }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Load garden failed');
  }
}
