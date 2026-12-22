import { GameState } from '../types';
import { waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { revealSeconds, wavelengthReveal } from '../reveal-timelines';
import { openLiveDials, releaseLiveDial, settleLiveDials, syncLiveDials } from '../live-dials';
import { MISS, SOLO_BONUS, ZONES, heroBonus, teamNeedle, zoneLabel, zoneOf } from '../mind-meter';

// Mind Meter (id `wavelength`). Everyone writes a clue at the same time, each for their own hidden
// spot on their own scale. Then one round per clue: the room drags one shared needle (the average
// of everyone's spot, live on the TV: lib/party/live-dials.ts) to where they think it sits.
//
// Writing together is what lets everyone give a clue, even with 16: one minute for the lot, then
// about 40 seconds a clue, instead of the room watching one person think 16 times.
//
// Points: the needle's zone pays everyone, the clue-giver included. A guesser whose own spot was in
// a better zone than the needle gets a bonus on top, bigger the more the team was talked away from it. The last round counts double.

export const CLUE_TIME = 60;
const DIAL_TIME = 35;
/** From this many players the guessing is shorter, so a full room still finishes in about 12 minutes. */
const BIG_ROOM = 13;
const BIG_DIAL_TIME = 30;
const VOID_TIME = 6;
/** The last round's title card covers the TV this long, so its clock starts after it. */
const LAST_CARD_MS = 2600;
/** Never more rounds than this (a full room, once each). */
export const MAX_ROUNDS = 16;
/** The last round is worth this many times the points. */
export const LAST_ROUND_MULTIPLIER = 2;
export const CLUE_NUMBER_ERROR = 'No numbers in your clue. Describe it in words!';

/** Clues can't give the target away as a number. */
export const clueHasNumber = (clue: string) => /[\p{N}%٪％]/u.test(clue);

/** One player's clue: which scale, where the hidden spot is, and what they wrote. */
interface Turn { pid: string; spectrum: [string, string]; target: number; clue: string; played: boolean }

/**
 * How many times everyone gives a clue: the host's rounds setting, else once (twice with only two
 * players, so a game isn't over in two). Always the same number for everyone.
 */
export function wavelengthLaps(players: number, settingRounds?: number): number {
  const laps = settingRounds ?? (players < 3 ? 2 : 1);
  return Math.max(1, Math.min(laps, Math.floor(MAX_ROUNDS / Math.max(1, players))));
}
export const wavelengthRounds = (players: number, settingRounds?: number) => players * wavelengthLaps(players, settingRounds);

const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const nameOf = (state: GameState, pid: string) => state.players[pid]?.name || 'Someone';

export const wavelengthLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 2) return;
    const players = seatedIds(state);
    const laps = wavelengthLaps(players.length, state.settings?.rounds);
    // Phones and the TV read a spectrum as [left, right].
    const spectrums = (await drawGameContent('wavelengthSpectrums', players.length * laps, state.settings?.packs, state)).map((sp) => [sp.left, sp.right]);
    state.gameData = {
      round: 0,
      totalRounds: players.length * laps,
      lap: 0,
      laps,
      spectrums,
      turns: [] as Turn[],
      psychicId: '',
      target: 50,
      clue: '',
      dials: {} as Record<string, number>,
    };
    startWriting(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_CLUE': {
        if (state.phase !== 'CLUE_GIVING') return;
        const turn = turnsOf(state).find((t) => t.pid === playerId);
        if (!turn) return;
        const clue = typeof action.clue === 'string' ? action.clue.trim() : '';
        if (!clue) return;
        const prev = state.playerData[playerId] || {};
        if (clueHasNumber(clue)) {
          state.playerData[playerId] = { ...prev, clueError: CLUE_NUMBER_ERROR, clueRejected: (prev.clueRejected || 0) + 1 };
          return;
        }
        // Sending again before everyone's done replaces it.
        turn.clue = clue;
        state.playerData[playerId] = { ...prev, clueError: undefined, clueSent: clue, submitted: true };
        if (everyoneWrote(state)) startNextRound(state);
        break;
      }

      case 'FORCE_DIALING': {
        if (state.phase !== 'CLUE_GIVING') return;
        // Time's up: anyone without a clue misses their turn, but still guesses.
        if (!upcoming(state).length) voidLap(state, 'Nobody wrote a clue');
        else startNextRound(state);
        break;
      }

      case 'SUBMIT_DIAL': {
        if (state.phase !== 'DIALING' || !guessersOf(state).includes(playerId)) return;
        if (typeof action.value !== 'number' || !Number.isFinite(action.value)) return;
        const value = Math.max(0, Math.min(100, Math.round(action.value)));
        state.gameData.dials[playerId] = value;
        state.playerData[playerId] = { ...state.playerData[playerId], lockedDial: value, submitted: true };
        syncLiveDials(state);
        if (allLocked(state)) resolveRound(state);
        break;
      }

      case 'SUBMIT_DIAL_UNLOCK': {
        if (state.phase !== 'DIALING') return;
        const value = state.gameData.dials[playerId];
        if (value === undefined) return;
        delete state.gameData.dials[playerId];
        state.playerData[playerId] = { ...state.playerData[playerId], lockedDial: null, submitted: false };
        releaseLiveDial(state, playerId, value);
        break;
      }

      case 'FORCE_WAVELENGTH_RESULTS': {
        if (state.phase !== 'DIALING') return;
        resolveRound(state);
        break;
      }

      case 'NEXT_WAVELENGTH_ROUND': {
        if (state.phase !== 'ROUND_RESULTS') return;
        startNextRound(state);
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    if (!state.gameData) return;
    if (state.phase === 'CLUE_GIVING') {
      if (everyoneWrote(state)) startNextRound(state);
    } else if (state.phase === 'DIALING') {
      // The clue-giver leaving changes nothing: their clue is already up.
      delete state.gameData.dials[playerId];
      syncLiveDials(state);
      if (allLocked(state)) resolveRound(state);
    }
  },
};

