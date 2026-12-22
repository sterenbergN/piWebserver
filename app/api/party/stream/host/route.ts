import { getGameState, hostView, normalizeRoomCode, recentReactions } from '@/lib/party/engine';
import { liveDialsEvent } from '@/lib/party/live-dials';
import { roomEventStream } from '@/lib/party/sse';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = normalizeRoomCode(url.searchParams.get('roomCode'));
  const hostId = url.searchParams.get('hostId');
  if (!roomCode || !hostId) {
    return new Response('Missing roomCode or hostId', { status: 400 });
  }

  let allowed = false;
  return roomEventStream(request, roomCode, async () => {
    const state = await getGameState(roomCode);
    if (!state) return { payload: { error: 'Room not found' }, close: true };
    if (state.hostId !== hostId) return { payload: { error: 'Invalid Host ID' }, close: true };
    allowed = true;
    return { payload: hostView(state) };
  }, {
    // Reactions are kept in memory, not in the room file: they arrive as their own small event.
    events: { reactions: () => (allowed ? recentReactions(roomCode) : []) },
    // Mind Meter's needle, several times a second.
    live: { dials: () => (allowed ? liveDialsEvent(roomCode) : null) },
  });
}
