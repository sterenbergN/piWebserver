// The one list of party games. The picker, game switchers, rules modal and engine all read from
// here, so adding or hiding a game is a single change. Safe to import from client components.

import type { GameType } from './types';

export type GameCategory = 'race' | 'comedy' | 'deception' | 'minds';
export type GameColor = 'cyan' | 'yellow' | 'red' | 'purple-lt' | 'green';

export interface GameInfo {
  id: GameType;
  name: string;
  emoji: string;
  color: GameColor;
  category: GameCategory;
  blurb: string;
  minPlayers: number;
  maxPlayers: number;
  /** Drawn on one shared screen, so a phones-only room can't play it. */
  tvOnly?: boolean;
}

export const GAME_CATEGORIES: { id: GameCategory; label: string; emoji: string }[] = [
  { id: 'race', label: 'Race & Bet', emoji: '🏁' },
  { id: 'comedy', label: 'Funny Answers', emoji: '😂' },
  { id: 'deception', label: 'Lies & Spies', emoji: '🕵️' },
  { id: 'minds', label: 'Brains & Instincts', emoji: '🧠' },
];

export const GAME_CATALOG: GameInfo[] = [
  { id: 'kart-clash', name: 'Kart Clash', emoji: '🏎️', color: 'cyan', category: 'race', blurb: '3D kart racing on the TV. Your phone is the steering wheel.', minPlayers: 1, maxPlayers: 16, tvOnly: true },
  { id: 'ready-set-bet', name: 'Dice Derby', emoji: '🐎', color: 'green', category: 'race', blurb: 'Bet live as the dice race nine odd horses home. The last race is for double.', minPlayers: 1, maxPlayers: 16 },
  { id: 'quip-clash', name: 'Quip Clash', emoji: '⚡', color: 'yellow', category: 'comedy', blurb: 'Answer silly prompts, then vote for the funniest.', minPlayers: 3, maxPlayers: 8 },
  { id: 'bracket-battles', name: 'Bracket Battles', emoji: '🏆', color: 'cyan', category: 'comedy', blurb: 'Your wildest answers fight it out, tournament-style.', minPlayers: 3, maxPlayers: 16 },
  { id: 'debate-duel', name: 'Debate Duel', emoji: '🎤', color: 'red', category: 'comedy', blurb: 'Argue the room’s own hot takes out loud. Then someone switches a word.', minPlayers: 3, maxPlayers: 8 },
  { id: 'emoji-telephone', name: 'Emoji Telephone', emoji: '🔗', color: 'green', category: 'comedy', blurb: 'Phrase to emoji to phrase to emoji. Then watch it all go wrong.', minPlayers: 3, maxPlayers: 12 },
  { id: 'the-faker', name: 'The Faker', emoji: '🕵️', color: 'red', category: 'deception', blurb: 'Everyone gets a task but the Faker. Nobody’s knocked out: spot them in the freeze, then vote.', minPlayers: 3, maxPlayers: 8 },
  { id: 'spyfall', name: 'Out of Place', emoji: '🕵️‍♀️', color: 'red', category: 'deception', blurb: 'One spy doesn’t know the place. Question everyone, then accuse by name.', minPlayers: 3, maxPlayers: 12 },
  { id: 'bluff-clash', name: 'Bluff Clash', emoji: '🤥', color: 'yellow', category: 'deception', blurb: 'Write believable fakes for bizarre facts and fool friends.', minPlayers: 3, maxPlayers: 16 },
  { id: 'trivia-death', name: 'Trivia Death', emoji: '💀', color: 'purple-lt', category: 'minds', blurb: 'Answer right or go down to the Crypt. Die, and haunt your way back.', minPlayers: 3, maxPlayers: 8 },
  { id: 'wavelength', name: 'Mind Meter', emoji: '🎚️', color: 'cyan', category: 'minds', blurb: 'One clue, one needle, everyone pulling. Argue it onto the bullseye.', minPlayers: 2, maxPlayers: 16 },
  { id: 'clue-crew', name: 'Clue Crew', emoji: '🧩', color: 'cyan', category: 'minds', blurb: 'Two teams, one board. One-word clues link your words, and the AI shows what it would have said.', minPlayers: 4, maxPlayers: 16 },
  { id: 'herd-mentality', name: 'Flock Together', emoji: '🦆', color: 'purple-lt', category: 'minds', blurb: 'Think like the crowd. Split flocks score nothing; the Odd Duck costs you.', minPlayers: 3, maxPlayers: 16 },
];

