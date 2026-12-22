import { NextResponse } from 'next/server';
import { householdFor } from '@/lib/chores/households';
import { newWallLink, readWall, turnWallOff, type WallLink } from '@/lib/wall/store';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';

// The household's wall screen link: on, off, or swapped for a new one. Anyone in the
// household can. What the link opens is at screen/.

export const dynamic = 'force-dynamic';

// The key goes to the page on its own, which puts it after a # in the link: that part of an
// address is never sent to a server, so it can't end up in a log.
const answer = (link: WallLink) => NextResponse.json({ success: true, key: link.token }, { headers: { 'Cache-Control': 'no-store, private' } });

export async function GET() {
  try {
    return answer(await readWall((await householdFor(await requireWorkoutUserId())).id));
  } catch (error) {
    return handleApiError(error, 'Load wall screen link failed');
  }
}

export async function POST(request: Request) {
  try {
    const { id } = await householdFor(await requireWorkoutUserId());
    const body = await readJsonObject(request);
    if (body.action === 'new') return answer(await newWallLink(id, body.timeZone));
    if (body.action === 'off') return answer(await turnWallOff(id));
    throw new ApiError(400, 'Unknown change');
  } catch (error) {
    return handleApiError(error, 'Save wall screen link failed');
  }
}
