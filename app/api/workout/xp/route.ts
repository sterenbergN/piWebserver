import { NextResponse } from 'next/server';
import { handleApiError, requireWorkoutUserId } from '@/lib/workout/api';
import { loadUserHistory } from '@/lib/workout/history';
import { workoutXp } from '@/lib/workout/xp';

// Workouts' share of the site-wide level. Just a number, for the pages that show a level.

export async function GET() {
  try {
    const userId = await requireWorkoutUserId();
    return NextResponse.json({ success: true, xp: workoutXp(await loadUserHistory(userId)) }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Load workout XP failed');
  }
}