/**
 * Games whose lobby offers a rounds picker: the choices and what the game plays when nobody
 * picks. The pick lives in `settings.rounds` and is cleared when the room switches game, so a
 * 3 picked for one game never changes another.
 */
export const ROUND_PICKER: Partial<Record<GameType, { options: number[]; fallback: number }>> = {
  'quip-clash': { options: [1, 2, 3, 4, 5], fallback: 3 },
  'bluff-clash': { options: [1, 2, 3, 4, 5], fallback: 4 },
  // A round is one task and a vote, with a new Faker each time.
  'the-faker': { options: [3, 4, 5, 6, 8], fallback: 5 },
  'herd-mentality': { options: [3, 4, 5], fallback: 5 },
  'debate-duel': { options: [1, 2, 3], fallback: 1 },
};

/**
 * Games with more than one way to play: the choices, the usual one first. The pick lives in
 * `settings.mode` and, like the rounds, is cleared when the room switches game.
 */
export type GameModeOption = { id: string; label: string; hint: string; minPlayers?: number };
export const MODE_PICKER: Partial<Record<GameType, GameModeOption[]>> = {
  'emoji-telephone': [
    { id: 'chain', label: '🔗 Chain', hint: 'Phrases pass from phone to phone and change on the way. 4 or more players.', minPlayers: 4 },
    { id: 'quick', label: '⚡ Quick decode', hint: 'One emoji clue at a time; everyone races to guess it.' },
  ],
};

/** The mode a game will play with this many players: the one picked if it suits them, or the first that does. */
export function gameMode(game: GameType, picked: string | undefined, players: number): string | null {
  const fits = (MODE_PICKER[game] || []).filter((m) => players >= (m.minPlayers ?? 0));
  return (fits.find((m) => m.id === picked) || fits[0])?.id ?? null;
}

export const GAME_INFO = Object.fromEntries(GAME_CATALOG.map((g) => [g.id, g])) as Record<GameType, GameInfo>;

/** Display name with its emoji, e.g. "🏎️ Kart Clash". */
export const gameLabel = (g: GameInfo) => `${g.emoji} ${g.name}`;

export const gamePlayersLabel = (g: GameInfo) => `${g.minPlayers}–${g.maxPlayers}`;

/** The games a room can offer. Phones-only rooms never see TV-only games at all. */
export function gamesForRoom(phonesOnly: boolean): GameInfo[] {
  return phonesOnly ? GAME_CATALOG.filter((g) => !g.tvOnly) : GAME_CATALOG;
}

export const PLAYER_BUCKETS = [
  { id: 'any', label: 'Any', min: 1, max: 16 },
  { id: '1-2', label: '1–2', min: 1, max: 2 },
  { id: '3-4', label: '3–4', min: 3, max: 4 },
  { id: '5-8', label: '5–8', min: 5, max: 8 },
  { id: '9+', label: '9+', min: 9, max: 16 },
] as const;
export type PlayerBucket = (typeof PLAYER_BUCKETS)[number]['id'];

export function fitsBucket(game: GameInfo, bucketId: PlayerBucket): boolean {
  const bucket = PLAYER_BUCKETS.find((b) => b.id === bucketId) || PLAYER_BUCKETS[0];
  return game.minPlayers <= bucket.max && game.maxPlayers >= bucket.min;
}
