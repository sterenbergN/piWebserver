import { GameState } from '../types';
import { waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { gameMode } from '../catalog';
import { chainAction, chainPlayerLeft, startChains } from './emoji-chain';
import { guessCloseness, sanitizeEmojiClue } from './emoji-text';
import { emojiTimeline, revealSeconds } from './reveal-timing';

export { guessCloseness, sanitizeEmojiClue };
export { stemWord } from '../emoji-words';

// Emoji Telephone has two modes, picked in the lobby (MODE_PICKER in catalog.ts):
// - Chain (4+ players, the usual one): phrase → emojis → guess → emojis…, then the chains play
//   back on the TV. See emoji-chain.ts.
// - Quick decode (and always with 3 players), below: everyone turns a secret phrase into emojis,
//   then the clues go up on the TV one at a time and everyone else races to decode each one.
//   Close guesses score (early ones a little more), and so does a clue that people crack.

const TRANSLATE_TIME = 60;
const GUESS_TIME = 40;

/** For a clue submitted. */
export const CLUE_POINTS = 200;
/** For a guess that gets the whole phrase. Part of it scores up to PARTIAL_MAX. */
export const EXACT_POINTS = 1000;
const PARTIAL_MAX = 600;
/** To the clue's author for each player who gets at least half the phrase. */
export const CRACKED_POINTS = 250;
/** How much of the phrase counts as cracking the clue. */
const CRACKED_AT = 0.5;

export function guessPoints(closeness: number): number {
  if (closeness >= 1) return EXACT_POINTS;
  return Math.round((closeness * PARTIAL_MAX) / 50) * 50;
}

/** The most a fast guess adds: for the whole phrase, and for a good part of it. */
export const SPEED_BONUS = { exact: 200, partial: 40 };
/** The full bonus until this long after the clue goes up (you have to read it first); it shrinks to nothing at the end. */
const SPEED_GRACE_MS = 4000;

/**
 * The extra for a good guess (half the phrase or more) sent early. Partial guesses score in steps
 * of 50 and earn at most 40 here, so being quick never beats being closer.
 */
export function speedBonus(closeness: number, tookMs: number): number {
  if (closeness < CRACKED_AT) return 0;
  const left = 1 - Math.max(0, tookMs - SPEED_GRACE_MS) / (GUESS_TIME * 1000 - SPEED_GRACE_MS);
  return Math.round((Math.max(0, Math.min(1, left)) * (closeness >= 1 ? SPEED_BONUS.exact : SPEED_BONUS.partial)) / 10) * 10;
}

/** Three players' clues are over in two minutes, so they get three each. */
const quickSets = (players: number) => (players <= 3 ? 3 : 1);

type Clue = {
  id: number; phrase: string; authorId: string; emojis: string; guesses: Record<string, string>;
  /** How long each guess took, in ms. */
  took?: Record<string, number>;
};

const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const nameOf = (state: GameState, pid: string) => state.players[pid]?.name || '?';

export const emojiTelephoneLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const players = seatedIds(state);
    if (gameMode(state.gameType, state.settings?.mode, players.length) === 'chain') {
      await startChains(state);
      return;
    }
    const sets = quickSets(players.length);
    const phrases = await drawGameContent('emojiTelephone', players.length * sets, state.settings?.packs, state);
    state.gameData = { ...state.gameData, mode: 'quick', set: 0, sets, phrases, used: 0 };
    startTranslating(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    if (state.gameData?.mode === 'chain') {
      await chainAction(state, playerId, action);
      return;
    }
    switch (action.type) {
      case 'SUBMIT_EMOJIS': {
        if (state.phase !== 'TRANSLATE') return;
        const emojis = sanitizeEmojiClue(typeof action.emojis === 'string' ? action.emojis : '');
        if (!emojis) return;
        const clue = (state.gameData.clues as Clue[]).find((c) => c.authorId === playerId);
        if (!clue) return;
        if (!clue.emojis && state.players[playerId]) state.players[playerId].score += CLUE_POINTS;
        clue.emojis = emojis;
        state.playerData[playerId] = { ...state.playerData[playerId], submitted: emojis };
        const authors = (state.gameData.clues as Clue[]).map((c) => c.authorId);
        if (waitingFor(state, authors).every((pid) => (state.gameData.clues as Clue[]).find((c) => c.authorId === pid)?.emojis)) startGuessing(state);
        break;
      }

      case 'FORCE_GUESS_PHASE': {
        if (state.phase !== 'TRANSLATE') return;
        startGuessing(state);
        break;
      }

      case 'SUBMIT_GUESS': {
        if (state.phase !== 'GUESS') return;
        const guess = typeof action.guess === 'string' ? action.guess.trim().slice(0, 80) : '';
        const clue = currentClue(state);
        if (!guess || !clue || clue.authorId === playerId || !state.players[playerId] || clue.guesses[playerId]) return;
        clue.guesses[playerId] = guess;
        // The clock's start moves with a pause, so time spent paused doesn't count.
        (clue.took ||= {})[playerId] = Date.now() - state.hostData.timerStart;
        state.playerData[playerId] = { ...state.playerData[playerId], submitted: guess };
        if (waitingFor(state, guessersFor(state, clue)).every((pid) => clue.guesses[pid])) revealClue(state);
        break;
      }

      case 'FORCE_REVEAL': {
        if (state.phase !== 'GUESS') return;
        revealClue(state);
        break;
      }

      case 'NEXT_CLUE': {
        if (state.phase !== 'REVEAL') return;
        state.gameData.at++;
        if (state.gameData.at >= state.gameData.order.length) finish(state);
        else askForGuesses(state);
        break;
      }
    }
  },

  /**
   * Stop waiting on someone who left. A clue they already sent still goes up and gets guessed
   * (startGuessing skips clues nobody wrote).
   */
  onPlayerLeft: async (state: GameState, _playerId: string) => {
    if (state.gameData?.mode === 'chain') {
      await chainPlayerLeft(state);
      return;
    }
    if (!state.gameData?.clues) return;
    if (state.phase === 'TRANSLATE' && allCluesIn(state)) startGuessing(state);
    else if (state.phase === 'GUESS') {
      const clue = currentClue(state);
      if (clue && waitingFor(state, guessersFor(state, clue)).every((pid) => clue.guesses[pid])) revealClue(state);
    }
  },
};

