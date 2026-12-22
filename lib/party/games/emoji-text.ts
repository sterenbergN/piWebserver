// Emoji Telephone's text rules, shared by its two modes: what counts as an emoji clue, and how
// close a guess is to a phrase. Pure functions.

import { stemWord } from '../emoji-words';

const MAX_CLUE_GRAPHEMES = 20;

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
