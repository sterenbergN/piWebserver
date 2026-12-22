import { NextResponse } from 'next/server';
import { isTimeZone } from '@/lib/agenda/zone';
import { clampToday } from '@/lib/daily/store';
import { isAdminAuthenticated } from '@/lib/security/server-auth';
import { loadOpen } from '@/lib/today-open-load';
import { ApiError, handleApiError, requireWorkoutUserId } from '@/lib/workout/api';

// Everything still open for the signed-in account, for /open: `?today=` its own day, `&tz=` its time zone.

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const params = new URL(request.url).searchParams;
    const timeZone = params.get('tz');
    if (!isTimeZone(timeZone)) throw new ApiError(400, 'Which time zone?');
    const open = await loadOpen(userId, { today: clampToday(params.get('today')), timeZone, isAdmin: await isAdminAuthenticated() });
    return NextResponse.json({ success: true, account: userId, ...open }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Load everything open failed');
  }
}
