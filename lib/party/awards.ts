import type { GameState, GameType } from './types';

// Superlatives for the end-of-game screen. Games bump named counters while
// they run (`bumpStat`); at the end each game's award list picks whoever has
// the most (or, for "min" awards, the fewest) of a counter.

export function bumpStat(state: GameState, stat: string, playerId: string, amount = 1) {
  if (!state.players[playerId]) return;
  const stats = (state.gameData.stats ||= {}) as Record<string, Record<string, number>>;
  const bucket = (stats[stat] ||= {});
  bucket[playerId] = (bucket[playerId] || 0) + amount;
}

/** Keep the best value seen (e.g. biggest single-race win). */
export function maxStat(state: GameState, stat: string, playerId: string, value: number) {
  if (!state.players[playerId]) return;
  const stats = (state.gameData.stats ||= {}) as Record<string, Record<string, number>>;
  const bucket = (stats[stat] ||= {});
  bucket[playerId] = Math.max(bucket[playerId] ?? -Infinity, value);
}

type AwardDef = {
  stat: string;
  emoji: string;
  title: string;
  /** Detail line; `n` is the winning value. */
  detail: (n: number) => string;
  /** 'min' awards go to the lowest non-missing value among all players. */
  mode?: 'max' | 'min';
  /** Only award when the winning value reaches this. */
  atLeast?: number;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const AWARDS: Record<GameType, AwardDef[]> = {
  'quip-clash': [
    { stat: 'votes', emoji: '😂', title: 'Crowd Pleaser', detail: (n) => `${plural(n, 'vote')} in total`, atLeast: 1 },
    { stat: 'quiplash', emoji: '💥', title: 'Clean Sweep', detail: (n) => plural(n, 'unanimous win'), atLeast: 1 },
    { stat: 'audienceFavorite', emoji: '👀', title: 'Audience Darling', detail: (n) => `the audience's pick ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'votes', emoji: '🦗', title: 'Tough Crowd', detail: (n) => `only ${plural(n, 'vote')}`, mode: 'min' },
  ],
  'bracket-battles': [
    { stat: 'matchWins', emoji: '⚔️', title: 'Bracket Buster', detail: (n) => plural(n, 'match win'), atLeast: 1 },
    { stat: 'oracle', emoji: '🔮', title: 'Oracle', detail: (n) => `called ${plural(n, 'winner')}`, atLeast: 1 },
    { stat: 'votesReceived', emoji: '📣', title: 'Fan Favorite', detail: (n) => plural(n, 'vote'), atLeast: 1 },
    { stat: 'robbed', emoji: '😱', title: 'Robbed!', detail: () => 'the best answer that lost', atLeast: 1 },
  ],
  'the-faker': [
    { stat: 'escapes', emoji: '🎭', title: 'Master of Disguise', detail: (n) => `escaped ${plural(n, 'time')} as the faker`, atLeast: 1 },
    { stat: 'detective', emoji: '🔍', title: 'Detective', detail: (n) => `spotted the faker ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'suspected', emoji: '🤨', title: 'Most Suspicious', detail: (n) => `${plural(n, 'vote')} while innocent`, atLeast: 2 },
  ],
  'trivia-death': [
    { stat: 'correct', emoji: '🧠', title: 'Brainiac', detail: (n) => plural(n, 'right answer'), atLeast: 1 },
    { stat: 'survived', emoji: '🩸', title: 'Survivor', detail: (n) => `got out of the Crypt ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'calls', emoji: '🔮', title: 'Grim Forecaster', detail: (n) => `called ${plural(n, 'fate')} right`, atLeast: 2 },
    { stat: 'resurrected', emoji: '🧟', title: 'Back From the Dead', detail: (n) => `resurrected ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'deaths', emoji: '⚰️', title: 'Frequent Ghost', detail: (n) => `died ${plural(n, 'time')}`, atLeast: 2 },
  ],
  'ready-set-bet': [
    { stat: 'bigWin', emoji: '💰', title: 'Big Winner', detail: (n) => `+$${n} in one race`, atLeast: 1 },
    { stat: 'bets', emoji: '🎰', title: 'High Roller', detail: (n) => plural(n, 'bet'), atLeast: 1 },
    { stat: 'longshots', emoji: '🐴', title: 'Longshot Legend', detail: (n) => `cashed ${plural(n, 'longshot')}`, atLeast: 1 },
  ],
  'spyfall': [
    { stat: 'escapes', emoji: '🕵️‍♀️', title: 'Master Spy', detail: (n) => `escaped ${plural(n, 'time')} undercover`, atLeast: 1 },
    { stat: 'detective', emoji: '🔍', title: 'Counter-Intelligence', detail: (n) => `caught the spy ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'asked', emoji: '🔥', title: 'In the Hot Seat', detail: (n) => `asked ${plural(n, 'question')}`, atLeast: 3 },
  ],
  'herd-mentality': [
    { stat: 'votes', emoji: '🦆', title: 'Leader of the Flock', detail: (n) => `in the majority ${plural(Math.round(n / 2), 'round')}`, atLeast: 1 },
  ],
  'wavelength': [
    { stat: 'correct', emoji: '🎯', title: 'Mind Reader', detail: (n) => plural(n, 'bullseye'), atLeast: 1 },
    { stat: 'listened', emoji: '🙌', title: 'Should Have Listened', detail: (n) => `closer than the team ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'clearClue', emoji: '🎚️', title: 'Crystal Clear', detail: (n) => `put the team on the bullseye ${plural(n, 'time')}`, atLeast: 1 },
  ],
  'bluff-clash': [
    { stat: 'votes', emoji: '🤥', title: 'Master Fibber', detail: (n) => `fooled ${plural(n, 'player')}`, atLeast: 1 },
    { stat: 'correct', emoji: '🎯', title: 'Truth Seeker', detail: (n) => `spotted the truth ${plural(n, 'time')}`, atLeast: 1 },
  ],
  'emoji-telephone': [
    { stat: 'funny', emoji: '😂', title: 'Agent of Chaos', detail: (n) => `${plural(n, 'vote')} for the funniest step`, atLeast: 2 },
    { stat: 'survived', emoji: '🔗', title: 'Safe Pair of Hands', detail: (n) => `in ${plural(n, 'chain')} that survived`, atLeast: 1 },
    { stat: 'cracked', emoji: '🔗', title: 'Emoji Poet', detail: (n) => `clues cracked ${plural(n, 'time')}`, atLeast: 2 },
    { stat: 'exact', emoji: '🎯', title: 'Codebreaker', detail: (n) => `${plural(n, 'phrase')} decoded word for word`, atLeast: 1 },
  ],
  'clue-crew': [
    { stat: 'cracked', emoji: '🔎', title: 'Word Detective', detail: (n) => `found ${plural(n, 'word')} for the team`, atLeast: 1 },
    { stat: 'clueHits', emoji: '🧩', title: 'Master Linker', detail: (n) => `${plural(n, 'word')} found from their clues`, atLeast: 2 },
    { stat: 'reads', emoji: '🔮', title: 'Read Them Like a Book', detail: (n) => `called the other crew’s next word ${plural(n, 'time')}`, atLeast: 2 },
    { stat: 'beatAi', emoji: '🤖', title: 'Beat the Machine', detail: (n) => `matched the AI's clue ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'trap', emoji: '💣', title: 'Trap Springer', detail: () => 'found the trap the hard way', atLeast: 1 },
  ],
  'debate-duel': [
    { stat: 'votes', emoji: '🎤', title: 'Silver Tongue', detail: (n) => `won over ${n} ${n === 1 ? 'person' : 'people'}`, atLeast: 1 },
    { stat: 'debatesWon', emoji: '🏛️', title: 'Undisputed', detail: (n) => `won ${plural(n, 'debate')}`, atLeast: 2 },
    { stat: 'micDrop', emoji: '💥', title: 'Mic Drop', detail: (n) => plural(n, 'unanimous win'), atLeast: 1 },
    { stat: 'audienceFavorite', emoji: '👀', title: 'Audience Darling', detail: (n) => `the audience's pick ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'switches', emoji: '🔀', title: 'Saboteur', detail: (n) => `${n} ${n === 1 ? 'switch' : 'switches'} picked`, atLeast: 1 },
    { stat: 'heckles', emoji: '📢', title: 'Heckler-in-Chief', detail: (n) => plural(n, 'heckle'), atLeast: 3 },
  ],
  'kart-clash': [
    { stat: 'raceWins', emoji: '🏎️', title: 'Pole Position', detail: (n) => plural(n, 'race win'), atLeast: 1 },
    { stat: 'drifts', emoji: '💨', title: 'Drift King', detail: (n) => plural(n, 'drift boost'), atLeast: 1 },
    { stat: 'hits', emoji: '🎯', title: 'Sharpshooter', detail: (n) => `hit rivals ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'spunOut', emoji: '🍌', title: 'Banana Magnet', detail: (n) => `spun out ${plural(n, 'time')}`, atLeast: 1 },
    { stat: 'pitCrewOracle', emoji: '🔮', title: 'Pit Crew Prophet', detail: (n) => `called ${plural(n, 'heat winner')}`, atLeast: 1 },
    { stat: 'fastestLap', emoji: '⚡', title: 'Speed Demon', detail: (n) => plural(n, 'fastest lap'), atLeast: 1 },
  ],
};

export type Award = { emoji: string; title: string; detail: string; playerIds: string[] };

/** Who took part in this game: seated (not left), and in the game's starting scores if it has them. */
function playedThisGame(state: GameState, pid: string) {
  const p = state.players[pid];
  if (!p || p.left) return false;
  const base = state.gameData?.baseScores as Record<string, number> | undefined;
  return !base || pid in base;
}

export function computeAwards(state: GameState): Award[] {
  const stats = (state.gameData?.stats || {}) as Record<string, Record<string, number>>;
  // Players who left (or joined after it ended) don't win anything for this game.
  const eligible = state.playerOrder.filter((pid) => playedThisGame(state, pid));
  const awards: Award[] = [];
  for (const def of AWARDS[state.gameType] || []) {
    const bucket = stats[def.stat] || {};
    // 'min' awards compare every player (a missing counter counts as 0).
    const entries = def.mode === 'min'
      ? eligible.map((pid) => [pid, bucket[pid] || 0] as const)
      : Object.entries(bucket).filter(([pid]) => playedThisGame(state, pid));
    if (entries.length === 0) continue;
    const best = def.mode === 'min' ? Math.min(...entries.map(([, n]) => n)) : Math.max(...entries.map(([, n]) => n));
    if (def.atLeast !== undefined && best < def.atLeast) continue;
    const winners = entries.filter(([, n]) => n === best).map(([pid]) => pid);
    // A "min" award shared by everyone says nothing.
    if (def.mode === 'min' && winners.length === eligible.length) continue;
    awards.push({ emoji: def.emoji, title: def.title, detail: def.detail(best), playerIds: winners });
  }
  return awards;
}

export type Standing = {
  id: string;
  /** Points scored in this game (score − the score they started it with). */
  points: number;
  /** Running total for the session. */
  total: number;
  /** 1-based; tied players share a place (1, 2, 2, 4). */
  place: number;
};

type StandingPlayer = { id: string; score: number; left?: boolean };

/**
 * The final results of the game just played: ordered by this game's points (not the session's
 * running totals, or the night's leader would win every game), session total breaking ties in
 * the order only. Ties share a place. Players who left, or who joined after the game began
 * (not in `baseScores`), aren't on it. Safe to import from client components.
 */
export function gameStandings(
  players: Record<string, StandingPlayer>,
  order: string[],
  baseScores?: Record<string, number> | null,
): Standing[] {
  const rows = order
    .map((id) => players[id])
    .filter((p): p is StandingPlayer => !!p && !p.left && (!baseScores || p.id in baseScores))
    .map((p) => ({ id: p.id, points: p.score - (baseScores?.[p.id] ?? 0), total: p.score, place: 0 }));
  rows.sort((a, b) => b.points - a.points || b.total - a.total);
  rows.forEach((r, i) => { r.place = i > 0 && rows[i - 1].points === r.points ? rows[i - 1].place : i + 1; });
  return rows;
}

/** "1st", "2nd", "3rd", "4th"… */
export const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th';
  return `${n}${suffix}`;
};
