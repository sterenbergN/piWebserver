import { GameState } from '../types';
import { isPresent, waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { revealSeconds, wavelengthReveal } from '../reveal-timelines';

const CLUE_TIME = 45;
const DIAL_TIME = 35;
const VOID_TIME = 6;
/** Everyone is the Psychic once (or `settings.rounds` times), up to this many rounds. */
export const MAX_ROUNDS = 12;
/** The Psychic scores this share of their guessers' average. */
export const PSYCHIC_SHARE = 0.6;
/** The last round is worth this many times the points (guessers and the Psychic). */
export const LAST_ROUND_MULTIPLIER = 2;
/** How close a dial has to be (either side of the target) for each prize. */
export const ZONES = [
  { within: 4, points: 800, label: '🎯 BULLSEYE!' },
  { within: 10, points: 550, label: '🔥 Close!' },
  { within: 18, points: 300, label: '👍 Warm' },
] as const;
export const CLUE_NUMBER_ERROR = 'No numbers or % in your clue. Describe it in words!';

/** Clues can't give the target away as a number. */
export const clueHasNumber = (clue: string) => /[\p{N}%٪％]/u.test(clue);

/**
 * How many rounds: each seated player is the Psychic `laps` times, where `laps` is the host's
 * rounds setting if set, else once (twice with only two players, so a game isn't over in two).
 */
export function wavelengthRounds(players: number, settingRounds?: number): number {
  const laps = settingRounds ?? (players < 3 ? 2 : 1);
  return Math.max(1, Math.min(players * laps, MAX_ROUNDS));
}

const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);

export const wavelengthLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 2) return;
    // The Psychic order is fixed at the start, so someone dropping out doesn't shift who's next.
    const psychicOrder = seatedIds(state);
    const totalRounds = wavelengthRounds(psychicOrder.length, state.settings?.rounds);
    // Phones and the TV read a spectrum as [left, right].
    const spectrums = (await drawGameContent('wavelengthSpectrums', totalRounds, state.settings?.packs, state)).map((sp) => [sp.left, sp.right]);
    state.gameData = {
      round: 0,
      totalRounds,
      spectrums,
      psychicOrder,
      nextPsychic: 0,
      psychicId: '',
      target: 50,
      clue: '',
      dials: {} as Record<string, number>,
    };
    startWavelengthRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_CLUE': {
        if (state.phase !== 'CLUE_GIVING') return;
        if (playerId !== state.gameData.psychicId && playerId !== state.hostId) return;
        const clue = typeof action.clue === 'string' ? action.clue.trim() : '';
        if (!clue) return;
        if (clueHasNumber(clue)) {
          const pid = state.gameData.psychicId;
          const prev = state.playerData[pid] || {};
          state.playerData[pid] = { ...prev, clueError: CLUE_NUMBER_ERROR, clueRejected: (prev.clueRejected || 0) + 1 };
          return;
        }
        state.gameData.clue = clue;
        startDialingPhase(state);
        break;
      }

      case 'FORCE_DIALING': {
        if (state.phase !== 'CLUE_GIVING') return;
        // No clue by the timer: nobody dials blind, the round is skipped.
        if (!state.gameData.clue) voidRound(state, `${state.players[state.gameData.psychicId]?.name || 'The Psychic'} didn’t give a clue`);
        else startDialingPhase(state);
        break;
      }

      case 'SUBMIT_DIAL': {
        if (state.phase !== 'DIALING') return;
        if (playerId === state.gameData.psychicId) return;
        const val = Math.max(0, Math.min(100, Math.round(Number(action.value))));
        if (!Number.isFinite(val)) return;
        state.gameData.dials[playerId] = val;
        state.playerData[playerId] = { ...state.playerData[playerId], lockedDial: val, submitted: true };
        if (allDialed(state)) resolveWavelengthRound(state);
        break;
      }

      case 'FORCE_WAVELENGTH_RESULTS': {
        if (state.phase !== 'DIALING') return;
        resolveWavelengthRound(state);
        break;
      }

      case 'NEXT_WAVELENGTH_ROUND': {
        if (state.phase !== 'ROUND_RESULTS') return;
        if (state.gameData.round >= state.gameData.totalRounds) {
          state.phase = 'FINAL_RESULTS';
          state.hostData = { message: 'In Sync!' };
          for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
        } else {
          startWavelengthRound(state);
        }
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    if (!state.gameData) return;
    if (state.phase === 'CLUE_GIVING' && playerId === state.gameData.psychicId) {
      voidRound(state, `${state.players[playerId]?.name || 'The Psychic'} left`);
    } else if (state.phase === 'DIALING' && allDialed(state)) {
      resolveWavelengthRound(state);
    }
  },
};

