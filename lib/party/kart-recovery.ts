import { getGameState, normalizeRoomCode, processAction } from './engine';
import { getKartSimulation } from './kart-physics';

// A race only lives in memory. If the server restarts mid-race the room is saved as RACING with no
// race running, and nothing would ever move it on: the TV and phones just waited forever. The kart
// stream and the input route call this when they find no race; the room then restarts it.

const inFlight = new Map<string, Promise<boolean>>();
/** Phones post input ~25 times a second; look at the saved room at most this often per room. */
const CHECK_EVERY_MS = 2000;
const lastCheck = new Map<string, number>();

/** Restarts a Kart Clash race the room thinks is running but isn't. Resolves true if it did. */
export function recoverStrandedKartRace(roomCode: string): Promise<boolean> {
  const code = normalizeRoomCode(roomCode);
  if (!code || getKartSimulation(code)) return Promise.resolve(false);
  const running = inFlight.get(code);
  if (running) return running;
  const now = Date.now();
  if (now - (lastCheck.get(code) || 0) < CHECK_EVERY_MS) return Promise.resolve(false);
  lastCheck.set(code, now);
  if (lastCheck.size > 500) lastCheck.clear();
  const job = (async () => {
    const state = await getGameState(code);
    if (!state || state.gameType !== 'kart-clash' || state.phase !== 'RACING' || getKartSimulation(code)) return false;
    const res = await processAction(code, state.hostId, { type: 'RECOVER_KART_RACE' });
    return res.success && Boolean(getKartSimulation(code));
  })()
    .catch((err) => {
      console.error('Kart Clash race recovery failed:', err);
      return false;
    })
    .finally(() => inFlight.delete(code));
  inFlight.set(code, job);
  return job;
}