function allCluesIn(state: GameState) {
  const clues = state.gameData.clues as Clue[];
  const authors = seatedIds(state).filter((pid) => clues.some((c) => c.authorId === pid));
  return waitingFor(state, authors).every((pid) => clues.find((c) => c.authorId === pid)?.emojis);
}

/** Everyone gets a phrase to turn into emojis. */
function startTranslating(state: GameState) {
  const g = state.gameData;
  const players = seatedIds(state);
  const phrases: string[] = g.phrases;
  const from: number = g.used;
  g.used += players.length;
  g.set++;
  const clues: Clue[] = players.map((pid, i) => ({ id: i, phrase: phrases[(from + i) % phrases.length], authorId: pid, emojis: '', guesses: {} }));
  state.gameData = { ...g, clues, order: [] as number[], at: 0 };
  state.phase = 'TRANSLATE';
  state.hostData = {
    message: 'Step 1: Turn your phrase into emojis!',
    subMessage: 'Everyone has a secret phrase. Describe it with emojis only; then everyone else tries to decode it.',
    ...(g.sets > 1 ? { round: g.set, totalRounds: g.sets } : {}),
    timerStart: Date.now(),
    timerDuration: TRANSLATE_TIME,
    autoAdvanceAt: Date.now() + TRANSLATE_TIME * 1000,
    autoAdvanceAction: 'FORCE_GUESS_PHASE',
  };
  for (const pid of state.playerOrder) {
    const clue = clues.find((c) => c.authorId === pid);
    state.playerData[pid] = clue ? { phase: 'TRANSLATE', prompt: clue.phrase, submitted: null } : { phase: 'TRANSLATE', watching: true, submitted: true };
  }
}

const currentClue = (state: GameState): Clue | undefined => state.gameData.clues[state.gameData.order[state.gameData.at]];
const guessersFor = (state: GameState, clue: Clue) => seatedIds(state).filter((pid) => pid !== clue.authorId);

