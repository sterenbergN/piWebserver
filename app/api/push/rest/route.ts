import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { readRestUpdate, setRest, wantsRest } from '@/lib/push/rest';
import { thisDeviceId } from '@/lib/push/this-device';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';

// The workout page says when a rest ends (see lib/push/rest-client.ts). Answers whether
// this account wants to hear about rests, so a page that isn't needed stops asking.

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const update = readRestUpdate(await readJsonObject(request));
    if (!update) throw new ApiError(400, 'Invalid request');
    const on = await wantsRest(userId);
    if (on) setRest(userId, update, thisDeviceId(await cookies()));
    return NextResponse.json({ success: true, on }, { headers: { 'Cache-Control': 'no-store, private' } });
  } catch (error) {
    return handleApiError(error, 'Set rest timer failed');
  }
}