function allDialed(state: GameState) {
  const guessers = seatedIds(state).filter((pid) => pid !== state.gameData.psychicId);
  return waitingFor(state, guessers).every((pid) => state.gameData.dials[pid] !== undefined);
}

/**
 * The next Psychic in the order fixed at the start, skipping anyone who left or whose phone has
 * dropped. If nobody in the order is here, anyone seated.
 */
function nextPsychic(state: GameState): string {
  const order: string[] = state.gameData.psychicOrder?.length ? state.gameData.psychicOrder : seatedIds(state);
  const start = state.gameData.nextPsychic ?? 0;
  for (let i = 0; i < order.length; i++) {
    const idx = (start + i) % order.length;
    if (isPresent(state.players[order[idx]])) {
      state.gameData.nextPsychic = idx + 1;
      return order[idx];
    }
  }
  const fallback = seatedIds(state)[0] || state.playerOrder[0];
  state.gameData.nextPsychic = start + 1;
  return fallback;
}

/** Points are doubled on the last round of a game of two or more. */
export const roundMultiplier = (round: number, totalRounds: number) => (totalRounds > 1 && round >= totalRounds ? LAST_ROUND_MULTIPLIER : 1);
const multiplierOf = (state: GameState) => roundMultiplier(state.gameData.round, state.gameData.totalRounds);

const spectrumOf = (state: GameState) => state.gameData.spectrums[(state.gameData.round - 1) % state.gameData.spectrums.length];

function startWavelengthRound(state: GameState) {
  state.gameData.round++;
  state.gameData.dials = {};
  state.gameData.clue = '';
  const psychicId = nextPsychic(state);
  state.gameData.psychicId = psychicId;

  const spectrum = spectrumOf(state);
  const target = Math.floor(Math.random() * 85) + 8; // 8..92
  state.gameData.target = target;

  state.phase = 'CLUE_GIVING';
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    psychicId,
    psychicName: state.players[psychicId]?.name,
    spectrum,
    multiplier: multiplierOf(state),
    timerStart: Date.now(),
    timerDuration: CLUE_TIME,
    autoAdvanceAt: Date.now() + CLUE_TIME * 1000,
    autoAdvanceAction: 'FORCE_DIALING',
  };

  for (const pid of state.playerOrder) {
    const isPsychic = pid === psychicId;
    state.playerData[pid] = {
      phase: 'CLUE_GIVING',
      round: state.gameData.round,
      totalRounds: state.gameData.totalRounds,
      isPsychic,
      psychicName: state.players[psychicId]?.name,
      spectrum,
      target: isPsychic ? target : null,
      multiplier: multiplierOf(state),
    };
  }
}

function startDialingPhase(state: GameState) {
  state.phase = 'DIALING';
  const { psychicId, target, clue } = state.gameData;
  const spectrum = spectrumOf(state);

  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    psychicId,
    psychicName: state.players[psychicId]?.name,
    spectrum,
    clue,
    multiplier: multiplierOf(state),
    timerStart: Date.now(),
    timerDuration: DIAL_TIME,
    autoAdvanceAt: Date.now() + DIAL_TIME * 1000,
    autoAdvanceAction: 'FORCE_WAVELENGTH_RESULTS',
  };

  for (const pid of state.playerOrder) {
    const isPsychic = pid === psychicId;
    state.playerData[pid] = {
      phase: 'DIALING',
      isPsychic,
      psychicName: state.players[psychicId]?.name,
      spectrum,
      clue,
      target: isPsychic ? target : null,
      lockedDial: null,
      submitted: false,
      multiplier: multiplierOf(state),
    };
  }
}