function startGuessing(state: GameState) {
  // A clue nobody wrote has nothing to decode, so it's skipped. The rest go up in a shuffled order.
  const ready = (state.gameData.clues as Clue[]).filter((c) => c.emojis).map((c) => c.id);
  for (let i = ready.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ready[i], ready[j]] = [ready[j], ready[i]];
  }
  state.gameData.order = ready;
  state.gameData.at = 0;
  if (!ready.length) finish(state);
  else askForGuesses(state);
}

function askForGuesses(state: GameState) {
  const clue = currentClue(state)!;
  const number = state.gameData.at + 1;
  const total = state.gameData.order.length;
  state.phase = 'GUESS';
  state.hostData = {
    message: `Clue ${number} of ${total}`,
    subMessage: `Everyone but ${nameOf(state, clue.authorId)}: what’s the phrase? Type your guess on your phone.`,
    round: number,
    totalRounds: total,
    emojis: clue.emojis,
    authorId: clue.authorId,
    authorName: nameOf(state, clue.authorId),
    timerStart: Date.now(),
    timerDuration: GUESS_TIME,
    autoAdvanceAt: Date.now() + GUESS_TIME * 1000,
    autoAdvanceAction: 'FORCE_REVEAL',
  };
  for (const pid of state.playerOrder) {
    const isAuthor = pid === clue.authorId;
    state.playerData[pid] = {
      phase: 'GUESS',
      round: number,
      totalRounds: total,
      emojis: clue.emojis,
      authorName: nameOf(state, clue.authorId),
      isAuthor,
      // The author has nothing to send, so no one waits on them.
      submitted: isAuthor ? true : null,
    };
  }
}

function revealClue(state: GameState) {
  const clue = currentClue(state)!;
  let cracked = 0;
  const guesses = Object.entries(clue.guesses)
    .filter(([pid]) => state.players[pid])
    .map(([pid, guess]) => {
      const closeness = guessCloseness(guess, clue.phrase);
      const points = guessPoints(closeness);
      const bonus = speedBonus(closeness, clue.took?.[pid] ?? Infinity);
      state.players[pid].score += points + bonus;
      if (closeness >= 1) bumpStat(state, 'exact', pid);
      if (closeness >= CRACKED_AT) cracked++;
      return { playerId: pid, name: nameOf(state, pid), guess, points, bonus, exact: closeness >= 1 };
    })
    .sort((a, b) => b.points - a.points || b.bonus - a.bonus);
  const authorPoints = cracked * CRACKED_POINTS;
  if (state.players[clue.authorId]) state.players[clue.authorId].score += authorPoints;
  if (cracked) bumpStat(state, 'cracked', clue.authorId, cracked);

  const number = state.gameData.at + 1;
  const total = state.gameData.order.length;
  const reveal = { phrase: clue.phrase, emojis: clue.emojis, authorId: clue.authorId, authorName: nameOf(state, clue.authorId), authorPoints, cracked, guesses };
  // The TV shows the guesses worst to best, then the phrase, then the points (reveal-timing.ts).
  const revealTimeline = emojiTimeline(guesses.length);
  const seconds = revealSeconds(revealTimeline, 6);
  state.phase = 'REVEAL';
  state.hostData = {
    message: `Clue ${number} of ${total}`,
    round: number,
    totalRounds: total,
    reveal,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_CLUE',
  };
  for (const pid of state.playerOrder) {
    const mine = guesses.find((g) => g.playerId === pid);
    state.playerData[pid] = {
      phase: 'REVEAL',
      round: number,
      totalRounds: total,
      reveal,
      myPoints: pid === clue.authorId ? authorPoints : (mine ? mine.points + mine.bonus : 0),
      myBonus: mine?.bonus ?? 0,
      myGuess: mine?.guess ?? null,
      myExact: Boolean(mine?.exact),
      // Where your guess ranked, best first (1 = closest).
      myRank: mine ? guesses.indexOf(mine) + 1 : null,
      isAuthor: pid === clue.authorId,
    };
  }
}

/** Another set if this room has one coming, or the end. */
function finish(state: GameState) {
  if (state.gameData.set < state.gameData.sets) { startTranslating(state); return; }
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'Lost in Translation!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
