// The Crypt's puzzles and odds: what each of its eight mini-games asks and pays. Pure functions
// and numbers (randomness comes in as `rng`), so tests can pin them. The rules that use them are
// in trivia-death.ts, and the ids are the old mini-game ids (saved rooms use them).

export type Rng = () => number;

export type MiniGame = 'spin' | 'math' | 'password' | 'memory' | 'hotpotato' | 'scramble' | 'reaction' | 'auction';
export const MINI_GAMES: MiniGame[] = ['spin', 'math', 'password', 'memory', 'hotpotato', 'scramble', 'reaction', 'auction'];

export const MINI_GAME_NAMES: Record<MiniGame, string> = {
  spin:      'Grave Robbers',
  math:      'The Skull Lock',
  password:  'Five Doors',
  memory:    'The Séance',
  hotpotato: 'The Knocking Coffin',
  scramble:  'The Epitaph',
  reaction:  'The Falling Gate',
  auction:   'The Ferryman’s Fare',
};

/** The whole game in one line, on the TV and the phones. */
export const MINI_GAME_HOW: Record<MiniGame, string> = {
  spin:      'The longer you dig, the more gold you take. Climb out before the dead wake up.',
  math:      'Tap the skulls that add up to the number on the lock.',
  password:  'Only one door leads out. Every clue is true.',
  memory:    'Remember where each symbol is. The spirits will ask for one.',
  hotpotato: 'Keep the coffin for cash at every knock, or shove it at someone. It will open on somebody.',
  scramble:  'Put the letters on the tombstone back in order.',
  reaction:  'Tap when the gate DROPS, not for a bat. Jump early and you’re flattened. If nobody does, the slowest is.',
  auction:   'Pay the ferryman. The smallest fare is left behind, and every fare is spent.',
};

/** The lines that differ for someone down there alone. */
export const SOLO_HOW: Partial<Record<MiniGame, string>> = {
  reaction: 'Tap within a second of the gate DROPPING. Bats don’t count.',
  auction:  'The ferryman has a secret price. Offer at least that much to cross. Your fare is spent.',
};

const pick = <T>(list: readonly T[], rng: Rng): T => list[Math.floor(rng() * list.length)];

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A mini-game that works for this many players (the coffin needs someone to shove it at), one
 * this game hasn't played yet while there are any.
 */
export function pickMiniGame(floorCount: number, played: readonly MiniGame[] = [], rng: Rng = Math.random): MiniGame {
  const fits = MINI_GAMES.filter((g) => g !== 'hotpotato' || floorCount >= 2);
  const fresh = fits.filter((g) => !played.includes(g));
  return pick(fresh.length ? fresh : fits, rng);
}

// ─── Grave Robbers ('spin') ────────────────────────────────────────────────────
// Everyone digs together. Each scoop is worth more and more likely to wake the dead, who take
// everyone still in the grave. The first scoop is safe; the way out opens after the second.

/** What you're holding after each scoop (index = scoops dug). */
export const GRAVE_GOLD = [0, 50, 200, 400, 700, 1100];
/** The chance that digging scoop n wakes the dead. */
export const GRAVE_RISK = [0, 0, 0.1, 0.15, 0.2, 0.3];
export const GRAVE_SCOOPS = GRAVE_GOLD.length - 1;
/** Nobody climbs out before this many scoops. */
export const GRAVE_MIN_SCOOPS = 2;
export const GRAVE_SCOOP_MS = 2700;

// ─── The Knocking Coffin ('hotpotato') ─────────────────────────────────────────
// At each knock it may open on whoever has it. If it stays shut they're paid, more each time.

/** The chance it opens at each knock; the last one always does, so it ends within the time. */
export const COFFIN_RISK = [0.1, 0.2, 0.35, 0.55, 1];
export const COFFIN_CASH = [100, 150, 200, 300, 0];
export const COFFIN_KNOCK_MS = 3300;

// ─── The Skull Lock ('math') ───────────────────────────────────────────────────

export const LOCK_SKULLS = 6;

/** Six different numbers and a target three of them make. No single skull opens it. */
export function skullLock(rng: Rng = Math.random): { numbers: number[]; target: number } {
  for (let tries = 0; tries < 200; tries++) {
    const numbers = shuffle(Array.from({ length: 13 }, (_, i) => i + 2), rng).slice(0, LOCK_SKULLS);
    const target = numbers[0] + numbers[1] + numbers[2];
    if (!numbers.includes(target)) return { numbers: shuffle(numbers, rng), target };
  }
  return { numbers: [3, 14, 9, 6, 11, 5], target: 26 };
}

/** Whether these skulls (by position, each once) add up to the lock's number. */
export function opensLock(numbers: number[], target: number, picked: unknown): boolean {
  if (!Array.isArray(picked) || !picked.length || new Set(picked).size !== picked.length) return false;
  if (!picked.every((i) => Number.isInteger(i) && i >= 0 && i < numbers.length)) return false;
  return picked.reduce((sum: number, i: number) => sum + numbers[i], 0) === target;
}

