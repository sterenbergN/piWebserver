// Dice Derby's shared rules and characters, used by the game (server) and its screens: the
// horses, the bets, who's in front, the staged payout and when the race caller speaks. Pure
// functions, safe in client and server code. The game itself is lib/party/games/ready-set-bet.ts.

import { revealSeconds } from './reveal-timelines';

export const TOTAL_RACES = 4;
export const TRACK_LENGTH = 15;
/** Betting closes once any horse reaches this space. */
export const RED_LINE = TRACK_LENGTH - 3;

export const STAKE = 100;
export const MAX_BETS = 5;
export const BET_TYPES = ['win', 'place', 'show'] as const;
export type BetType = typeof BET_TYPES[number];
export const HORSES = ['2/3', '4', '5', '6', '7', '8', '9', '10', '11/12'] as const;
export type Horse = typeof HORSES[number];

/** The runners. Each has a coat and mane, a colour (its saddlecloth and lane) and something on its head. */
export const STABLE: Record<Horse, { name: string; color: string; coat: string; mane: string; hat: string }> = {
  '2/3': { name: 'Slim Chance', color: '#e53e3e', coat: '#e8dcc8', mane: '#8b5e3c', hat: '🎩' },
  '4': { name: 'Forty Winks', color: '#dd6b20', coat: '#a8a29e', mane: '#44403c', hat: '💤' },
  '5': { name: 'Hay Fever', color: '#ca9a12', coat: '#f0c987', mane: '#fff3d6', hat: '🌼' },
  '6': { name: 'Sir Trots', color: '#2f9e5b', coat: '#8b5a2b', mane: '#2b1a0d', hat: '👑' },
  '7': { name: 'Lucky Lasagna', color: '#3182ce', coat: '#c2703d', mane: '#fde68a', hat: '🧢' },
  '8': { name: 'Disco Oats', color: '#805ad5', coat: '#5b4a6b', mane: '#f0abfc', hat: '🪩' },
  '9': { name: 'Neigh Thanks', color: '#d53f8c', coat: '#f5e6ea', mane: '#ec4899', hat: '🎀' },
  '10': { name: 'Bad Gravy', color: '#718096', coat: '#6b4423', mane: '#cbd5e1', hat: '👒' },
  '11/12': { name: 'Hail Mare', color: '#1a202c', coat: '#374151', mane: '#e5e7eb', hat: '🎓' },
};
export const horseName = (horse: string) => STABLE[horse as Horse]?.name ?? `#${horse}`;

// ── Stakes ─────────────────────────────────────────────────────────────────────

/** The last race is for double: every bet stakes twice as much and pays twice as much. */
export const LAST_RACE_STAKES = 2;
export const stakesFor = (raceNumber: number, totalRaces = TOTAL_RACES) => (raceNumber >= totalRaces ? LAST_RACE_STAKES : 1);

export interface Bet {
  horse: Horse; type: BetType; pays: number; step: number;
  /** What it costs when it loses (more in the last race). Missing on bets from an older build. */
  stake?: number;
  /** How many rolls had landed when it was placed: it can be taken back until the next one. */
  roll?: number;
}
export interface PropAnswer { choice: boolean; pays: number; step: number; stake?: number; roll?: number }

type Finish = string[];
export const PROP_BETS = [
  { id: 'odd_win', desc: 'Will 5, 7 or 9 win?', test: ([a]: Finish) => ['5', '7', '9'].includes(a) },
  { id: 'even_win', desc: 'Will 4, 6, 8 or 10 win?', test: ([a]: Finish) => ['4', '6', '8', '10'].includes(a) },
  { id: 'seven_place', desc: 'Will 7 finish 1st or 2nd?', test: ([a, b]: Finish) => a === '7' || b === '7' },
  { id: 'longshot_show', desc: 'Will 2/3 or 11/12 finish in the top 3?', test: (f: Finish) => f.slice(0, 3).some((h) => h === '2/3' || h === '11/12') },
  { id: 'no_seven_show', desc: 'Will 7 miss the top 3?', test: (f: Finish) => !f.slice(0, 3).includes('7') },
  { id: 'middle_win', desc: 'Will 6 or 8 win?', test: ([a]: Finish) => a === '6' || a === '8' },
] as const;
export type PropId = typeof PROP_BETS[number]['id'];

/** Whether a bet came in, given the first three home. */
export function betWins(bet: { horse: string; type: BetType }, finishers: string[]): boolean {
  const places = bet.type === 'win' ? 1 : bet.type === 'place' ? 2 : 3;
  return finishers.slice(0, places).includes(bet.horse);
}

// ── Who's in front ─────────────────────────────────────────────────────────────

