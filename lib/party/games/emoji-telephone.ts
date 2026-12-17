import { GameState } from '../types';
import { waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { emojiTimeline, revealSeconds } from './reveal-timing';

// Emoji Telephone: everyone turns a secret phrase into emojis, then the clues go up on the TV one at
// a time and everyone else races to decode each one. Close guesses score, and so does a clue that
// people crack. (It used to be one clue, one guesser and a vote: too short, and most people watched.)

const TRANSLATE_TIME = 60;
const GUESS_TIME = 40;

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

/** A grapheme that is an emoji (or flag, or keycap like 1️⃣), kept whole. */
const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;
/** Letters and digits in any script (full-width, maths bold, Cyrillic, kana, accented) and their marks. */
const LETTERS_AND_NUMBERS = /[\p{L}\p{N}\p{M}]/gu;

/** Keep only emoji and symbols: no letters or numbers in any script, and never half an emoji. */
export function sanitizeEmojiClue(input: string): string {
  const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(input), (g) => g.segment);
  const stripped = graphemes
    .map((g) => (PICTOGRAPHIC.test(g) ? g : g.replace(LETTERS_AND_NUMBERS, '')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  // Cap by grapheme so a multi-codepoint emoji (flags, skin tones, ZWJ) is never cut in half.
  const kept = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stripped), (g) => g.segment);
  return kept.slice(0, MAX_CLUE_GRAPHEMES).join('').trim();
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'and', 'or', 'for', 'with', 'is', 'are', 'was', 'were',
  'my', 'your', 'his', 'her', 'their', 'our', 'it', 'its', 'be', 'by', 'from', 'up', 'as', 'into', 'who', 'that', 'this',
]);

/** Words of a phrase: accents and apostrophes dropped, digits split from letters ("3am" is "3 am"). */
const tokensOf = (text: string) => text
  .normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[’']/g, '')
  .replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')
  .split(/[^a-z0-9]+/)
  .filter(Boolean);

const undouble = (w: string) => (/([b-df-hj-km-np-rtv-y])\1$/.test(w) ? w.slice(0, -1) : w);

/** A rough stem, so word forms match: runs/running → run, liked/liking/like → lik, parties → party. */
export function stemWord(word: string): string {
  if (word.length <= 3 || /^\d+$/.test(word)) return word;
  let w = word;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('ing') && w.length >= 6) w = undouble(w.slice(0, -3));
  else if (w.endsWith('eed')) { /* speed, need: not a past tense */ }
  else if (w.endsWith('ed') && w.length >= 5) w = undouble(w.slice(0, -2));
  else if (/(ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

/** Whether two strings are at most one edit apart (insert, delete, swap a letter, or swap two neighbours). */
function oneEditApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return short.slice(i) === long.slice(i + 1);
}

type Word = { raw: string; stem: string };
const contentWords = (text: string): { all: Word[]; key: Word[] } => {
  const all = tokensOf(text).map((raw) => ({ raw, stem: stemWord(raw) }));
  const key = all.filter((w) => !STOP_WORDS.has(w.raw));
  return { all, key: key.length ? key : all };
};

/** The same word, another form of it, or (for words of 5+ letters) one typo away. */
const sameWord = (a: Word, b: Word) => a.stem === b.stem
  || (a.raw.length >= 5 && b.raw.length >= 5 && (oneEditApart(a.stem, b.stem) || oneEditApart(a.raw, b.raw)));

/**
 * How close a guess is to the phrase, 0 to 1: the F1 score of their words (small words aside),
 * so leaving words out (recall) and adding wrong ones (precision) both cost.
 */
export function guessCloseness(guess: string, phrase: string): number {
  const target = contentWords(phrase);
  const said = contentWords(guess);
  if (!target.key.length || !said.key.length) return 0;
  if (said.all.map((w) => w.raw).join(' ') === target.all.map((w) => w.raw).join(' ')) return 1;
  // Pair each guessed word with a phrase word at most once: exact forms first, then typos.
  const free = target.key.map(() => true);
  let matched = 0;
  const unmatched: Word[] = [];
  for (const w of said.key) {
    const i = target.key.findIndex((t, k) => free[k] && t.stem === w.stem);
    if (i >= 0) { free[i] = false; matched++; } else unmatched.push(w);
  }
  for (const w of unmatched) {
    const i = target.key.findIndex((t, k) => free[k] && sameWord(t, w));
    if (i >= 0) { free[i] = false; matched++; }
  }
  if (!matched) return 0;
  const precision = matched / said.key.length;
  const recall = matched / target.key.length;
  return (2 * precision * recall) / (precision + recall);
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

  /**
   * Stop waiting on someone who left. A clue they already sent still goes up and gets guessed
   * (startGuessing skips clues nobody wrote).
   */
  onPlayerLeft: (state: GameState, _playerId: string) => {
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
      myPoints: pid === clue.authorId ? authorPoints : mine?.points ?? 0,
      myGuess: mine?.guess ?? null,
      myExact: Boolean(mine?.exact),
      // Where your guess ranked, best first (1 = closest).
      myRank: mine ? guesses.indexOf(mine) + 1 : null,
      isAuthor: pid === clue.authorId,
    };
  }
}

function finish(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'Lost in Translation!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
