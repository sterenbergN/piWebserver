import { NextResponse } from 'next/server';
import { findHousehold } from '@/lib/chores/households';
import { cookedOffer } from '@/lib/food/cooked';
import { dateParam, loadRecipe, recipeSummary } from '@/lib/food/resolve';
import { loadFoodData } from '@/lib/food/store';
import { handleApiError, requireWorkoutUserId } from '@/lib/workout/api';

// Just cooked something: should "Log it to your food" be offered, and with what?
// ?recipe=<id>&date=YYYY-MM-DD&plan=<plan entry or cook id>&servings=<cooked>
// `offer` is null for anyone who doesn't keep the food log. Logging it is
// /api/food/log's `recipe` change, with the same `plan`.

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const params = new URL(request.url).searchParams;
    const [recipe, data, household] = await Promise.all([
      loadRecipe(userId, params.get('recipe')),
      loadFoodData(userId),
      findHousehold(userId),
    ]);
    const offer = cookedOffer(data, recipeSummary(recipe), {
      plan: params.get('plan') ?? undefined,
      date: dateParam(params.get('date')),
      servings: Number(params.get('servings')) || undefined,
      householdSize: household?.members.length ?? 1,
    });
    return NextResponse.json({ success: true, offer }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Offer to log a cooked meal failed');
  }
}