/** Rolled this often in 36: level horses are ranked by which is likelier to move next. */
const ROLL_WEIGHT: Record<string, number> = { '2/3': 3, '4': 3, '5': 4, '6': 5, '7': 6, '8': 5, '9': 4, '10': 3, '11/12': 3 };

/** The horses in order as they stand: those already home, then by distance. */
export function runningOrder(positions: Record<string, number>, finishers: string[] = []): string[] {
  const rest = HORSES.filter((h) => !finishers.includes(h))
    .sort((a, b) => (positions[b] || 0) - (positions[a] || 0) || ROLL_WEIGHT[b] - ROLL_WEIGHT[a]);
  return [...finishers, ...rest];
}

/** What a hand of bets makes (or loses) if the horses finish in this order. */
export function netFor(bets: { horse: string; type: BetType; pays: number; stake?: number }[], order: string[], prop?: { id: string; choice: boolean; pays: number; stake?: number } | null): number {
  let net = 0;
  for (const b of bets) net += betWins(b, order) ? b.pays : -(b.stake ?? STAKE);
  const def = prop ? PROP_BETS.find((p) => p.id === prop.id) : undefined;
  if (prop && def) net += def.test(order) === prop.choice ? prop.pays : -(prop.stake ?? STAKE);
  return net;
}

/** The two front horses are both a step or so from the line, so the next roll could end it. */
export function isPhotoFinish(positions: Record<string, number>, finishers: string[]): [string, string] | null {
  if (finishers.length) return null;
  const [a, b] = runningOrder(positions);
  const first = positions[a] || 0, second = positions[b] || 0;
  return first >= TRACK_LENGTH - 1 && second >= TRACK_LENGTH - 2 ? [a, b] : null;
}

// ── The payout, beat by beat ───────────────────────────────────────────────────

/** The podium, then losing chips drop, then each winner is paid, smallest first, the biggest after a pause. */
export function derbyReveal(paid: number) {
  const timeline = [0, 1300];
  const gap = paid <= 5 ? 900 : paid <= 10 ? 600 : 420;
  for (let i = 0; i < paid; i++) timeline.push(timeline[timeline.length - 1] + (i === paid - 1 ? 1500 : gap));
  return { timeline, beats: { podium: 0, losers: 1, firstPaid: 2 } };
}
export const derbyResultsSeconds = (paid: number) => revealSeconds(derbyReveal(paid).timeline, 10);

// ── The race caller ────────────────────────────────────────────────────────────

export type CallKind = 'winner' | 'redline' | 'neck' | 'off' | 'lead';
export interface Moment { kind: CallKind; text: string }
export interface RaceCall extends Moment { id: number }
/** The caller's notebook for one race. */
export interface CallBook { lastAt: number; count: number; pending: Moment | null }

/** At least this long between two calls, so one never talks over the last. */
export const CALL_GAP_MS = 5000;
/** Best first. A lead change too soon after the last call is dropped; the others wait their turn. */
const CALL_ORDER: CallKind[] = ['winner', 'redline', 'neck', 'off', 'lead'];

/** What the caller says now, if anything: the biggest moment waiting, once the last call has had its time. */
export function nextCall(book: CallBook, moments: Moment[], now: number): RaceCall | null {
  const [best] = [...(book.pending ? [book.pending] : []), ...moments].sort((a, b) => CALL_ORDER.indexOf(a.kind) - CALL_ORDER.indexOf(b.kind));
  if (!best) return null;
  if (now - book.lastAt < CALL_GAP_MS) {
    book.pending = best.kind === 'lead' ? null : best;
    return null;
  }
  book.pending = null;
  book.lastAt = now;
  book.count++;
  return { ...best, id: book.count };
}

// ── Chips on the lanes ─────────────────────────────────────────────────────────

export interface LaneBet { p: string; h: string; t: BetType }

/**
 * A lane's chips by bet type, grouped ("+3") when it's crowded: the newest chips stay on show, so
 * one that's just been placed always lands where people can see it.
 */
export function laneGroups(bets: LaneBet[], horse: string): { type: BetType; shown: LaneBet[]; more: number }[] {
  const groups = BET_TYPES.map((type) => ({ type, all: bets.filter((b) => b.h === horse && b.t === type) })).filter((g) => g.all.length);
  const total = groups.reduce((n, g) => n + g.all.length, 0);
  // What the chip column has room for with one, two or three kinds of bet on the lane.
  const cap = total <= 8 ? 8 : [0, 9, 4, 2][groups.length];
  return groups.map(({ type, all }) => {
    // A "+1" takes as much room as the chip it hides.
    const shown = all.length <= cap + 1 ? all : all.slice(-cap);
    return { type, shown, more: all.length - shown.length };
  });
}
