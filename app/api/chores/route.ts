import { NextResponse } from 'next/server';
import { readJson } from '@/lib/json-store';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { generateId } from '@/lib/workout/data';
import { sentChange, userToday } from '@/lib/offline/request';
import { saveChoreChange } from '@/lib/chores/save';
import { ChoreInputError, emptyChoresData, normalizeChoresData, type ChoreAction, type ChoreEntry } from '@/lib/chores/chores';
import { choresFile, describeHousehold, householdFor } from '@/lib/chores/households';
import { changeChores, settleMeals } from '@/lib/chores/meal-sync';

// Chores for the signed-in account's household (see lib/chores/households.ts).
// Signed-out visitors get a 401 and keep their chores on the device.

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const today = userToday(new URL(request.url).searchParams.get('today'));
    const household = await householdFor(userId);
    await settleMeals(household, today);
    const data = normalizeChoresData(await readJson(choresFile(household.id), emptyChoresData()), today);
    return NextResponse.json({ success: true, account: userId, data, household: await describeHousehold(household, userId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return handleApiError(error, 'Load chores failed');
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const sent = sentChange(body, userId);
    let action = body.action as ChoreAction;
    if (!action || typeof action !== 'object') throw new ApiError(400, 'Missing change');
    // Whoever is signed in did it, whatever the browser says.
    if (action.type === 'done' || action.type === 'skip' || action.type === 'import') action = { ...action, by: userId };

    const household = await householdFor(userId);
    let already: ChoreEntry | null = null;
    const { data, linked } = await changeChores(household, sent.today, (next, stored) => {
      try {
        already = saveChoreChange(next, stored, action, sent, generateId);
      } catch (error) {
        if (error instanceof ChoreInputError) throw new ApiError(400, error.message);
        throw error;
      }
      // Assigning to someone outside the household falls back to "anyone".
      for (const chore of next.chores) if (chore.assignee && !household.members.includes(chore.assignee)) chore.assignee = null;
    });
    return NextResponse.json({ success: true, data, ...(linked ? { linked } : {}), ...(already ? { already } : {}) });
  } catch (error) {
    return handleApiError(error, 'Save chores failed');
  }
}
