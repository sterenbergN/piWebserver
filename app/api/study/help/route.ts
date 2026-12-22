import { NextResponse } from 'next/server';
import { writeJsonAtomic } from '@/lib/json-store';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { clampToday } from '@/lib/daily/store';
import { startHelp, type ExamHelp } from '@/lib/chores/exam-help';
import { changeHelpChores, finishHelp, helpAnswer, readHelp } from '@/lib/chores/exam-help-store';
import { examHelpFile, findHousehold } from '@/lib/chores/households';
import { readPlan } from '@/lib/study/store';

// Exam-week help, shared by the household: she turns it on, everyone sees it, and
// anyone can end it. It also ends by itself once the exam has passed, the next
// time someone in the household looks.

const PRIVATE = { 'Cache-Control': 'no-store, private' };

const answer = async (userId: string, today: string) => NextResponse.json({ success: true, ...(await helpAnswer(userId, today)) }, { headers: PRIVATE });

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    return await answer(userId, clampToday(new URL(request.url).searchParams.get('today')));
  } catch (error) {
    return handleApiError(error, 'Load exam help failed');
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const today = clampToday(body.today);
    const household = await findHousehold(userId);
    if (!household) throw new ApiError(400, 'Share a household first, from Chores.');
    const current = await readHelp(household);

    if (body.action === 'end') {
      if (current) await finishHelp(household, current, today);
    } else if (body.action === 'start') {
      if (household.members.length < 2) throw new ApiError(400, 'There’s nobody else in your household yet.');
      const deadline = (await readPlan(userId)).deadlines.find((d) => d.id === body.deadlineId);
      if (!deadline || deadline.dueOn < today) throw new ApiError(404, 'That date isn’t coming up any more.');
      if (current) await finishHelp(household, current, today);
      let help: ExamHelp | null = null;
      await changeHelpChores(household, today, (data) => { help = startHelp(data, userId, household.members, deadline.title, deadline.dueOn); });
      await writeJsonAtomic(examHelpFile(household.id), help);
    } else {
      throw new ApiError(400, 'Unknown action');
    }
    return await answer(userId, today);
  } catch (error) {
    return handleApiError(error, 'Exam help failed');
  }
}
