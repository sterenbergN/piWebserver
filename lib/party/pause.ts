import type { GameState } from './types';

// Stopping the clock so a room can talk something through. The deadline moves out of
// hostData while paused, so neither the server's timer nor the host page's fallback can
// fire. Resuming puts it back, later by however long the pause lasted.
//
// Any timed phase (one with hostData.autoAdvanceAt) can be paused. A Kart Clash race has no deadline;
// it runs on its own physics clock, which the engine holds still instead (setKartPaused).
//
// What resuming shifts by the length of the pause:
// - hostData.autoAdvanceAt (put back from `paused`), hostData.timerStart and every phone's
//   playerData[pid].timerStart, so countdowns pick up where they stopped;
// - every hostData key named in `hostData.shiftOnResume`: a list of keys (dotted paths are fine,
//   e.g. 'miniGame.revealAt') holding other absolute times in ms that a game registers for the
//   current phase, such as Trivia's reaction-game revealAt. A game sets the list together with
//   the timestamps; keys that aren't numbers are skipped.

export const isKartRace = (state: Pick<GameState, 'gameType' | 'phase'>) => state.gameType === 'kart-clash' && state.phase === 'RACING';

export function canPause(state: GameState) {
  if (state.paused) return false;
  if (state.phase === 'LOBBY' || state.phase === 'FINAL_RESULTS') return false;
  if (isKartRace(state)) return true;
  return typeof state.hostData?.autoAdvanceAt === 'number'
    && typeof state.hostData?.autoAdvanceAction === 'string';
}

export function pauseGame(state: GameState, now = Date.now()) {
  const { autoAdvanceAt, autoAdvanceAction, ...hostData } = state.hostData;
  state.paused = { at: now, autoAdvanceAt, autoAdvanceAction };
  state.hostData = hostData;
}

function shiftPath(target: Record<string, any>, path: string, by: number) {
  const parts = path.split('.');
  let obj: any = target;
  for (const part of parts.slice(0, -1)) {
    obj = obj?.[part];
    if (!obj || typeof obj !== 'object') return;
  }
  const last = parts[parts.length - 1];
  if (typeof obj?.[last] === 'number') obj[last] += by;
}

export function resumeGame(state: GameState, now = Date.now()) {
  if (!state.paused) return;
  const { at, autoAdvanceAt, autoAdvanceAction } = state.paused;
  const away = now - at;
  if (typeof autoAdvanceAt === 'number') state.hostData = { ...state.hostData, autoAdvanceAt: autoAdvanceAt + away, autoAdvanceAction };
  if (typeof state.hostData.timerStart === 'number') state.hostData.timerStart += away;
  const extra = state.hostData.shiftOnResume;
  if (Array.isArray(extra)) {
    for (const key of extra) if (typeof key === 'string' && key !== 'autoAdvanceAt' && key !== 'timerStart') shiftPath(state.hostData, key, away);
  }
  for (const data of Object.values(state.playerData)) {
    if (typeof data?.timerStart === 'number') data.timerStart += away;
  }
  delete state.paused;
}

/** A countdown as phones and the TV show it: "45s" under a minute, "7:37" from a minute up. */
export function formatClock(secondsLeft: number): string {
  const s = Math.max(0, Math.ceil(secondsLeft));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
