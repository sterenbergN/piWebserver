import { GameState } from '../types';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat, maxStat } from '../awards';

// Ready Set Bet: nine horses race down the track, one step each time two dice
// roll their number (2/3 and 11/12 share a horse). Players bet live while the
// race runs, until the leader crosses the red line.
//
// Odds are live, like a tote board: every roll the server plays the rest of the
// race out a few thousand times and prices each bet from how often it comes in,
// then prices it for the step the race is on. Early bets get the best price and
// late ones the worst, so waiting to see who's ahead costs you (PRICE_STEPS). A bet's
// payout is locked in when it's placed; a losing bet (or prop) costs its stake.
// Race money can go below $0, so a broke player still has something to lose.

export const TOTAL_RACES = 4;
export const TRACK_LENGTH = 15;
/** Betting closes once any horse reaches this space. */
export const RED_LINE = TRACK_LENGTH - 3;
/** The server rolls on this cadence while bets are open, then faster to the finish. */
export const TICK_MS = 1500;
export const CLOSED_TICK_MS = 900;
/** The first roll waits a little longer so everyone can place opening bets. */
const FIRST_TICK_MS = 5000;
const RESULTS_SECONDS = 14;

export const STAKE = 100;
export const MAX_BETS = 5;
export const BET_TYPES = ['win', 'place', 'show'] as const;
export type BetType = typeof BET_TYPES[number];
export const HORSES = ['2/3', '4', '5', '6', '7', '8', '9', '10', '11/12'] as const;
export type Horse = typeof HORSES[number];

/** Extra spaces for rolling the same horse twice in a row: the rarer the roll, the bigger the jump. */
export const BONUS: Record<Horse, number> = { '2/3': 3, '4': 3, '5': 2, '6': 1, '7': 0, '8': 1, '9': 2, '10': 3, '11/12': 3 };

/**
 * Price steps: the leader's position at which odds get worse, and what a $100 bet wins (or
 * loses) on average at each step. Every bet is priced to the same average, so at the start no
 * bet beats another: opening bets win $10 on average, bets after the leader reaches 4 break
 * even, and later ones lose. Shown live on the TV and phones.
 */
export const PRICE_STEPS = [4, 8, 11] as const;
export const STEP_EDGE = [10, 0, -10, -20] as const;
export const STEP_NAMES = ['Early-bird odds', 'Fair odds', 'Short odds', 'Last call'] as const;
/** Payouts stay between these (a near-certain bet still pays $10; a hopeless one is capped). */
const MIN_PAYOUT = 10;
const MAX_PAYOUT = 5000;
/** How many times the rest of the race is played out to price each roll. */
export const ODDS_ROLLOUTS = 3000;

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

export interface Race {
  positions: Record<string, number>;
  lastRollHorse: string | null;
  finishers: string[];
}

export interface Bet { horse: Horse; type: BetType; pays: number; step: number }
export interface PropAnswer { choice: boolean; pays: number; step: number }
export interface Odds {
  /** Dollars each bet pays if it comes in: [win, place, show]. */
  horses: Record<string, [number, number, number]>;
  /** Dollars the race's prop pays for [YES, NO]. */
  prop: [number, number];
  step: number;
}

export function rollDice(rng = Math.random) {
  return Math.floor(rng() * 6) + 1 + Math.floor(rng() * 6) + 1;
}

export const horseForRoll = (roll: number): Horse => (roll <= 3 ? '2/3' : roll >= 11 ? '11/12' : (String(roll) as Horse));

/** Move the horse a roll belongs to (with its bonus for a repeat roll). Only that horse can cross the line. */
export function moveHorse(race: Race, roll: number): { horse: Horse; bonus: number } {
  const horse = horseForRoll(roll);
  const bonus = horse === race.lastRollHorse ? BONUS[horse] : 0;
  race.positions[horse] = (race.positions[horse] || 0) + 1 + bonus;
  race.lastRollHorse = horse;
  if (race.positions[horse] >= TRACK_LENGTH && !race.finishers.includes(horse)) race.finishers.push(horse);
  return { horse, bonus };
}

export const leaderPosition = (race: Pick<Race, 'positions'>) => Math.max(0, ...Object.values(race.positions));
export const priceStep = (leader: number) => PRICE_STEPS.filter((s) => leader >= s).length;
/** The leader position at which the next price step starts, or null on the last one. */
export const nextStepAt = (leader: number): number | null => PRICE_STEPS.find((s) => leader < s) ?? null;

