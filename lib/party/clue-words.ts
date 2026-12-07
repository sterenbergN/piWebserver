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

/**
 * Why a clue can't be used, or null when it can. A clue is one word, not on the
 * board, not part of a board word ("STAR" for STARFISH), and not a board word with
 * bits added on ("WHALES", "SPACESHIP"). Revealed words count too.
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
    // Every part of a board word ("ICE CREAM" has ICE and CREAM) is off limits as well.
    for (const part of [w, ...w.split(/[\s-]+/)]) {
      if (part.length < 2) continue;
      if (part === clue || part.includes(clue)) return `That’s part of ${w}.`;
      if (part.length >= 3 && (clue.startsWith(part) || clue.endsWith(part))) return `Too close to ${w}.`;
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