const turnsOf = (state: GameState): Turn[] => state.gameData.turns || [];
const guessersOf = (state: GameState) => seatedIds(state).filter((pid) => pid !== state.gameData.psychicId);

/** This lap's clues still to play, in seat order. A player who left takes theirs with them. */
const upcoming = (state: GameState) => turnsOf(state).filter((t) => t.clue && !t.played && state.players[t.pid] && !state.players[t.pid].left);

function everyoneWrote(state: GameState) {
  const writers = seatedIds(state);
  return waitingFor(state, writers).every((pid) => turnsOf(state).find((t) => t.pid === pid)?.clue);
}

function allLocked(state: GameState) {
  return waitingFor(state, guessersOf(state)).every((pid) => state.gameData.dials[pid] !== undefined);
}

/** Everyone gets a scale and a hidden spot, and writes a clue for it. */
function startWriting(state: GameState) {
  const gd = state.gameData;
  const writers = seatedIds(state);
  gd.lap = (gd.lap || 0) + 1;
  gd.dials = {};
  gd.psychicId = '';
  gd.turns = writers.map((pid, i): Turn => ({
    pid,
    spectrum: gd.spectrums[((gd.spectrumsUsed || 0) + i) % gd.spectrums.length],
    target: Math.floor(Math.random() * 85) + 8, // 8..92
    clue: '',
    played: false,
  }));
  gd.spectrumsUsed = (gd.spectrumsUsed || 0) + writers.length;

  state.phase = 'CLUE_GIVING';
  const now = Date.now();
  state.hostData = {
    lap: gd.lap,
    timerStart: now,
    timerDuration: CLUE_TIME,
    autoAdvanceAt: now + CLUE_TIME * 1000,
    autoAdvanceAction: 'FORCE_DIALING',
  };
  for (const pid of state.playerOrder) {
    const turn = turnsOf(state).find((t) => t.pid === pid);
    state.playerData[pid] = { phase: 'CLUE_GIVING', isPsychic: true, spectrum: turn?.spectrum, target: turn?.target, clueSent: null, submitted: false };
  }
}

/** The next clue goes up on the TV; with none left, another lap of writing, or the end. */
function startNextRound(state: GameState) {
  const gd = state.gameData;
  const queue = upcoming(state);
  if (seatedIds(state).length < 2 || !queue.length) {
    if (seatedIds(state).length >= 2 && gd.lap < gd.laps) startWriting(state);
    else finish(state);
    return;
  }
  const turn = queue[0];
  turn.played = true;
  // Missed and departed turns shorten the game, so "Round 3 of 7" and the double last round stay true.
  gd.round++;
  const lapsAhead = Math.max(0, (gd.laps || 1) - gd.lap);
  gd.totalRounds = gd.round + (queue.length - 1) + lapsAhead * seatedIds(state).length;
  gd.multiplier = roundMultiplier(gd.round, gd.totalRounds);
  gd.psychicId = turn.pid;
  gd.target = turn.target;
  gd.clue = turn.clue;
  gd.spectrum = turn.spectrum;
  gd.dials = {};

  // Who missed their turn, said once as the lap's first clue goes up.
  const firstOfLap = turnsOf(state).filter((t) => t.played).length === 1;
  const noClue = firstOfLap ? turnsOf(state).filter((t) => !t.clue && !state.players[t.pid]?.left).map((t) => nameOf(state, t.pid)) : [];

  const seconds = seatedIds(state).length >= BIG_ROOM ? BIG_DIAL_TIME : DIAL_TIME;
  const start = Date.now() + (gd.multiplier > 1 ? LAST_CARD_MS : 0);
  state.phase = 'DIALING';
  state.hostData = {
    round: gd.round,
    totalRounds: gd.totalRounds,
    psychicId: turn.pid,
    psychicName: nameOf(state, turn.pid),
    spectrum: turn.spectrum,
    clue: turn.clue,
    multiplier: gd.multiplier,
    noClue,
    timerStart: start,
    timerDuration: seconds,
    autoAdvanceAt: start + seconds * 1000,
    autoAdvanceAction: 'FORCE_WAVELENGTH_RESULTS',
  };
  for (const pid of state.playerOrder) {
    const isPsychic = pid === turn.pid;
    state.playerData[pid] = {
      phase: 'DIALING',
      isPsychic,
      psychicName: nameOf(state, turn.pid),
      spectrum: turn.spectrum,
      clue: turn.clue,
      target: isPsychic ? turn.target : null,
      lockedDial: null,
      submitted: false,
      multiplier: gd.multiplier,
    };
  }
  openLiveDials(state);
}

