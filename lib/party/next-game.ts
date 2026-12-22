// The show around the games: the rules moment on Start and the vote for the next game on the
// final results. Pure helpers, used by the engine (lib/party/engine.ts) and safe to import from
// client components.

import { GAME_CATALOG, GAME_INFO } from './catalog';
import { MODE_RULE_CARDS, RULE_CARDS, type RuleCard } from './guides';
import type { GameState, GameType } from './types';

/** How long each rules card stays up, and the whole moment (three cards). */
export const RULE_CARD_MS = 4000;
export const RULES_MS = RULE_CARD_MS * 3;

/** What the RULES phase puts in hostData (and phones get as `publicData.rules`). */
export interface RulesMoment {
  gameType: GameType;
  name: string;
  emoji: string;
  /** The game's goal, for the phones' "Watch the TV" screen. */
  goal: string;
  cards: RuleCard[];
}

export function rulesMoment(gameType: GameType, mode?: string | null): RulesMoment {
  const info = GAME_INFO[gameType];
  const cards = (mode && MODE_RULE_CARDS[gameType]?.[mode]) || RULE_CARDS[gameType];
  return { gameType, name: info.name, emoji: info.emoji, goal: cards[0].big, cards: [...cards] };
}

/** Which rules card is up, from the time left in the moment (so a pause keeps it right). */
export function ruleCardIndex(msLeft: number, cardCount = 3): number {
  const elapsed = cardCount * RULE_CARD_MS - Math.max(0, msLeft);
  return Math.min(cardCount - 1, Math.max(0, Math.floor(elapsed / RULE_CARD_MS)));
}

/** Kart Clash has its own setup on the TV (garage, track vote or heats), so it starts straight away. */
export const SKIPS_RULES: ReadonlySet<GameType> = new Set<GameType>(['kart-clash']);

/** Whether Start should show the rules moment: the first time this room plays the game. */
export function wantsRules(state: Pick<GameState, 'gameType' | 'settings'>): boolean {
  if (SKIPS_RULES.has(state.gameType)) return false;
  return !(state.settings?.playedGames || []).includes(state.gameType);
}

// ─── Next game vote ────────────────────────────────────────────────────────────

const seatedCount = (state: Pick<GameState, 'players' | 'playerOrder'>) =>
  state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left).length;

/**
 * Up to three games to offer next: they fit the room's player count (and a phones-only room),
 * aren't the game just played, and prefer games the room hasn't played yet, from different
 * categories where possible. `random` is injectable for tests.
 */
export function suggestNextGames(
  state: Pick<GameState, 'gameType' | 'players' | 'playerOrder' | 'settings'>,
  random: () => number = Math.random,
): GameType[] {
  const count = seatedCount(state);
  const played = new Set(state.settings?.playedGames || []);
  const fits = GAME_CATALOG.filter((g) => g.id !== state.gameType
    && count >= g.minPlayers && count <= g.maxPlayers
    && !(state.settings?.phonesOnly && g.tvOnly));
  const shuffled = fits.map((g) => ({ g, r: random() })).sort((a, b) => a.r - b.r).map((x) => x.g);
  const picked: typeof shuffled = [];
  // Unplayed games first, then played ones; within each, a new category before a repeat.
  for (const group of [shuffled.filter((g) => !played.has(g.id)), shuffled.filter((g) => played.has(g.id))]) {
    for (const g of group) {
      if (picked.length < 3 && !picked.some((p) => p.category === g.category)) picked.push(g);
    }
    for (const g of group) {
      if (picked.length < 3 && !picked.includes(g)) picked.push(g);
    }
  }
  return picked.map((g) => g.id);
}

export interface NextGameVote {
  /** The suggestions, then the game just played ("Same again") last. */
  options: GameType[];
  /** Votes per game (every option is present). */
  tally: Record<string, number>;
  total: number;
  /** The leading game, or null before anyone votes. Ties go to the earlier option. */
  leader: GameType | null;
}

/** The live vote as the TV and the phones show it (no voter identities). */
export function nextGameVote(state: Pick<GameState, 'gameType' | 'gameData'>): NextGameVote {
  const suggestions: GameType[] = Array.isArray(state.gameData?.nextGameOptions) ? state.gameData.nextGameOptions : [];
  const options = [...suggestions.filter((g) => g !== state.gameType), state.gameType];
  const tally: Record<string, number> = Object.fromEntries(options.map((g) => [g, 0]));
  const votes: Record<string, string> = state.gameData?.nextVotes || {};
  let total = 0;
  for (const choice of Object.values(votes)) {
    if (choice in tally) { tally[choice]++; total++; }
  }
  let leader: GameType | null = null;
  for (const g of options) if (tally[g] > 0 && (!leader || tally[g] > tally[leader])) leader = g;
  return { options, tally, total, leader };
}
