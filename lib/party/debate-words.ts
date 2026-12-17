// Debate Duel's shared rules, used by the game (server) and its screens: which
// words can be switched, the spectator and convert points the results show, and
// where each person stands on the TV's crowd floor.

export const MAX_SWITCH_WORD = 24;

/**
 * Filler words not worth switching. Words that change the meaning stay
 * switchable ("We need more spiders" → "We need hotter spiders").
 */
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'was', 'were', 'its', 'our', 'your', 'their', 'than', 'then', 'that', 'this', 'these', 'those',
  'with', 'from', 'into', 'onto', 'have', 'has', 'had', 'been', 'being', 'but', 'who', 'what', 'which', 'does', 'did',
]);

/** Split a proposition into words, keeping punctuation attached so it reads back the same. */
export const toWords = (text: string) => text.split(' ').filter(Boolean);

/** A word without the punctuation around it. */
export const wordCore = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Whether a word of the proposition can be switched. */
export function isSwitchable(word: string): boolean {
  const c = wordCore(word);
  return c.length >= 3 && !STOP_WORDS.has(c.toLowerCase());
}

/** Swap one word, keeping the punctuation around it ("pizza?" -> "toasters?"). */
export function switchWord(words: string[], index: number, replacement: string): string[] {
  const word = words[index];
  const c = wordCore(word);
  const start = word.indexOf(c);
  const next = [...words];
  next[index] = word.slice(0, start) + replacement + word.slice(start + c.length);
  return next;
}

/** A replacement word as typed: letters, digits, spaces, apostrophes and hyphens only. */
export function cleanSwitchWord(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_SWITCH_WORD);
}

/** To a debater, for each person who crossed to their side during their speech. */
export const CONVERT_POINTS = 100;
/** To each spectator standing with the winner at the verdict. */
export const WINNING_SIDE_POINTS = 100;

export type FloorGroup = 'pro' | 'con' | 'mid';
/** Columns per group: the side zones are twice as wide as the undecided middle. */
const FLOOR_COLUMNS: Record<FloorGroup, number> = { pro: 4, con: 4, mid: 3 };

/**
 * Where the i-th person of a group stands on the crowd floor, in % of its width and height:
 * rows filling in from the outer edge of their side (or the middle), one spot per person.
 * The floor is Pro (0–40%), undecided (40–60%), Con (60–100%); a spot is ~9% wide and ~31% tall.
 */
export function floorSpot(group: FloorGroup, i: number): { left: number; top: number } {
  const cols = FLOOR_COLUMNS[group];
  const col = i % cols;
  const row = Math.floor(i / cols);
  const left = group === 'pro' ? 5 + col * 9.5 : group === 'con' ? 95 - col * 9.5 : 43.5 + col * 6.5;
  return { left, top: 5 + (row % 3) * 31 };
}
