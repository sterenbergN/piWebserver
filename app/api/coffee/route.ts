import { NextResponse } from 'next/server';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { CoffeeInputError, type CoffeeAction } from '@/lib/coffee/model';
import { dayAtOffset } from '@/lib/habits/dates';
import { tickLinkedHabits } from '@/lib/habits/sync';
import { editCoffee, loadCoffee, sweepCoffeePhotos } from '@/lib/coffee/store';

// The coffee brew log for the signed-in account (.data/coffee/<user>.json). Signed out, it's a 401.

const PRIVATE = { 'Cache-Control': 'no-store, private' };

export async function GET() {
  try {
    const userId = await requireWorkoutUserId();
    const data = await loadCoffee(userId);
    return NextResponse.json({ success: true, data }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Load coffee log failed');
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const action = body.action as CoffeeAction;
    if (!action || typeof action !== 'object') throw new ApiError(400, 'Missing change');
    let data;
    try {
      data = await editCoffee(userId, action);
    } catch (error) {
      if (error instanceof CoffeeInputError) throw new ApiError(400, error.message);
      throw error;
    }
    if (action.type === 'save-brew') {
      const id = (action.brew as { id?: unknown } | null)?.id;
      const brew = data.brews.find((b) => b.id === id);
      if (brew) await tickLinkedHabits(userId, 'coffee', dayAtOffset(brew.at, body.tzOffset));
    }
    // Photos picked for a brew or beans that were never saved.
    void sweepCoffeePhotos(userId, data).catch(() => {});
    return NextResponse.json({ success: true, data }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Save coffee log failed');
  }
}
