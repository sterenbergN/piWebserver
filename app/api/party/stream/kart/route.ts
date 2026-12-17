import { normalizeRoomCode } from '@/lib/party/engine';
import { partyEmitter } from '@/lib/party/emitter';
import { getKartSimulation } from '@/lib/party/kart-physics';
import { recoverStrandedKartRace } from '@/lib/party/kart-recovery';
import { KartTickFrame } from '@/lib/party/kart-wire';
import { latestFrameStream } from '@/lib/party/sse';

export const dynamic = 'force-dynamic';

/**
 * How long after connecting (or a new race starting) frames carry the roster. The stream only holds
 * the newest frame, so the first one can be skipped; a client that never got it reconnects.
 */
const STATIC_STICKY_MS = 2000;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = normalizeRoomCode(url.searchParams.get('roomCode'));
  const role = url.searchParams.get('role') === 'player' ? 'player' : 'host';
  // A phone's public id: telemetry isn't secret (the TV shows all of it), it just picks whose kart is sent in full
  const playerId = (url.searchParams.get('pid') || '').slice(0, 64);

  if (!roomCode) {
    return new Response('Missing roomCode', { status: 400 });
  }

  // Each tick is the whole race, so only the newest matters. A stalled connection skips the ticks it
  // missed: queueing them made the TV freeze and then fast-forward through the backlog.
  let cleanup = () => {};
  const frames = latestFrameStream(() => cleanup());

  let staticUntil = Date.now() + STATIC_STICKY_MS;
  let lastRaceId = '';
  const textFor = (frame: KartTickFrame) => {
    if (frame.raceId !== lastRaceId) {
      lastRaceId = frame.raceId;
      staticUntil = Date.now() + STATIC_STICKY_MS;
    }
    const withStatic = Date.now() < staticUntil;
    return role === 'host' ? frame.host(withStatic) : frame.phone(playerId, withStatic);
  };

  // The sim serializes each tick once per role (and once per phone), however many screens watch
  const onTick = (frame: KartTickFrame | string, tickCount: number) => {
    // Host TV gets full 30Hz stream; phones get 10Hz (every 3rd tick) to save mobile battery/bandwidth
    if (role === 'player' && tickCount % 3 !== 0) return;
    frames.send(`data: ${typeof frame === 'string' ? frame : textFor(frame)}\n\n`);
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
  if (currentSim) {
    frames.send(`data: ${textFor(new KartTickFrame(currentSim))}\n\n`);
  } else {
    // The TV reconnects after a server restart: a room left racing with no race running gets one
    recoverStrandedKartRace(roomCode);
  }

  return new Response(frames.stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