/** Dollars a bet pays when it comes in `p` of the time, at price step `step`. */
export function payoutFor(p: number, step: number): number {
  if (p <= 0) return MAX_PAYOUT;
  // p × pays − (1 − p) × stake = the step's edge.
  const dollars = Math.round((STEP_EDGE[step] + (1 - p) * STAKE) / p / 10) * 10;
  return Math.max(MIN_PAYOUT, Math.min(MAX_PAYOUT, dollars));
}

// The rest-of-race simulation runs thousands of times per roll (on the Pi, under the room
// lock), so it works on plain arrays: horse i is HORSES[i].
const DICE_TO_HORSE = [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8]; // dice total -> horse index
/** All 36 ways two dice land, as horse indexes, so one random number is one roll. */
const ROLL_TABLE = Array.from({ length: 36 }, (_, i) => DICE_TO_HORSE[Math.floor(i / 6) + (i % 6) + 2]);
const BONUS_BY_INDEX = HORSES.map((h) => BONUS[h]);

/** How often each bet comes in from here, by playing the rest of the race out. */
export function finishChances(race: Race, propId: PropId | null, rollouts = ODDS_ROLLOUTS, rng = Math.random) {
  const n = HORSES.length;
  // How often each first-second-third finish came up.
  const finishes = new Uint32Array(n * n * n);
  const start = HORSES.map((h) => race.positions[h] || 0);
  const startFinishers = race.finishers.map((h) => HORSES.indexOf(h as Horse));
  const startLast = race.lastRollHorse === null ? -1 : HORSES.indexOf(race.lastRollHorse as Horse);
  const pos = new Array(n).fill(0);
  const fin: number[] = [];
  for (let i = 0; i < rollouts; i++) {
    for (let h = 0; h < n; h++) pos[h] = start[h];
    fin.length = 0;
    fin.push(...startFinishers);
    let last = startLast;
    while (fin.length < 3) {
      const h = ROLL_TABLE[Math.floor(rng() * 36)];
      pos[h] += h === last ? 1 + BONUS_BY_INDEX[h] : 1;
      last = h;
      if (pos[h] >= TRACK_LENGTH && !fin.includes(h)) fin.push(h);
    }
    finishes[(fin[0] * n + fin[1]) * n + fin[2]]++;
  }
  const winCount = new Array(n).fill(0), placeCount = new Array(n).fill(0), showCount = new Array(n).fill(0);
  const prop = PROP_BETS.find((p) => p.id === propId);
  let propYes = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
    const k = finishes[(a * n + b) * n + c];
    if (!k) continue;
    winCount[a] += k;
    placeCount[a] += k; placeCount[b] += k;
    showCount[a] += k; showCount[b] += k; showCount[c] += k;
    if (prop?.test([HORSES[a], HORSES[b], HORSES[c]])) propYes += k;
  }
  const share = (counts: number[]) => Object.fromEntries(HORSES.map((h, i) => [h, counts[i] / rollouts])) as Record<string, number>;
  return { win: share(winCount), place: share(placeCount), show: share(showCount), propYes: propYes / rollouts };
}

/** The starting line is always the same, so its chances are worked out once, closely. */
const OPENING_ROLLOUTS = 60_000;
const openingChances = new Map<string, ReturnType<typeof finishChances>>();
/**
 * At the start, horses rolled equally often with the same bonus (2/3, 4, 10 and 11/12; 5 and 9; 6 and 8)
 * have exactly the same chances, so their sampled chances are averaged. Sampled apart, random noise had
 * them paying up to 9% differently on the opening board ($1,950 vs $2,120 for a WIN).
 */
const ROLL_WEIGHT = HORSES.map((_, i) => ROLL_TABLE.filter((h) => h === i).length);
const TWIN_GROUPS: string[][] = Object.values(
  HORSES.reduce<Record<string, string[]>>((groups, h, i) => {
    (groups[`${ROLL_WEIGHT[i]}:${BONUS[h]}`] ||= []).push(h);
    return groups;
  }, {}),
);
function evenOutTwins(c: ReturnType<typeof finishChances>): ReturnType<typeof finishChances> {
  const even = (shares: Record<string, number>) => {
    const out = { ...shares };
    for (const group of TWIN_GROUPS) {
      const mean = group.reduce((sum, h) => sum + shares[h], 0) / group.length;
      for (const h of group) out[h] = mean;
    }
    return out;
  };
  return { win: even(c.win), place: even(c.place), show: even(c.show), propYes: c.propYes };
}
const atStart = (race: Race) => race.lastRollHorse === null && !race.finishers.length && HORSES.every((h) => !race.positions[h]);

