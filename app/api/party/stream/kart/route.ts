import { normalizeRoomCode } from '@/lib/party/engine';
import { partyEmitter } from '@/lib/party/emitter';
import { getKartSimulation, getKartSnapshot } from '@/lib/party/kart-physics';
import { latestFrameStream } from '@/lib/party/sse';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = normalizeRoomCode(url.searchParams.get('roomCode'));
  const role = url.searchParams.get('role') === 'player' ? 'player' : 'host';

  if (!roomCode) {
    return new Response('Missing roomCode', { status: 400 });
  }

  // Each tick is the whole race, so only the newest matters. A stalled connection skips the ticks it
  // missed: queueing them made the TV freeze and then fast-forward through the backlog.
  let cleanup = () => {};
  const frames = latestFrameStream(() => cleanup());

  // The sim serializes each tick once, so a room full of phones doesn't multiply the work
  const onTick = (json: string, tickCount: number) => {
    // Host TV gets full 30Hz stream; phones get 10Hz (every 3rd tick) to save mobile battery/bandwidth
    if (role === 'player' && tickCount % 3 !== 0) return;
    frames.send(`data: ${json}\n\n`);
  };

  const heartbeat = setInterval(() => frames.keepAlive(), 15000);
  cleanup = () => {
    clearInterval(heartbeat);
    partyEmitter.off(`kart-tick-${roomCode}`, onTick);
    frames.stop();
  };

  partyEmitter.on(`kart-tick-${roomCode}`, onTick);
  request.signal.addEventListener('abort', () => cleanup());

  const currentSim = getKartSimulation(roomCode);
  if (currentSim) frames.send(`data: ${JSON.stringify(getKartSnapshot(currentSim))}\n\n`);

  return new Response(frames.stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
