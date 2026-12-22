import { NextResponse } from 'next/server';
import { getAuthenticatedWorkoutUserId } from '@/lib/security/server-auth';
import { handleApiError } from '@/lib/workout/api';
import { isDateKey } from '@/lib/habits/dates';
import { dayAnswer } from '@/lib/daily/answers';
import { clampToday, questionIndex } from '@/lib/daily/store';

// A day's questions as anyone may see them. Questions you've already answered
// (or given up on) come with their answer key, worked solution and your grade.

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const today = clampToday(params.get('today'));
    const asked = params.get('date');
    const date = isDateKey(asked) && asked <= today ? asked : today;
    // Past days for the archive, newest first: the core question's title and track.
    const index = await questionIndex();
    const archive = [...index.values()].filter((at) => at.core && at.date <= today)
      .map((at) => ({ date: at.date, title: at.question.title, track: at.question.track, topic: at.question.topic, boss: at.boss }))
      .sort((a, b) => b.date.localeCompare(a.date));

    const userId = await getAuthenticatedWorkoutUserId();
    const { day, answered, tries } = await dayAnswer(userId, date);
    return NextResponse.json(
      { success: true, date, today, archive, signedIn: !!userId, day, answered, tries },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Load daily questions failed');
  }
}