/** The live odds board: every bet's payout at the current price step. */
export function liveOdds(race: Race, propId: PropId | null, rollouts = ODDS_ROLLOUTS, rng = Math.random): Odds {
  const step = priceStep(leaderPosition(race));
  let c: ReturnType<typeof finishChances>;
  if (atStart(race) && rng === Math.random) {
    const key = propId ?? '';
    if (!openingChances.has(key)) openingChances.set(key, evenOutTwins(finishChances(race, propId, OPENING_ROLLOUTS)));
    c = openingChances.get(key)!;
  } else {
    c = finishChances(race, propId, rollouts, rng);
  }
  const horses: Odds['horses'] = {};
  for (const h of HORSES) horses[h] = [payoutFor(c.win[h], step), payoutFor(c.place[h], step), payoutFor(c.show[h], step)];
  return { horses, prop: [payoutFor(c.propYes, step), payoutFor(1 - c.propYes, step)], step };
}

const data = (state: GameState) => state.gameData;
const raceOf = (state: GameState): Race => ({ positions: data(state).positions, lastRollHorse: data(state).lastRollHorse, finishers: data(state).finishers });

export const readySetBetLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 1) return;
    const baseScores: Record<string, number> = {};
    for (const pid of state.playerOrder) baseScores[pid] = state.players[pid]?.score || 0;
    state.gameData = {
      raceNumber: 0,
      totalRaces: TOTAL_RACES,
      money: Object.fromEntries(state.playerOrder.map((pid) => [pid, 0])), // playerId -> money won or lost this game
      baseScores,
    };
    startRace(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    const d = data(state);
    switch (action.type) {
      case 'PLACE_BET': {
        if (state.phase !== 'RACING' || d.bettingClosed) return;
        if (!HORSES.includes(action.horse) || !BET_TYPES.includes(action.betType)) return;
        const bets: Bet[] | undefined = d.bets[playerId];
        if (!bets || bets.length >= MAX_BETS) return;
        // One of each bet type per horse.
        if (bets.some((b) => b.horse === action.horse && b.type === action.betType)) return;
        const pays = d.odds.horses[action.horse][BET_TYPES.indexOf(action.betType)];
        bets.push({ horse: action.horse, type: action.betType, pays, step: d.odds.step });
        bumpStat(state, 'bets', playerId);
        state.playerData[playerId] = { ...state.playerData[playerId], bets: [...bets] };
        break;
      }

      case 'SUBMIT_PROP_BET': {
        if (state.phase !== 'RACING' || d.bettingClosed) return;
        if (d.propBetAnswers[playerId] !== undefined || typeof action.choice !== 'boolean') return;
        const answer: PropAnswer = { choice: action.choice, pays: d.odds.prop[action.choice ? 0 : 1], step: d.odds.step };
        d.propBetAnswers[playerId] = answer;
        state.playerData[playerId] = { ...state.playerData[playerId], propBetAnswered: true, propBetChoice: answer.choice, propPays: answer.pays };
        break;
      }

      case 'RACE_TICK': {
        if (state.phase !== 'RACING' || playerId !== state.hostId) return;
        const race = raceOf(state);
        const roll = rollDice();
        const { horse, bonus } = moveHorse(race, roll);
        d.lastRollHorse = race.lastRollHorse;

        let commentary = bonus > 0
          ? `Double roll! #${horse} sprints forward with a +${bonus} bonus!`
          : `The dice show ${roll}! #${horse} moves forward.`;
        if (!d.bettingClosed && leaderPosition(race) >= RED_LINE) {
          d.bettingClosed = true;
          commentary = 'The Red Line is crossed! ALL BETTING IS CLOSED!';
        }
        if (d.finishers.length >= 3) return finishRace(state, roll);

        const step = d.odds.step;
        if (!d.bettingClosed) d.odds = liveOdds(race, d.propBet.id);
        if (d.odds.step > step) commentary += ` The odds just dropped: ${STEP_NAMES[d.odds.step].toLowerCase()}!`;
        showRace(state, { lastRoll: roll, bonus, commentary }, d.bettingClosed ? CLOSED_TICK_MS : TICK_MS);
        break;
      }

      case 'NEXT_RACE': {
        if (state.phase !== 'RACE_RESULTS') return;
        if (d.raceNumber >= d.totalRaces) endBetGame(state);
        else startRace(state);
        break;
      }
    }
  },

};

/** What the TV and phones show of the race: the track, the dice, and the live odds. */
function raceView(state: GameState) {
  const d = data(state);
  const leader = leaderPosition(raceOf(state));
  return {
    raceNumber: d.raceNumber,
    totalRaces: d.totalRaces,
    positions: { ...d.positions },
    trackLength: TRACK_LENGTH,
    redLine: RED_LINE,
    finishers: [...d.finishers],
    lastRollHorse: d.lastRollHorse,
    bettingClosed: d.bettingClosed,
    odds: d.odds,
    priceStep: d.odds.step,
    stepName: STEP_NAMES[d.odds.step],
    nextStepAt: nextStepAt(leader),
    propBet: { id: d.propBet.id, desc: d.propBet.desc },
  };
}