/** Points are doubled on the last round of a game of two or more. */
export const roundMultiplier = (round: number, totalRounds: number) => (totalRounds > 1 && round >= totalRounds ? LAST_ROUND_MULTIPLIER : 1);

/** Nobody wrote anything: say so, and move on without a round. */
function voidLap(state: GameState, reason: string) {
  state.phase = 'ROUND_RESULTS';
  const now = Date.now();
  state.hostData = {
    voided: true,
    voidReason: reason,
    results: {},
    timerStart: now,
    timerDuration: VOID_TIME,
    autoAdvanceAt: now + VOID_TIME * 1000,
    autoAdvanceAction: 'NEXT_WAVELENGTH_ROUND',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'ROUND_RESULTS', voided: true, message: `${reason}, so nobody scores.` };
  }
}

export interface MeterResult { value: number; zone: number; label: string; bonus: number; points: number }

/**
 * What a round pays. The needle's zone pays `teamPoints` to everyone. A guesser whose own spot was in a
 * better zone gets a bonus on top (heroBonus). With only one guesser they are the needle, so a
 * bullseye earns them SOLO_BONUS instead (or a two-player game would always end level).
 */
export function scoreMeter(dials: Record<string, number>, target: number, multiplier: number) {
  const needle = teamNeedle(Object.values(dials));
  const teamZone = needle === null ? MISS : zoneOf(needle, target);
  const teamPoints = (ZONES[teamZone]?.points ?? 0) * multiplier;
  const alone = Object.keys(dials).length === 1;
  const results: Record<string, MeterResult> = {};
  for (const [pid, value] of Object.entries(dials)) {
    const zone = zoneOf(value, target);
    const own = alone
      ? (zone === 0 ? SOLO_BONUS : 0)
      : (needle !== null && zone < teamZone ? heroBonus(Math.abs(value - target), Math.abs(needle - target)) : 0);
    const bonus = own * multiplier;
    results[pid] = { value, zone, label: zoneLabel(zone), bonus, points: teamPoints + bonus };
  }
  return { needle, teamZone, teamPoints, results };
}

function resolveRound(state: GameState) {
  const { psychicId, target, clue, spectrum, multiplier } = state.gameData;
  // Locked spots, and where everyone else had theirs when the clock ran out.
  const { needle, teamZone, teamPoints, results } = scoreMeter(settleLiveDials(state), target, multiplier);
  const heroes = Object.keys(results).filter((pid) => results[pid].bonus > 0).sort((a, b) => results[b].bonus - results[a].bonus);

  for (const pid of seatedIds(state)) state.players[pid].score += teamPoints + (results[pid]?.bonus ?? 0);
  for (const [pid, r] of Object.entries(results)) if (r.zone === 0) bumpStat(state, 'correct', pid);
  for (const pid of heroes) bumpStat(state, 'listened', pid);
  if (teamZone === 0) bumpStat(state, 'clearClue', psychicId);

  const reveal = wavelengthReveal(heroes.length > 0);
  const seconds = revealSeconds(reveal.timeline);
  state.phase = 'ROUND_RESULTS';
  const now = Date.now();
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    psychicId,
    psychicName: nameOf(state, psychicId),
    spectrum,
    clue,
    target,
    needle,
    teamZone,
    teamPoints,
    results,
    heroes,
    multiplier,
    revealMs: reveal.timeline[reveal.timeline.length - 1],
    timerStart: now,
    timerDuration: seconds,
    autoAdvanceAt: now + seconds * 1000,
    autoAdvanceAction: 'NEXT_WAVELENGTH_ROUND',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'ROUND_RESULTS', isPsychic: pid === psychicId, target, clue, spectrum, myResult: results[pid] || null };
  }
}

function finish(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'In Sync!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