// ─── Five Doors ('password') ───────────────────────────────────────────────────

export type Door = { n: number; sign: string; torch: boolean };
const DOOR_SIGNS = ['🦇', '🕷️', '💀', '🌙', '🔔'];
type Clue = { text: string; fits: (d: Door) => boolean };

/** Every true thing that can be said about the way out, given the row of doors. */
function trueClues(doors: Door[], exit: Door): Clue[] {
  const all: Clue[] = [
    { text: 'It has a torch', fits: (d) => d.torch },
    { text: 'It has no torch', fits: (d) => !d.torch },
    { text: 'Its number is odd', fits: (d) => d.n % 2 === 1 },
    { text: 'Its number is even', fits: (d) => d.n % 2 === 0 },
  ];
  for (const o of doors) {
    all.push(
      { text: `It’s left of the ${o.sign} door`, fits: (d) => d.n < o.n },
      { text: `It’s right of the ${o.sign} door`, fits: (d) => d.n > o.n },
      { text: `It’s next to the ${o.sign} door`, fits: (d) => Math.abs(d.n - o.n) === 1 },
      { text: `It’s not next to the ${o.sign} door`, fits: (d) => Math.abs(d.n - o.n) !== 1 },
    );
  }
  return all.filter((c) => c.fits(exit) && doors.some((d) => !c.fits(d)));
}

/** Five doors in a row and two or three clues that leave exactly one of them, each clue needed. */
export function fiveDoors(rng: Rng = Math.random): { doors: Door[]; clues: string[]; exit: number } {
  for (let tries = 0; tries < 200; tries++) {
    const signs = shuffle(DOOR_SIGNS, rng);
    const doors: Door[] = signs.map((sign, i) => ({ n: i + 1, sign, torch: rng() < 0.5 }));
    const exit = pick(doors, rng);
    let left = doors;
    let used: Clue[] = [];
    for (const clue of shuffle(trueClues(doors, exit), rng)) {
      const next = left.filter(clue.fits);
      if (next.length === left.length) continue;
      used.push(clue);
      left = next;
      if (left.length === 1) break;
    }
    if (left.length !== 1) continue;
    for (const clue of [...used]) {
      const rest = used.filter((c) => c !== clue);
      if (doors.filter((d) => rest.every((c) => c.fits(d))).length === 1) used = rest;
    }
    if (used.length === 2 || used.length === 3) return { doors, clues: used.map((c) => c.text), exit: exit.n };
  }
  // Only a broken random source gets here; it still has to be a fair puzzle.
  const doors = DOOR_SIGNS.map((sign, i) => ({ n: i + 1, sign, torch: i % 2 === 0 }));
  return { doors, clues: ['It’s next to the 🕷️ door', 'It’s right of the 🕷️ door'], exit: 3 };
}

// ─── The Séance ('memory') ─────────────────────────────────────────────────────

const SEANCE_SYMBOLS = ['🦇', '🕷️', '💀', '🕯️', '🌙', '⚰️', '🔮', '🩸', '🗡️', '🦴'];
export const SEANCE_TILES = 6;

export function seance(rng: Rng = Math.random) {
  const grid = shuffle(SEANCE_SYMBOLS, rng).slice(0, SEANCE_TILES);
  const targetIndex = Math.floor(rng() * SEANCE_TILES);
  return { grid, targetIndex, target: grid[targetIndex] };
}

// ─── The Epitaph ('scramble') ──────────────────────────────────────────────────

/** Words whose letters spell nothing else (so no GHOST/goths, SCREAM/creams, DAGGER/ragged, ESCAPE/peaces). */
export const EPITAPH_WORDS = [
  'COFFIN', 'MURDER', 'KILLER', 'VICTIM', 'VENOM', 'TERROR', 'CURSED', 'WICKED', 'MORTAL', 'CRYPT',
  'SHADOW', 'ZOMBIE', 'SPIRIT', 'WITCH', 'COBWEB', 'SKULL', 'PHANTOM', 'MUMMY',
];

export function epitaph(rng: Rng = Math.random): { word: string; scrambled: string } {
  const word = pick(EPITAPH_WORDS, rng);
  for (let tries = 0; tries < 20; tries++) {
    const scrambled = shuffle(word.split(''), rng).join('');
    if (scrambled !== word) return { word, scrambled };
  }
  return { word, scrambled: word.slice(1) + word[0] };
}

// ─── The Ferryman's Fare ('auction') ───────────────────────────────────────────

/** Everyone can offer at least this much: the ferryman lends the difference to the broke. */
export const FERRY_CREDIT = 300;

/**
 * The most anyone may offer when several cross together: what the poorest of them has. Without
 * it the richest simply outbids the rest, and being short of cash would be a death sentence.
 */
export const fareCap = (purses: number[]) => Math.max(FERRY_CREDIT, Math.min(...purses));

/** A lone passenger's secret price: 20–60% of their cash. */
export const secretFare = (cash: number, rng: Rng = Math.random) => Math.round((cash * (0.2 + rng() * 0.4)) / 10) * 10;
