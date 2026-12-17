// Clue Crew's shared rules: what a clue may be, and the team names and colours.
// Used by the game on the server and by the phone (to explain a clue it won't
// take before it's sent), so no server imports here.

export type Team = 0 | 1;
/** Who a card belongs to: a team, nobody, or the one word that loses the game. */
export type CardOwner = Team | 'blank' | 'trap';

export const TEAMS = [
  { name: 'Waves', emoji: '🌊', color: 'var(--party-cyan)' },
  { name: 'Sparks', emoji: '⚡', color: 'var(--party-yellow)' },
] as const;

export const teamLabel = (team: Team) => `${TEAMS[team].emoji} ${TEAMS[team].name}`;

export const BOARD_SIZE = 25;
/** Cards for the team that goes first, the other team, blanks; plus the one trap. */
export const FIRST_TEAM_CARDS = 9;
export const SECOND_TEAM_CARDS = 8;
export const BLANK_CARDS = 7;

export const MAX_CLUE_LENGTH = 20;
export const MAX_CLUE_COUNT = 9;

/** The clue as it's shown: trimmed, capitals. */
export const cleanClue = (raw: unknown) => (typeof raw === 'string' ? raw.trim().toUpperCase() : '');

const ONE_WORD = /^\p{L}+(?:'\p{L}+)?$/u;

/** Endings that make the same word ("WHALE" + S, "DANCE" → "DANCING", "SUN" → "SUNNY"). */
const ENDINGS = ['S', 'ES', 'ED', 'ING', 'ER', 'Y'] as const;
/** A compound only counts when the board word is a real word of 4+ letters and so is what's added. */
const COMPOUND_PART = 4;
const COMPOUND_REST = 3;

/** The word with each common ending, allowing for a dropped E ("DANCE" → "DANCING"), a doubled last letter ("RUN" → "RUNNER") and Y → I ("PARTY" → "PARTIES"). */
function inflections(word: string): string[] {
  const out: string[] = [];
  for (const end of ENDINGS) {
    out.push(word + end);
    if (word.endsWith('E') && end !== 'S') out.push(word.slice(0, -1) + end);
    if (/[^AEIOU][AEIOU][^AEIOUWXY]$/.test(word) && end !== 'S' && end !== 'ES') out.push(word + word.slice(-1) + end);
    if (/[^AEIOU]Y$/.test(word) && (end === 'ES' || end === 'ED' || end === 'ER')) out.push(word.slice(0, -1) + 'I' + end);
  }
  return out;
}

/** Whether `long` is `short` with a whole word of its own stuck on the front or back ("FIREMAN" = FIRE + MAN). */
function compoundOf(long: string, short: string): boolean {
  if (short.length < COMPOUND_PART || long.length < short.length + COMPOUND_REST) return false;
  return long.startsWith(short) || long.endsWith(short);
}

/**
 * Why a clue can't be used, or null when it can. A clue is one word and it can't be:
 * - a board word (or one word of a two-word card like ICE CREAM);
 * - a board word with a common ending, or a board word's stem ("WHALES" for WHALE, "WHALE" for WHALES);
 * - a compound with a board word of 4+ letters as a whole part, either way round ("FIREMAN"
 *   for FIRE, "STAR" for STARFISH).
 * Everyday words that merely contain a short board word are fine: OPEN (PEN), POLICE (ICE),
 * PLANET (NET), FLIGHT (LIGHT), FELINE (LINE), HOT (HOTEL), SEA (SEAL). Revealed words count too.
 */
export function clueProblem(raw: unknown, boardWords: string[]): string | null {
  const clue = cleanClue(raw);
  if (!clue) return 'Type a clue.';
  if (/\s/.test(clue)) return 'One word only.';
  if (!ONE_WORD.test(clue)) return 'Letters only: no numbers, spaces or symbols.';
  if (clue.length > MAX_CLUE_LENGTH) return `Keep it under ${MAX_CLUE_LENGTH + 1} letters.`;
  for (const word of boardWords) {
    const w = word.trim().toUpperCase();
    if (!w) continue;
    if (w === clue) return `${w} is on the board.`;
    const parts = w.split(/[\s-]+/).filter(Boolean);
    for (const part of parts) {
      if (part === clue) return `That’s part of ${w}.`;
      if (inflections(part).includes(clue) || inflections(clue).includes(part)) return `Too close to ${w}.`;
      if (compoundOf(clue, part)) return `Too close to ${w}.`;
      if (compoundOf(part, clue)) return `That’s part of ${w}.`;
    }
  }
  return null;
}

/** Why a number can't go with a clue, or null. `left` is how many words the team still has. */
export function countProblem(raw: unknown, left = MAX_CLUE_COUNT): string | null {
  const n = Number(raw);
  const max = Math.max(1, Math.min(MAX_CLUE_COUNT, left));
  if (!Number.isInteger(n) || n < 1) return 'Pick how many words it goes with.';
  if (n > max) return max < MAX_CLUE_COUNT ? `Your team only has ${max} word${max === 1 ? '' : 's'} left.` : `At most ${MAX_CLUE_COUNT}.`;
  return null;
}