function showRace(state: GameState, roll: { lastRoll: number | null; bonus: number; commentary: string | null }, nextTickMs: number) {
  const d = data(state);
  state.hostData = {
    message: `Race ${d.raceNumber} of ${d.totalRaces}`,
    ...raceView(state),
    ...roll,
    autoAdvanceAt: Date.now() + nextTickMs,
    autoAdvanceAction: 'RACE_TICK',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { ...state.playerData[pid], bettingClosed: d.bettingClosed, bets: [...(d.bets[pid] || [])] };
  }
}

function startRace(state: GameState) {
  const d = data(state);
  state.phase = 'RACING';
  d.raceNumber++;
  d.positions = Object.fromEntries(HORSES.map((h) => [h, 0]));
  d.lastRollHorse = null;
  d.finishers = [];
  d.bettingClosed = false;
  d.bets = Object.fromEntries(state.playerOrder.map((pid) => [pid, []]));
  const prop = PROP_BETS[Math.floor(Math.random() * PROP_BETS.length)];
  d.propBet = { id: prop.id, desc: prop.desc };
  d.propBetAnswers = {};
  d.odds = liveOdds(raceOf(state), prop.id);

  openAudienceVote(state, {
    key: `race-${d.raceNumber}`,
    prompt: 'Which horse wins this race?',
    choices: HORSES.map((h) => ({ id: h, label: `#${h}` })),
  });
  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'RACING',
      money: d.money[pid] ?? 0,
      bets: [],
      bettingClosed: false,
      propBet: { desc: prop.desc },
      propBetAnswered: false,
      propBetChoice: null,
      propPays: null,
    };
  }
  showRace(state, { lastRoll: null, bonus: 0, commentary: null }, FIRST_TICK_MS);
}

/** Whether a bet came in, given the first three home. */
export function betWins(bet: Pick<Bet, 'horse' | 'type'>, finishers: string[]): boolean {
  const places = bet.type === 'win' ? 1 : bet.type === 'place' ? 2 : 3;
  return finishers.slice(0, places).includes(bet.horse);
}

function finishRace(state: GameState, roll: number) {
  const d = data(state);
  state.phase = 'RACE_RESULTS';
  const finishers: string[] = d.finishers;

  const audience = closeAudienceVote(state, `race-${d.raceNumber}`);
  for (const [audienceId, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[audienceId];
    if (member && choice === finishers[0]) member.score++;
  }

  const prop = PROP_BETS.find((p) => p.id === d.propBet?.id);
  const propResult = prop ? prop.test(finishers) : false;
  const results: Record<string, { won: number; lost: number; net: number }> = {};

  for (const pid of state.playerOrder) {
    const r = (results[pid] = { won: 0, lost: 0, net: 0 });
    const betResults = (d.bets[pid] || []).map((bet: Bet) => {
      const won = betWins(bet, finishers);
      if (won) {
        r.won += bet.pays;
        if (bet.horse === '2/3' || bet.horse === '11/12') bumpStat(state, 'longshots', pid);
      } else {
        r.lost -= STAKE;
      }
      return { ...bet, won };
    });
    const answer: PropAnswer | undefined = d.propBetAnswers?.[pid];
    const propOutcome = answer ? { ...answer, won: answer.choice === propResult } : null;
    if (propOutcome) {
      if (propOutcome.won) r.won += propOutcome.pays;
      else r.lost -= STAKE;
    }
    r.net = r.won + r.lost;
    // Money can go below $0: a losing bet always costs something, even when you're broke.
    d.money[pid] = (d.money[pid] ?? 0) + r.net;
    if (r.net > 0) maxStat(state, 'bigWin', pid, r.net);
    if (state.players[pid]) state.players[pid].score = (d.baseScores?.[pid] || 0) + d.money[pid];

    state.playerData[pid] = {
      phase: 'RACE_RESULTS',
      money: d.money[pid],
      net: r.net,
      finishers,
      betResults,
      prop: propOutcome ? { desc: d.propBet.desc, ...propOutcome } : null,
    };
  }

  state.hostData = {
    message: 'Race Finished!',
    ...raceView(state),
    lastRoll: roll,
    results,
    propResult,
    timerStart: Date.now(),
    timerDuration: RESULTS_SECONDS,
    autoAdvanceAt: Date.now() + RESULTS_SECONDS * 1000,
    autoAdvanceAction: 'NEXT_RACE',
  };
}

function endBetGame(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'Betting Concluded!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
