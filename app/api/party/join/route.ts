import { NextResponse } from 'next/server';
import { checkRoomSeat, joinRoom } from '@/lib/party/engine';
import { getAuthenticatedWorkoutUserId } from '@/lib/security/server-auth';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = url.searchParams.get('roomCode');
  const playerKey = url.searchParams.get('playerId');
  const audience = url.searchParams.get('audience') === 'true';
  const hostId = url.searchParams.get('hostId');
  const { valid } = await checkRoomSeat(roomCode, { playerKey, audience, hostId });
  return NextResponse.json({ valid });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    // Whose results these are comes from the session alone. Trouble reading it seats them as a guest.
    const userId = await getAuthenticatedWorkoutUserId().catch(() => null);
    const result = await joinRoom(body?.roomCode, body?.playerName, {
      asAudience: body?.asAudience === true,
      avatar: body?.avatar,
      hostId: typeof body?.hostId === 'string' ? body.hostId : undefined,
      // An audience member's key: they take a seat in the next game under the same name.
      fromAudience: typeof body?.fromAudience === 'string' ? body.fromAudience : undefined,
      who: { userId, asGuest: body?.asGuest === true },
    });
    if ('error' in result) {
      return NextResponse.json({ error: result.error, audienceAvailable: result.audienceAvailable === true }, { status: 400 });
    }
    return NextResponse.json({
      success: true,
      playerId: result.playerId,
      rejoined: result.rejoined === true,
      audience: result.audience === true,
    });
  } catch (error) {
    console.error('Join room error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
