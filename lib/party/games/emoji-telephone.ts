import { GameState } from '../types';
import { waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';

// Emoji Telephone: everyone turns a secret phrase into emojis, then the clues go up on the TV one at
// a time and everyone else races to decode each one. Close guesses score, and so does a clue that
// people crack. (It used to be one clue, one guesser and a vote: too short, and most people watched.)

const TRANSLATE_TIME = 60;
const GUESS_TIME = 40;
const REVEAL_TIME = 12;

const MAX_CLUE_GRAPHEMES = 20;

/** For a clue submitted. */
export const CLUE_POINTS = 200;
/** For a guess that gets the whole phrase. Part of it scores up to PARTIAL_MAX. */
export const EXACT_POINTS = 1000;
const PARTIAL_MAX = 600;
/** To the clue's author for each player who gets at least half the phrase. */
export const CRACKED_POINTS = 250;
/** How much of the phrase counts as cracking the clue. */
const CRACKED_AT = 0.5;

/** Strip ASCII letters and numbers so the clue is purely emojis & symbols. */
export function sanitizeEmojiClue(input: string): string {
  const stripped = input.replace(/[a-zA-Z0-9]/g, '').replace(/\s+/g, ' ').trim();
  // Cap by grapheme so a multi-codepoint emoji (flags, skin tones, ZWJ) is never cut in half.
  const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stripped), (g) => g.segment);
  return graphemes.slice(0, MAX_CLUE_GRAPHEMES).join('').trim();
}

const STOP_WORDS = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'and', 'or', 'for', 'with', 'is', 'are', 'my', 'your', 'his', 'her', 'their', 'it', 'its', 'be', 'by', 'from', 'up']);
const wordsOf = (text: string) => text
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/)
  .filter(Boolean)
  .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

/** How much of the phrase a guess got, 0 to 1: the share of the phrase's words (small words aside) it has. */
export function guessCloseness(guess: string, phrase: string): number {
  const all = wordsOf(phrase);
  const key = all.filter((w) => !STOP_WORDS.has(w));
  const target = key.length ? key : all;
  if (!target.length) return 0;
  const guessed = wordsOf(guess);
  if (guessed.join(' ') === all.join(' ')) return 1;
  const said = new Set(guessed);
  return target.filter((w) => said.has(w)).length / target.length;
}

export function guessPoints(closeness: number): number {
  if (closeness >= 1) return EXACT_POINTS;
  return Math.round((closeness * PARTIAL_MAX) / 50) * 50;
}

type Clue = { id: number; phrase: string; authorId: string; emojis: string; guesses: Record<string, string> };

const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const nameOf = (state: GameState, pid: string) => state.players[pid]?.name || '?';

export const emojiTelephoneLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const players = seatedIds(state);
    const phrases = await drawGameContent('emojiTelephone', players.length, state.settings?.packs, state);
    const clues: Clue[] = players.map((pid, i) => ({ id: i, phrase: phrases[i % phrases.length], authorId: pid, emojis: '', guesses: {} }));

    state.gameData = { ...state.gameData, clues, order: [] as number[], at: 0 };
    state.phase = 'TRANSLATE';
    state.hostData = {
      message: 'Step 1: Turn your phrase into emojis!',
      subMessage: 'Everyone has a secret phrase. Describe it with emojis only; then everyone else tries to decode it.',
      timerStart: Date.now(),
      timerDuration: TRANSLATE_TIME,
      autoAdvanceAt: Date.now() + TRANSLATE_TIME * 1000,
      autoAdvanceAction: 'FORCE_GUESS_PHASE',
    };
    for (const pid of state.playerOrder) {
      const clue = clues.find((c) => c.authorId === pid);
      state.playerData[pid] = clue ? { phase: 'TRANSLATE', prompt: clue.phrase, submitted: null } : { phase: 'TRANSLATE', watching: true, submitted: true };
    }
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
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
};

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
      state.players[pid].score += points;
      if (closeness >= 1) bumpStat(state, 'exact', pid);
      if (closeness >= CRACKED_AT) cracked++;
      return { playerId: pid, name: nameOf(state, pid), guess, points, exact: closeness >= 1 };
    })
    .sort((a, b) => b.points - a.points);
  const authorPoints = cracked * CRACKED_POINTS;
  if (state.players[clue.authorId]) state.players[clue.authorId].score += authorPoints;
  if (cracked) bumpStat(state, 'cracked', clue.authorId, cracked);

  const number = state.gameData.at + 1;
  const total = state.gameData.order.length;
  const reveal = { phrase: clue.phrase, emojis: clue.emojis, authorName: nameOf(state, clue.authorId), authorPoints, cracked, guesses };
  state.phase = 'REVEAL';
  state.hostData = {
    message: `Clue ${number} of ${total}`,
    round: number,
    totalRounds: total,
    reveal,
    timerStart: Date.now(),
    timerDuration: REVEAL_TIME,
    autoAdvanceAt: Date.now() + REVEAL_TIME * 1000,
    autoAdvanceAction: 'NEXT_CLUE',
  };
  for (const pid of state.playerOrder) {
    const mine = guesses.find((g) => g.playerId === pid);
    state.playerData[pid] = {
      phase: 'REVEAL',
      round: number,
      totalRounds: total,
      reveal,
      myPoints: pid === clue.authorId ? authorPoints : mine?.points ?? 0,
      isAuthor: pid === clue.authorId,
    };
  }
}

function finish(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'Lost in Translation!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
