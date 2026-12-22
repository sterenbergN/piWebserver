import { NextResponse } from 'next/server';
import { isTimeZone, localMoment } from '@/lib/agenda/zone';
import { loadRecap } from '@/lib/recap/load';
import { handleApiError, requireWorkoutUserId } from '@/lib/workout/api';

// The signed-in account's own week or year. `zone` is the browser's time zone, so days are the person's own.

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const params = new URL(request.url).searchParams;
    const zone = params.get('zone');
    const timeZone = isTimeZone(zone) ? zone : 'UTC';
    const recap = await loadRecap(userId, params.get('of') === 'year' ? 'year' : 'week', { today: localMoment(Date.now(), timeZone).day, timeZone });
    return NextResponse.json({ success: true, recap }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Load recap failed');
  }
}