/** The round is skipped: no clue (timer or the Psychic left), so nobody dials or scores. */
function voidRound(state: GameState, reason: string) {
  const { psychicId } = state.gameData;
  state.phase = 'ROUND_RESULTS';
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    psychicId,
    psychicName: state.players[psychicId]?.name,
    spectrum: spectrumOf(state),
    voided: true,
    voidReason: reason,
    results: {},
    psychicBonus: 0,
    timerStart: Date.now(),
    timerDuration: VOID_TIME,
    autoAdvanceAt: Date.now() + VOID_TIME * 1000,
    autoAdvanceAction: 'NEXT_WAVELENGTH_ROUND',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'ROUND_RESULTS',
      isPsychic: pid === psychicId,
      voided: true,
      spectrum: spectrumOf(state),
      myResult: null,
      message: `${reason}, so this round is skipped.`,
    };
  }
}

function resolveWavelengthRound(state: GameState) {
  state.phase = 'ROUND_RESULTS';
  const { psychicId, target, clue, dials } = state.gameData;
  const spectrum = spectrumOf(state);

  const results: Record<string, { value: number; diff: number; points: number; label: string }> = {};
  const multiplier = multiplierOf(state);

  for (const pid of state.playerOrder) {
    if (pid === psychicId || dials[pid] === undefined) continue;
    const value = dials[pid];
    const diff = Math.abs(value - target);
    const zone = ZONES.find((z) => diff <= z.within);
    const points = zone ? zone.points * multiplier : 0;
    const label = zone ? zone.label : 'Miss';
    if (zone === ZONES[0]) bumpStat(state, 'correct', pid);
    if (state.players[pid]) state.players[pid].score += points;
    results[pid] = { value, diff, points, label };
  }

  // The Psychic scores a share of the guessers' AVERAGE, so a big room doesn't hand the
  // Psychic more points than anyone can win by guessing.
  const scored = Object.values(results);
  const average = scored.length ? scored.reduce((sum, r) => sum + r.points, 0) / scored.length : 0;
  const psychicBonus = Math.round((average * PSYCHIC_SHARE) / 10) * 10;
  if (state.players[psychicId]) state.players[psychicId].score += psychicBonus;

  // The TV lands every guess, then the target, then the points (lib/party/reveal-timelines.ts).
  const reveal = wavelengthReveal(scored.length);
  const resultsTime = revealSeconds(reveal.timeline);
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    psychicId,
    psychicName: state.players[psychicId]?.name,
    psychicBonus,
    spectrum,
    clue,
    target,
    results,
    multiplier,
    zones: ZONES.map((z) => ({ within: z.within, points: z.points * multiplier })),
    revealMs: reveal.timeline[reveal.beats.points],
    timerStart: Date.now(),
    timerDuration: resultsTime,
    autoAdvanceAt: Date.now() + resultsTime * 1000,
    autoAdvanceAction: 'NEXT_WAVELENGTH_ROUND',
  };

  for (const pid of state.playerOrder) {
    const isPsychic = pid === psychicId;
    const r = results[pid];
    state.playerData[pid] = {
      phase: 'ROUND_RESULTS',
      isPsychic,
      target,
      clue,
      spectrum,
      myResult: r || null,
      psychicBonus: isPsychic ? psychicBonus : undefined,
      multiplier,
      message: (isPsychic
        ? `Target was ${target}% — you earned +${psychicBonus} pts from your team!`
        : r
        ? `${r.label} (You guessed ${r.value}%, target was ${target}%) +${r.points} pts`
        : `Target was ${target}%!`) + (multiplier > 1 && (isPsychic || r) ? ' (double points!)' : ''),
    };
  }
}
