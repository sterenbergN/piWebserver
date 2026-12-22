import { NextResponse } from 'next/server';
import { isTimeZone } from '@/lib/agenda/zone';
import { clampToday } from '@/lib/daily/store';
import { isAdminAuthenticated } from '@/lib/security/server-auth';
import { requireReporter } from '@/lib/tickets/who';
import { loadSummary } from '@/lib/today-summary';
import { ApiError, handleApiError, requireWorkoutUserId } from '@/lib/workout/api';

// What Home (`?view=home`) or Today (`?view=today`) shows on opening, in one answer, for the
// signed-in account: `&today=` its own day and `&tz=` its time zone. Signed out, it's a 401.

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const params = new URL(request.url).searchParams;
    const view = params.get('view');
    if (view !== 'today' && view !== 'home') throw new ApiError(400, 'Which page?');
    const timeZone = params.get('tz');
    if (!isTimeZone(timeZone)) throw new ApiError(400, 'Which time zone?');
    const [isAdmin, reporter] = await Promise.all([isAdminAuthenticated(), requireReporter().then((who) => who.userId, () => null)]);
    const summary = await loadSummary(userId, { view, today: clampToday(params.get('today')), timeZone, isAdmin, reporter });
    return NextResponse.json({ success: true, ...summary }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Load Today failed');
  }
}
