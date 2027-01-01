import { GameState } from '../types';
import { waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { getRandomTriviaQuestions, TriviaQuestion } from '../prompts';
import { killingFloorReveal, revealSeconds, triviaReveal } from '../reveal-timelines';
import {
  COFFIN_CASH, COFFIN_KNOCK_MS, COFFIN_RISK, GRAVE_GOLD, GRAVE_MIN_SCOOPS, GRAVE_RISK, GRAVE_SCOOP_MS, GRAVE_SCOOPS,
  MINI_GAME_HOW, MINI_GAME_NAMES, SEANCE_TILES, SOLO_HOW,
  epitaph, fareCap, fiveDoors, opensLock, pickMiniGame, seance, secretFare, shuffle, skullLock, type MiniGame,
} from './trivia-crypt';

// Trivia Death: seven questions; a wrong answer sends you down to the Crypt (phases and data keys
// still call it KILLING_FLOOR) to play for your life while everyone else calls who makes it out;
// the dead play on as ghosts; then a race for the door. The Crypt's puzzles and odds are in
// trivia-crypt.ts.

const TOTAL_ROUNDS = 7;
const QUESTION_TIME = 15;
/** Seconds on the clock in each mini-game (Grave Robbers and the coffin run on scoops and knocks instead). */
const CRYPT_TIME: Partial<Record<MiniGame, number>> = { math: 14, password: 16, scramble: 15, reaction: 10, auction: 12 };
/**
 * The TV covers the screen with a "The Crypt" title card for this long on entering it
 * (components/party/HostShow.tsx), so a mini-game's clock starts after it.
 */
export const TITLE_CARD_MS = 2600;
/** The Séance shows its symbols for this long, then asks where one of them was. */
const SEANCE_SHOW_TIME = 4;
const SEANCE_ANSWER_TIME = 8;
/** Alone under the Falling Gate you live if you tap within this long of the drop. */
export const GATE_SOLO_WINDOW_MS = 1000;
/** A tap this close before the drop still counts, for phones whose clock runs slightly ahead. */
const GATE_EARLY_GRACE_MS = 150;
/**
 * A phone times its own tap from the moment its screen showed the drop, which is fairer than when
 * the tap reached us (Wi-Fi is slow, phone clocks drift). Believed only within this much of ours.
 */
const GATE_CLOCK_SLACK_MS = 1500;
/**
 * Once everyone down there has finished, the room gets this long to see it before the results.
 * They used to cut in on the last tap, so a quick player's game was over before anyone had read it.
 */
export const CRYPT_HOLD_MS = 3000;
/** Calling who makes it out of the Crypt: open from the start until this long after the title card. */
const CALL_SECONDS = 5;
const CALL_GRACE_MS = 400;
/** What a right call pays. Most people make it, so calling a death pays double. */
export const CALL_DOOM_CASH = 300;
export const CALL_LIVES_CASH = 150;
/** A ghost comes back to life with this many candles lit. */
export const HAUNT_CANDLES = 3;
const GHOST_CASH = 200;
const RESURRECT_CASH = 500;
/** For being the only one left alive. */
export const LAST_BREATH_CASH = 250;
/** Steps from the start to the door in the Final Escape. Starting positions are 0–2. */
export const ESCAPE_STEPS = 5;
const ESCAPE_START_SPREAD = 2;
/** If nobody has escaped after this many questions, the one furthest along wins. */
const MAX_ESCAPE_QUESTIONS = 10;
const ESCAPE_TIME = 12;
const ESCAPE_RESULTS_TIME = 6;
const ESCAPE_WINNER_TIME = 9;
export const ESCAPE_CORRECT_CASH = 300;
export const ESCAPE_WIN_BONUS = 1000;
const START_CASH = 500;
/** Long enough to read an explanation on the TV. */
const EXPLAINED_RESULTS_TIME = 15;

/** What a right answer is worth: $500 on the first question, $100 more on each one after. */
export const QUESTION_STAKE_BASE = 500;
export const QUESTION_STAKE_STEP = 100;
export const questionStake = (round: number) => QUESTION_STAKE_BASE + QUESTION_STAKE_STEP * Math.max(0, round - 1);

/** A host's study questions are patient scenarios, so they get the time the host picked. */
const questionTime = (state: GameState) => state.settings?.study?.seconds ?? QUESTION_TIME;
const escapeTime = (state: GameState) => state.settings?.study?.seconds ?? ESCAPE_TIME;

type PlayerStatus = 'alive' | 'ghost' | 'escaped';
type GateTap = { at: number; early: boolean };
export type FateCall = { target: string; lives: boolean };

const HOST_FLAVOR: Record<string, string[]> = {
  QUESTION: [
    'Answer correctly, or I\'ll be seeing you downstairs...',
    'Take your time. The Crypt isn\'t going anywhere.',
    'Such confident faces. We\'ll see how long that lasts.',
    'Every correct answer buys you one more minute of life.',
    'I\'ve dusted the coffins. You\'re going to hate the Crypt.',
  ],
  KILLING_FLOOR: [
    'Welcome to my favorite part of the evening.',
    'Don\'t worry. This will only hurt... a lot.',
    'Mind the step. Nobody ever minds the step.',
    'I\'ve been looking forward to this.',
  ],
  SURVIVE: [
    'You got lucky. This time.',
    'How... disappointing.',
    'Enjoy your borrowed time.',
  ],
  DEATH: [
    'Excellent. As I expected.',
    'Another one joins the collection.',
    'Sleep well. Forever.',
  ],
};

function randomFlavor(key: string): string {
  const arr = HOST_FLAVOR[key] || ['...'];
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Players still in the room (not left). */
const seated = (state: GameState, ids: string[]) => ids.filter((pid) => state.players[pid] && !state.players[pid].left);

export const triviaDeathLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;

    // A host's own deck is shuffled for every game, so Play Again doesn't repeat the last one.
    const questions = state.studyDeck?.length
      ? shuffle(state.studyDeck as unknown as TriviaQuestion[])
      : await getRandomTriviaQuestions(TOTAL_ROUNDS + MAX_ESCAPE_QUESTIONS + 14, state.settings?.packs, state);

    const baseScores: Record<string, number> = {};
    for (const pid of state.playerOrder) {
      baseScores[pid] = state.players[pid]?.score || 0;
    }

    state.gameData = {
      round: 0,
      totalRounds: TOTAL_ROUNDS,
      questions,
      roundHistory: [] as { round: number; killingFloor: boolean }[],
      playerStatuses: {} as Record<string, PlayerStatus>,
      ghostStreaks: {} as Record<string, number>,
      killingFloorPlayers: [] as string[],
      killingFloorMiniGame: null as MiniGame | null,
      killingFloorData: null as any,
      killingFloorAnswers: {} as Record<string, any>,
      playedMiniGames: [] as MiniGame[],
      fateCalls: {} as Record<string, FateCall>,
      money: {} as Record<string, number>,
      baseScores,
      currentAnswers: {} as Record<string, number | null>,
      escapeProgress: {} as Record<string, number>,
      escapeAnswers: {} as Record<string, any>,
      escapeRacers: [] as string[],
      escapedPlayers: [] as string[],
      winnerId: null as string | null,
      hotPotatoHolder: null as string | null,
      hotPotatoPasses: 0,
      auctionBids: {} as Record<string, number>,
    };

    for (const pid of state.playerOrder) {
      state.gameData.playerStatuses[pid] = 'alive';
      state.gameData.ghostStreaks[pid] = 0;
      state.gameData.money[pid] = START_CASH; // Something to lose down in the Crypt
      state.gameData.escapeProgress[pid] = 0;
    }

    await startTriviaRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {

      case 'SUBMIT_TRIVIA_ANSWER': {
        if (state.phase !== 'QUESTION') return;
        if (state.gameData.currentAnswers[playerId] !== undefined) return;
        if (state.gameData.playerStatuses[playerId] === 'escaped' || !Number.isInteger(action.answer)) return;
        state.gameData.currentAnswers[playerId] = action.answer;
        state.playerData[playerId] = { ...state.playerData[playerId], voted: true, myPick: action.answer };
        if (everyoneAnswered(state)) revealTriviaAnswers(state);
        break;
      }

      case 'FORCE_TRIVIA_REVEAL':
        if (state.phase !== 'QUESTION') return;
        revealTriviaAnswers(state);
        break;

      case 'PROCEED_TO_KILLING_FLOOR':
        if (state.phase !== 'QUESTION_RESULTS') return;
        state.gameData.killingFloorPlayers = seated(state, state.gameData.killingFloorPlayers);
        if (state.gameData.killingFloorPlayers.length === 0) {
          await nextRoundOrEscape(state);
        } else {
          startKillingFloor(state);
        }
        break;

      case 'SUBMIT_FATE_CALL':
        callFate(state, playerId, action);
        break;

      case 'SUBMIT_KILLING_FLOOR_ANSWER': {
        if (state.phase !== 'KILLING_FLOOR') return;
        // Only the players sent down take part in the mini-game.
        if (!state.gameData.killingFloorPlayers.includes(playerId)) return;
        const mg = state.gameData.killingFloorMiniGame as MiniGame;
        const data = state.gameData.killingFloorData;

        if (mg === 'spin') {
          climbOut(state, playerId);
          return;
        }
        if (mg === 'hotpotato') {
          shoveCoffin(state, playerId, action.answer);
          return;
        }

        if (state.gameData.killingFloorAnswers[playerId] !== undefined || state.gameData.auctionBids[playerId] !== undefined) return;

        if (mg === 'auction') {
          const raw = Math.floor(Number(action.answer) || 0);
          state.gameData.auctionBids[playerId] = Math.max(0, Math.min(raw, data.caps?.[playerId] ?? 0));
        } else if (mg === 'reaction') {
          state.gameData.killingFloorAnswers[playerId] = judgeTap(Number(state.hostData?.revealAt) || 0, action);
        } else if (mg === 'memory') {
          // No answers while the symbols are still showing; the answer is a tile's position.
          if (data?.stage !== 'ask') return;
          if (!Number.isInteger(action.answer) || action.answer < 0 || action.answer >= SEANCE_TILES) return;
          state.gameData.killingFloorAnswers[playerId] = action.answer;
        } else if (mg === 'password') {
          if (!(Number.isInteger(action.answer) && action.answer >= 1 && action.answer <= 5)) return;
          state.gameData.killingFloorAnswers[playerId] = action.answer;
        } else {
          // The Skull Lock and the Epitaph can be tried again until the time runs out.
          const solved = mg === 'math'
            ? opensLock(data.numbers, data.target, action.answer)
            : String(action.answer ?? '').trim().toUpperCase() === data.word;
          if (!solved) {
            const pd = state.playerData[playerId] || {};
            state.playerData[playerId] = { ...pd, misses: (pd.misses || 0) + 1 };
            return;
          }
          state.gameData.killingFloorAnswers[playerId] = action.answer;
        }
        state.playerData[playerId] = { ...state.playerData[playerId], answered: true };
        settle(state, playerId);
        if (killingFloorAllDone(state)) closeCrypt(state);
        break;
      }

      case 'GRAVE_DIG':
        if (state.phase !== 'KILLING_FLOOR' || state.gameData.killingFloorMiniGame !== 'spin') return;
        // The timer's action carries its deadline; Skip doesn't, and ends the dig there and then.
        if (action.deadline === undefined) resolveKillingFloor(state);
        else if (!state.hostData?.closing) digGrave(state);
        break;

      case 'COFFIN_KNOCK':
        if (state.phase !== 'KILLING_FLOOR' || state.gameData.killingFloorMiniGame !== 'hotpotato') return;
        do knockCoffin(state);
        while (action.deadline === undefined && state.phase === 'KILLING_FLOOR');
        break;

      case 'SEANCE_HIDE':
        if (state.phase !== 'KILLING_FLOOR' || state.gameData.killingFloorMiniGame !== 'memory') return;
        if (state.gameData.killingFloorData?.stage !== 'show') return;
        askSeance(state);
        break;

      case 'FORCE_KILLING_FLOOR_RESOLVE':
        if (state.phase !== 'KILLING_FLOOR') return;
        // Skipping the Séance's memorize step goes to its question, not straight to the deaths.
        if (state.gameData.killingFloorMiniGame === 'memory' && state.gameData.killingFloorData?.stage === 'show') {
          askSeance(state);
          return;
        }
        resolveKillingFloor(state);
        break;

      case 'NEXT_TRIVIA_ROUND':
        if (state.phase !== 'KILLING_FLOOR_RESULTS') return;
        await nextRoundOrEscape(state);
        break;

      case 'SUBMIT_ESCAPE_ANSWER': {
        if (state.phase !== 'FINAL_ESCAPE') return;
        if (!state.gameData.escapeRacers.includes(playerId)) return;
        if (state.gameData.escapeAnswers[playerId] || !Number.isInteger(action.answer)) return;
        const mayDouble = state.playerData[playerId]?.allowDoubleDown === true;
        state.gameData.escapeAnswers[playerId] = { answer: action.answer, doubleDown: mayDouble && action.doubleDown === true };
        state.playerData[playerId] = { ...state.playerData[playerId], voted: true };
        if (escapeAllAnswered(state)) resolveEscapeAnswers(state);
        break;
      }

      case 'FORCE_ESCAPE_ADVANCE': {
        if (state.phase !== 'FINAL_ESCAPE') return;
        resolveEscapeAnswers(state);
        break;
      }

      case 'NEXT_ESCAPE_STEP': {
        if (state.phase !== 'ESCAPE_RESULTS') return;
        if (state.gameData.winnerId) endTriviaGame(state);
        else askEscapeQuestion(state);
        break;
      }
    }
  },

  /** Stop waiting on someone who left, and keep them out of the Crypt and the escape. */
  onPlayerLeft: async (state: GameState, playerId: string) => {
    const gd = state.gameData;
    if (!gd) return;
    switch (state.phase) {
      case 'QUESTION':
        if (everyoneAnswered(state)) revealTriviaAnswers(state);
        break;
      case 'QUESTION_RESULTS':
        dropFromFloor(state, playerId);
        break;
      case 'KILLING_FLOOR': {
        dropCalls(state, playerId);
        if (!gd.killingFloorPlayers.includes(playerId)) return;
        dropFromFloor(state, playerId);
        if (gd.killingFloorPlayers.length === 0) {
          await nextRoundOrEscape(state);
          return;
        }
        if (gd.killingFloorMiniGame === 'hotpotato') {
          if (gd.killingFloorPlayers.length < 2) {
            // Nobody left to pass to: the coffin left with them.
            gd.hotPotatoHolder = null;
            resolveKillingFloor(state);
            return;
          }
          if (gd.hotPotatoHolder === playerId) {
            gd.killingFloorData.shoved = false;
            setHotPotatoHolder(state, gd.killingFloorPlayers[Math.floor(Math.random() * gd.killingFloorPlayers.length)]);
          }
          return;
        }
        if (killingFloorAllDone(state) || (gd.killingFloorMiniGame === 'spin' && graveEmpty(state))) closeCrypt(state);
        break;
      }
      case 'FINAL_ESCAPE':
      case 'ESCAPE_RESULTS':
        gd.escapeRacers = gd.escapeRacers.filter((p: string) => p !== playerId);
        if (state.hostData) state.hostData = { ...state.hostData, escapeRacers: gd.escapeRacers };
        if (gd.escapeRacers.length === 0) {
          endTriviaGame(state);
          return;
        }
        if (state.phase === 'FINAL_ESCAPE' && escapeAllAnswered(state)) resolveEscapeAnswers(state);
        break;
    }
  },
};

function dropFromFloor(state: GameState, playerId: string) {
  const floor = state.gameData.killingFloorPlayers.filter((p: string) => p !== playerId);
  state.gameData.killingFloorPlayers = floor;
  if (state.hostData) state.hostData = { ...state.hostData, killingFloorPlayers: floor };
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], killingFloorPlayers: floor };
  }
}

function setHotPotatoHolder(state: GameState, next: string) {
  state.gameData.hotPotatoHolder = next;
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { ...state.playerData[pid], hotPotatoHolder: next, isHolder: pid === next };
  }
  state.hostData = { ...state.hostData, hotPotatoHolder: next, coffin: coffinView(state) };
}

// ─── Calling who makes it out ──────────────────────────────────────────────────
// Everyone who isn't down there (the safe and the ghosts) calls one person's fate: a right call
// pays, and lights a ghost's candle. Calls are public, so the TV puts the callers' faces beside
// whoever they called. A caller can change their mind until calls close, or until the person they
// called is finished down there (`settled`): by then it isn't a guess.

function callFate(state: GameState, pid: string, action: any) {
  if (state.phase !== 'KILLING_FLOOR' || !state.players[pid] || state.players[pid].left) return;
  const floor: string[] = state.gameData.killingFloorPlayers;
  if (floor.includes(pid) || !floor.includes(action.target) || typeof action.lives !== 'boolean') return;
  const settled: string[] = state.hostData?.settled || [];
  if (settled.includes(action.target) || settled.includes(state.gameData.fateCalls?.[pid]?.target)) return;
  if (Date.now() > (Number(state.hostData?.callsCloseAt) || 0) + CALL_GRACE_MS) return;
  setCalls(state, { ...state.gameData.fateCalls, [pid]: { target: action.target, lives: action.lives } });
}

/** This one has done all they can down there. */
function settle(state: GameState, pid: string) {
  state.hostData = { ...state.hostData, settled: [...(state.hostData?.settled || []), pid] };
}

function setCalls(state: GameState, calls: Record<string, FateCall>) {
  state.gameData.fateCalls = calls;
  state.hostData = { ...state.hostData, calls };
}

/** Someone left: their call goes, and so do the calls about them (those callers may call again). */
function dropCalls(state: GameState, pid: string) {
  const calls = (state.gameData.fateCalls || {}) as Record<string, FateCall>;
  setCalls(state, Object.fromEntries(Object.entries(calls).filter(([by, c]) => by !== pid && c.target !== pid)));
}

/** Light a ghost's candle. The last one brings them back to life (returns true then). */
function lightCandle(state: GameState, pid: string): boolean {
  const gd = state.gameData;
  gd.ghostStreaks[pid] = (gd.ghostStreaks[pid] || 0) + 1;
  if (gd.ghostStreaks[pid] < HAUNT_CANDLES) return false;
  bumpStat(state, 'resurrected', pid);
  gd.playerStatuses[pid] = 'alive';
  gd.ghostStreaks[pid] = 0;
  gd.money[pid] += RESURRECT_CASH;
  return true;
}

// ─── Grave Robbers ─────────────────────────────────────────────────────────────
// Each scoop is a tick of the server's timer, and the dead wake (or don't) on the tick, so there
// is no hidden moment anywhere to leak.

const graveView = (data: any) => ({
  scoop: data.scoop,
  scoops: GRAVE_SCOOPS,
  gold: GRAVE_GOLD[data.scoop],
  nextGold: GRAVE_GOLD[data.scoop + 1] ?? null,
  risk: GRAVE_RISK[data.scoop + 1] ?? null,
  canLeave: data.scoop >= GRAVE_MIN_SCOOPS,
  out: data.out,
});

function climbOut(state: GameState, pid: string) {
  const data = state.gameData.killingFloorData;
  if (data.scoop < GRAVE_MIN_SCOOPS || data.out[pid] !== undefined) return;
  data.out = { ...data.out, [pid]: GRAVE_GOLD[data.scoop] };
  state.hostData = { ...state.hostData, grave: graveView(data) };
  settle(state, pid);
  if (graveEmpty(state)) closeCrypt(state);
}

const graveEmpty = (state: GameState) =>
  state.gameData.killingFloorPlayers.every((p: string) => state.gameData.killingFloorData.out[p] !== undefined);

function digGrave(state: GameState) {
  const data = state.gameData.killingFloorData;
  if (Math.random() < GRAVE_RISK[data.scoop + 1]) {
    data.woke = true;
    resolveKillingFloor(state);
    return;
  }
  data.scoop++;
  if (data.scoop >= GRAVE_SCOOPS) {
    resolveKillingFloor(state);
    return;
  }
  nextTick(state, GRAVE_SCOOP_MS, { grave: graveView(data) });
}

// ─── The Knocking Coffin ───────────────────────────────────────────────────────

const coffinView = (state: GameState) => {
  const data = state.gameData.killingFloorData;
  return { knock: data.knock, risk: COFFIN_RISK[data.knock], cash: COFFIN_CASH[data.knock], shoved: data.shoved, paid: data.paid };
};

/** The holder shoves the coffin at `target` (anyone, if they didn't say). It can't move again before the next knock. */
function shoveCoffin(state: GameState, pid: string, target: unknown) {
  const gd = state.gameData;
  if (pid !== gd.hotPotatoHolder || gd.killingFloorData.shoved) return;
  const others = gd.killingFloorPlayers.filter((p: string) => p !== pid);
  if (!others.length || (target !== undefined && !others.includes(target))) return;
  gd.killingFloorData.shoved = true;
  gd.hotPotatoPasses++;
  setHotPotatoHolder(state, target === undefined ? others[Math.floor(Math.random() * others.length)] : target as string);
}

function knockCoffin(state: GameState) {
  const gd = state.gameData;
  const data = gd.killingFloorData;
  const holder = gd.hotPotatoHolder as string;
  if (Math.random() < COFFIN_RISK[data.knock]) {
    resolveKillingFloor(state);
    return;
  }
  const cash = COFFIN_CASH[data.knock];
  gd.money[holder] = (gd.money[holder] || 0) + cash;
  syncTriviaScores(state);
  if (state.playerData[holder]) state.playerData[holder] = { ...state.playerData[holder], money: gd.money[holder] };
  data.paid = { pid: holder, cash };
  data.knock++;
  data.shoved = false;
  nextTick(state, COFFIN_KNOCK_MS, { coffin: coffinView(state), playerMoney: gd.money });
}

/** Book the next scoop or knock. */
function nextTick(state: GameState, ms: number, patch: Record<string, any>) {
  const at = Date.now() + ms;
  state.hostData = { ...state.hostData, ...patch, tickAt: at, tickMs: ms, autoAdvanceAt: at };
}

// ─── The Falling Gate ──────────────────────────────────────────────────────────

/**
 * When a tap landed, and whether it was before the drop. A phone times its own tap from the
 * moment its screen showed the drop (`ms`); without that, when the tap reached us decides.
 */
function judgeTap(revealAt: number, action: any): GateTap {
  const now = Date.now();
  const late = now - revealAt;
  if (typeof action.ms === 'number' && action.ms >= 0 && Math.abs(late - action.ms) <= GATE_CLOCK_SLACK_MS) {
    return { at: revealAt + action.ms, early: false };
  }
  return { at: now, early: late < -GATE_EARLY_GRACE_MS };
}

function everyoneAnswered(state: GameState) {
  const eligible = seated(state, state.playerOrder).filter((pid) => state.gameData.playerStatuses[pid] !== 'escaped');
  return waitingFor(state, eligible).every((pid) => state.gameData.currentAnswers[pid] !== undefined && state.gameData.currentAnswers[pid] !== null);
}

/** Whether everyone still down there has done what the mini-game asks (the grave and the coffin run on the clock). */
function killingFloorAllDone(state: GameState) {
  const mg = state.gameData.killingFloorMiniGame as MiniGame;
  if (mg === 'spin' || mg === 'hotpotato') return false;
  if (mg === 'memory' && state.gameData.killingFloorData?.stage !== 'ask') return false;
  const targets = waitingFor(state, state.gameData.killingFloorPlayers);
  const record = mg === 'auction' ? state.gameData.auctionBids : state.gameData.killingFloorAnswers;
  return targets.length > 0 && targets.every((pid: string) => record[pid] !== undefined);
}

function escapeAllAnswered(state: GameState) {
  const targets = waitingFor(state, state.gameData.escapeRacers);
  return targets.length > 0 && targets.every((id: string) => state.gameData.escapeAnswers[id]);
}

function syncTriviaScores(state: GameState) {
  for (const pid of state.playerOrder) {
    const base = state.gameData.baseScores?.[pid] || 0;
    const earned = Math.max(0, (state.gameData.money[pid] ?? START_CASH) - START_CASH);
    if (state.players[pid]) {
      state.players[pid].score = base + earned;
    }
  }
}

async function startTriviaRound(state: GameState) {
  const now = Date.now();
  state.gameData.round++;
  state.gameData.currentAnswers = {};
  state.gameData.killingFloorPlayers = [];

  const q = state.gameData.questions[state.gameData.round - 1] as TriviaQuestion;
  state.phase = 'QUESTION';

  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    question: q.question,
    choices: q.choices,
    category: q.category,
    stake: questionStake(state.gameData.round),
    playerStatuses: state.gameData.playerStatuses,
    playerMoney: state.gameData.money,
    ghostStreaks: state.gameData.ghostStreaks,
    flavor: randomFlavor('QUESTION'),
    timerStart: now,
    timerDuration: questionTime(state),
    autoAdvanceAt: now + questionTime(state) * 1000,
    autoAdvanceAction: 'FORCE_TRIVIA_REVEAL',
  };
  // The audience plays along for their own leaderboard.
  openAudienceVote(state, {
    key: `trivia-${state.gameData.round}`,
    prompt: q.question,
    choices: q.choices.map((label, i) => ({ id: String(i), label })),
  });

  for (const pid of state.playerOrder) {
    const status = state.gameData.playerStatuses[pid];
    state.playerData[pid] = {
      phase: 'QUESTION',
      question: q.question,
      choices: q.choices,
      category: q.category,
      status,
      ghostStreak: state.gameData.ghostStreaks[pid] || 0,
      round: state.gameData.round,
      totalRounds: state.gameData.totalRounds,
      money: state.gameData.money[pid],
      stake: questionStake(state.gameData.round),
      timerStart: now,
      timerDuration: questionTime(state),
      flavor: status === 'ghost'
        ? `🕯️ A right answer lights a candle. ${HAUNT_CANDLES} and you live again. A wrong one snuffs one out.`
        : '💀 Answer wrong and you go down to the Crypt…',
    };
  }
}

function revealTriviaAnswers(state: GameState) {
  const now = Date.now();
  state.phase = 'QUESTION_RESULTS';
  const q = state.gameData.questions[state.gameData.round - 1] as TriviaQuestion;
  const correctIdx = q.answer;
  const stake = questionStake(state.gameData.round);
  // The TV lands who picked what, then the answer, then the money (lib/party/reveal-timelines.ts).
  const reveal = triviaReveal(q.choices.length);
  const resultsTime = revealSeconds(reveal.timeline, q.explanation ? EXPLAINED_RESULTS_TIME : 0);

  const roundRecord = { round: state.gameData.round, killingFloor: false };
  // What each player just made, and who came back to life, for the reveal.
  const earned: Record<string, number> = {};
  const revived: string[] = [];
  const candles: Record<string, number> = {};
  const statusBefore: Record<string, PlayerStatus> = { ...state.gameData.playerStatuses };
  const moneyBefore: Record<string, number> = { ...state.gameData.money };

  const audience = closeAudienceVote(state, `trivia-${state.gameData.round}`);
  for (const [audienceId, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[audienceId];
    if (member && choice === String(correctIdx)) member.score++;
  }

  for (const pid of state.playerOrder) {
    // Someone who left isn't sent down to the Crypt.
    if (!state.players[pid] || state.players[pid].left) continue;
    const status = state.gameData.playerStatuses[pid];
    if (status === 'escaped') continue;

    const answered = state.gameData.currentAnswers[pid];
    const correct = answered === correctIdx;
    if (correct) bumpStat(state, 'correct', pid);

    if (status === 'alive') {
      if (correct) {
        state.gameData.money[pid] += stake;
        earned[pid] = stake;
      } else {
        state.gameData.killingFloorPlayers.push(pid);
        roundRecord.killingFloor = true;
      }
    } else if (status === 'ghost') {
      if (correct) {
        state.gameData.money[pid] += GHOST_CASH;
        earned[pid] = GHOST_CASH;
        if (lightCandle(state, pid)) revived.push(pid);
      } else {
        state.gameData.ghostStreaks[pid] = Math.max(0, (state.gameData.ghostStreaks[pid] || 0) - 1);
      }
      candles[pid] = revived.includes(pid) ? HAUNT_CANDLES : state.gameData.ghostStreaks[pid];
    }
  }

  syncTriviaScores(state);

  state.gameData.roundHistory.push(roundRecord);

  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    question: q.question,
    choices: q.choices,
    correctAnswer: correctIdx,
    stake,
    revealMs: reveal.timeline[reveal.beats.correct],
    playerAnswers: state.gameData.currentAnswers,
    earned,
    revived,
    candles,
    killingFloorPlayers: state.gameData.killingFloorPlayers,
    playerStatuses: state.gameData.playerStatuses,
    playerMoney: state.gameData.money,
    ghostStreaks: state.gameData.ghostStreaks,
    ...(q.explanation ? { explanation: q.explanation } : {}),
    timerStart: now,
    timerDuration: resultsTime,
    autoAdvanceAt: now + resultsTime * 1000,
    autoAdvanceAction: 'PROCEED_TO_KILLING_FLOOR',
  };

  for (const pid of state.playerOrder) {
    const status = statusBefore[pid];
    const answered = state.gameData.currentAnswers[pid];
    const correct = answered === correctIdx;
    state.playerData[pid] = {
      phase: 'QUESTION_RESULTS',
      correct,
      correctAnswer: correctIdx,
      yourAnswer: answered,
      question: q.question,
      choices: q.choices,
      killingFloorPlayers: state.gameData.killingFloorPlayers,
      going_to_killing_floor: state.gameData.killingFloorPlayers.includes(pid),
      // The page's header shows these from the start, so they stay as they were until the next screen.
      status,
      money: moneyBefore[pid],
      newStatus: state.gameData.playerStatuses[pid],
      newMoney: state.gameData.money[pid],
      revived: revived.includes(pid),
      candles: candles[pid] ?? 0,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      // Each phone sends this to its own account, which saves it only if the question is theirs.
      ...(q.studyId ? { study: { questionId: q.studyId, round: state.gameData.round, answer: Number.isInteger(answered) && q.choiceMap?.[answered] !== undefined ? [q.choiceMap[answered]] : [] } } : {}),
      message: correct
        ? (revived.includes(pid) ? '🕯️ You’re alive again!' : status === 'ghost' ? `🕯️ Candle lit: ${candles[pid]} of ${HAUNT_CANDLES}` : `✅ Correct! +$${stake}`)
        : state.gameData.killingFloorPlayers.includes(pid) ? '💀 Down to the Crypt!'
        : status === 'ghost' ? `❌ Wrong. ${candles[pid]} of ${HAUNT_CANDLES} candles lit` : '❌ Wrong',
    };
  }
}

/** Send this round's wrong answerers down to a mini-game (random unless one is given, as tests do). */
export function startKillingFloor(state: GameState, forced?: MiniGame) {
  const gd = state.gameData;
  const floor: string[] = gd.killingFloorPlayers;
  const miniGame = forced ?? pickMiniGame(floor.length, gd.playedMiniGames);
  const solo = floor.length === 1;
  // The clock starts once the TV's title card has gone.
  const start = Date.now() + TITLE_CARD_MS;
  gd.killingFloorMiniGame = miniGame;
  gd.playedMiniGames = [...(gd.playedMiniGames || []), miniGame];
  gd.killingFloorAnswers = {};
  gd.hotPotatoPasses = 0;
  gd.hotPotatoHolder = null;
  gd.auctionBids = {};
  gd.fateCalls = {};
  state.phase = 'KILLING_FLOOR';

  const how = (solo && SOLO_HOW[miniGame]) || MINI_GAME_HOW[miniGame];
  const hostData: Record<string, any> = {
    phase: 'KILLING_FLOOR',
    round: gd.round,
    totalRounds: gd.totalRounds,
    miniGame,
    miniGameName: MINI_GAME_NAMES[miniGame],
    miniGameSubtitle: how,
    killingFloorPlayers: floor,
    playerStatuses: gd.playerStatuses,
    playerMoney: gd.money,
    ghostStreaks: gd.ghostStreaks,
    flavor: randomFlavor('KILLING_FLOOR'),
    solo,
    calls: gd.fateCalls,
    settled: [],
    callsCloseAt: start + CALL_SECONDS * 1000,
    shiftOnResume: ['callsCloseAt'],
  };
  let mine: (pid: string) => Record<string, any> = () => ({});
  let data: any = { type: miniGame };

  if (miniGame === 'spin' || miniGame === 'hotpotato') {
    // Run by the server a scoop or a knock at a time: no countdown to give the ending away.
    const ms = miniGame === 'spin' ? GRAVE_SCOOP_MS : COFFIN_KNOCK_MS;
    Object.assign(hostData, {
      tickAt: start + ms,
      tickMs: ms,
      autoAdvanceAt: start + ms,
      autoAdvanceAction: miniGame === 'spin' ? 'GRAVE_DIG' : 'COFFIN_KNOCK',
    });
    hostData.shiftOnResume.push('tickAt');
  } else {
    const duration = miniGame === 'memory' ? SEANCE_SHOW_TIME : CRYPT_TIME[miniGame]!;
    Object.assign(hostData, {
      timerStart: start,
      timerDuration: duration,
      autoAdvanceAt: start + duration * 1000,
      autoAdvanceAction: miniGame === 'memory' ? 'SEANCE_HIDE' : 'FORCE_KILLING_FLOOR_RESOLVE',
    });
  }

  if (miniGame === 'spin') {
    data = { type: 'spin', scoop: 1, out: {} as Record<string, number>, woke: false };
    hostData.grave = graveView(data);
  } else if (miniGame === 'math') {
    data = { type: 'math', ...skullLock() };
    hostData.lock = { numbers: data.numbers, target: data.target };
  } else if (miniGame === 'password') {
    data = { type: 'password', ...fiveDoors() };
    hostData.doorRow = data.doors;
    hostData.clues = data.clues;
  } else if (miniGame === 'memory') {
    data = { type: 'memory', ...seance(), stage: 'show' };
    hostData.grid = data.grid;
    hostData.seanceStage = 'show';
    mine = (pid) => ({ grid: floor.includes(pid) ? data.grid : null, seanceStage: 'show' });
  } else if (miniGame === 'hotpotato') {
    const holder = floor[Math.floor(Math.random() * floor.length)];
    data = { type: 'hotpotato', startHolder: holder, knock: 0, shoved: false, paid: null };
    gd.hotPotatoHolder = holder;
    gd.killingFloorData = data;
    hostData.hotPotatoHolder = holder;
    hostData.coffin = coffinView(state);
    mine = (pid) => ({ hotPotatoHolder: holder, isHolder: pid === holder });
  } else if (miniGame === 'scramble') {
    data = { type: 'scramble', ...epitaph() };
    hostData.scrambled = data.scrambled;
  } else if (miniGame === 'reaction') {
    // The TV and phones show WAIT until revealAt, then DROP. Phones read it from the TV's data
    // (player-stream), which is where a pause shifts it (shiftOnResume).
    const revealAt = start + 2000 + Math.floor(Math.random() * 4000);
    data = { type: 'reaction' };
    hostData.revealAt = revealAt;
    hostData.shiftOnResume.push('revealAt');
    // A bat to flinch at, when there's room for one well clear of the drop.
    const room = revealAt - start - 2200;
    if (room > 0) hostData.batBefore = 1100 + Math.floor(Math.random() * room);
  } else if (miniGame === 'auction') {
    // Together: everyone can offer up to the same amount. Alone: the ferryman's price is secret.
    const cash = (pid: string) => gd.money[pid] || 0;
    const cap = solo ? cash(floor[0]) : fareCap(floor.map(cash));
    data = {
      type: 'auction',
      reserves: Object.fromEntries(floor.map((pid) => [pid, secretFare(cash(pid))])),
      caps: Object.fromEntries(floor.map((pid) => [pid, cap])),
    };
    hostData.fareCap = cap;
    mine = (pid) => ({ maxBid: floor.includes(pid) ? cap : 0 });
  }

  gd.killingFloorData = data;
  state.hostData = hostData;
  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'KILLING_FLOOR',
      miniGame,
      miniGameName: MINI_GAME_NAMES[miniGame],
      how,
      killingFloorPlayers: floor,
      isOnFloor: floor.includes(pid),
      status: gd.playerStatuses[pid],
      candles: gd.ghostStreaks[pid] || 0,
      money: gd.money[pid],
      solo,
      timerStart: start,
      ...(hostData.timerDuration ? { timerDuration: hostData.timerDuration } : {}),
      ...mine(pid),
    };
  }
}

/** The Séance hides its symbols and asks where one of them was. */
function askSeance(state: GameState) {
  const now = Date.now();
  const data = state.gameData.killingFloorData;
  data.stage = 'ask';
  const floor: string[] = state.gameData.killingFloorPlayers;
  const { grid: _grid, ...rest } = state.hostData;
  state.hostData = {
    ...rest,
    seanceStage: 'ask',
    seanceTarget: data.target,
    tiles: SEANCE_TILES,
    timerStart: now,
    timerDuration: SEANCE_ANSWER_TIME,
    autoAdvanceAt: now + SEANCE_ANSWER_TIME * 1000,
    autoAdvanceAction: 'FORCE_KILLING_FLOOR_RESOLVE',
  };
  for (const pid of state.playerOrder) {
    const { grid: _g, ...pd } = state.playerData[pid] || {};
    state.playerData[pid] = {
      ...pd,
      seanceStage: 'ask',
      seanceTarget: floor.includes(pid) ? data.target : null,
      tiles: SEANCE_TILES,
      timerStart: now,
      timerDuration: SEANCE_ANSWER_TIME,
    };
  }
}

/**
 * Everyone down there has done what they can: hold on the finished game for a moment, then the
 * results. Under the gate that waits for the drop too, so someone who jumped early is seen to.
 */
function closeCrypt(state: GameState) {
  if (state.hostData?.closing) return;
  const now = Date.now();
  const drop = state.gameData.killingFloorMiniGame === 'reaction' ? (Number(state.hostData?.revealAt) || 0) + 1000 : 0;
  const { timerStart: _s, timerDuration: _d, tickAt: _t, tickMs: _m, ...rest } = state.hostData;
  state.hostData = {
    ...rest,
    closing: true,
    autoAdvanceAt: Math.max(now + CRYPT_HOLD_MS, drop),
    autoAdvanceAction: 'FORCE_KILLING_FLOOR_RESOLVE',
  };
}

/** Skulls that open the lock, for the reveal when nobody found any. */
function lockSolution(numbers: number[], target: number): number[] {
  for (let mask = 1; mask < 1 << numbers.length; mask++) {
    const picked = numbers.map((_, i) => i).filter((i) => mask & (1 << i));
    if (opensLock(numbers, target, picked)) return picked;
  }
  return [];
}

const dollars = (n: number) => `$${n.toLocaleString('en-US')}`;

/** Why one of them lived or died, in a few words that fit under their face on the TV and after "you" on their phone. */
function whyFate(state: GameState, pid: string, floor: string[], dying: Set<string>): string {
  const gd = state.gameData;
  const data = gd.killingFloorData;
  const answer = gd.killingFloorAnswers[pid];
  const dies = dying.has(pid);
  const solo = floor.length === 1;
  switch (gd.killingFloorMiniGame as MiniGame) {
    case 'spin':
      if (dies) return 'still digging when the dead woke';
      return `out with ${dollars(data.out[pid] ?? 0)}`;
    case 'math':
    case 'scramble': {
      const lock = gd.killingFloorMiniGame === 'math';
      if (!dies) return lock ? 'opened the lock' : 'spelled it right';
      const misses = Number(state.playerData[pid]?.misses) || 0;
      const tries = misses ? `${misses} wrong ${misses === 1 ? 'try' : 'tries'}, then` : '';
      return tries ? `${tries} out of time` : lock ? 'never opened the lock' : 'never spelled it';
    }
    case 'password':
      if (answer === undefined) return 'never picked a door';
      return dies ? `door ${answer}: a dead end` : `door ${answer}: the way out`;
    case 'memory':
      if (answer === undefined) return 'never picked a tile';
      return dies ? `picked ${data.grid[answer]}, not ${data.target}` : `found ${data.target}`;
    case 'hotpotato':
      return dies ? 'had the coffin when it opened' : 'didn’t have the coffin';
    case 'reaction': {
      const t = answer as GateTap | undefined;
      if (!t) return 'never jumped';
      if (t.early) return 'jumped too early';
      const ms = Math.max(0, t.at - (Number(state.hostData?.revealAt) || 0));
      const time = `${(ms / 1000).toFixed(2)} s`;
      if (solo) return dies ? `${time}: over the 1 second limit` : `${time}: in time`;
      if (dies) return `${time}: the slowest`;
      // The slowest only dies when nobody broke the rules, which is the part nobody could tell.
      const times = floor.map((p) => gd.killingFloorAnswers[p] as GateTap | undefined).filter((x): x is GateTap => Boolean(x) && !x!.early);
      const slowest = times.length > 1 && t.at === Math.max(...times.map((x) => x.at));
      return slowest ? `${time}: slowest, but someone else fell` : time;
    }
    case 'auction': {
      const bid = Number(gd.auctionBids[pid]) || 0;
      if (solo) return dies ? `paid ${dollars(bid)}: not enough` : `paid ${dollars(bid)}: enough`;
      const lowest = Math.min(...floor.map((p) => Number(gd.auctionBids[p]) || 0));
      if (floor.every((p) => (Number(gd.auctionBids[p]) || 0) === lowest)) return dies ? `all paid ${dollars(bid)}: the ferryman picked` : `all paid ${dollars(bid)}: not picked`;
      return dies ? `paid ${dollars(bid)}: the smallest fare` : `paid ${dollars(bid)}`;
    }
  }
}

function resolveKillingFloor(state: GameState) {
  const now = Date.now();
  const miniGame = state.gameData.killingFloorMiniGame as MiniGame;
  const data = state.gameData.killingFloorData;
  const floor: string[] = seated(state, state.gameData.killingFloorPlayers);
  state.gameData.killingFloorPlayers = floor;
  const gd = state.gameData;
  const answers = gd.killingFloorAnswers;
  const solo = floor.length === 1;
  const dying = new Set<string>();
  const moneyBefore: Record<string, number> = { ...gd.money };

  if (miniGame === 'spin') {
    // The dead woke: everyone still digging is theirs. Otherwise whoever is left climbs out with the lot.
    for (const pid of floor) {
      if (data.out[pid] !== undefined) gd.money[pid] += data.out[pid];
      else if (data.woke) dying.add(pid);
      else {
        data.out = { ...data.out, [pid]: GRAVE_GOLD[data.scoop] };
        gd.money[pid] += data.out[pid];
      }
    }
  } else if (miniGame === 'math' || miniGame === 'scramble') {
    // Only a right answer is ever recorded.
    for (const pid of floor) if (answers[pid] === undefined) dying.add(pid);
  } else if (miniGame === 'password') {
    for (const pid of floor) if (answers[pid] !== data.exit) dying.add(pid);
  } else if (miniGame === 'memory') {
    for (const pid of floor) if (answers[pid] !== data.targetIndex) dying.add(pid);
  } else if (miniGame === 'hotpotato') {
    // It opens on whoever has it.
    for (const pid of floor) if (pid === gd.hotPotatoHolder) dying.add(pid);
  } else if (miniGame === 'reaction') {
    const revealAt = Number(state.hostData?.revealAt) || 0;
    const tap = (pid: string) => answers[pid] as GateTap | undefined;
    if (solo) {
      const t = tap(floor[0]);
      if (!t || t.early || t.at - revealAt > GATE_SOLO_WINDOW_MS) dying.add(floor[0]);
    } else {
      // Too early or never: dead. If everyone tapped in time, the slowest is.
      for (const pid of floor) if (!tap(pid) || tap(pid)!.early) dying.add(pid);
      const valid = floor.filter((pid) => tap(pid) && !tap(pid)!.early).sort((a, b) => tap(a)!.at - tap(b)!.at);
      if (dying.size === 0 && valid.length > 0) dying.add(valid[valid.length - 1]);
    }
  } else if (miniGame === 'auction') {
    const bids = gd.auctionBids;
    for (const pid of floor) {
      if (bids[pid] === undefined) bids[pid] = 0;
      gd.money[pid] = Math.max(0, gd.money[pid] - bids[pid]);
    }
    if (solo) {
      if (bids[floor[0]] < (data.reserves?.[floor[0]] ?? 0)) dying.add(floor[0]);
    } else if (floor.length > 1) {
      // The smallest fare is left behind. If everyone offered the same, the ferryman picks one of
      // them, so they can't agree to all offer nothing and walk away.
      const lowest = Math.min(...floor.map((pid) => bids[pid]));
      const atLowest = floor.filter((pid) => bids[pid] === lowest);
      if (atLowest.length === floor.length) dying.add(atLowest[Math.floor(Math.random() * atLowest.length)]);
      else for (const pid of atLowest) dying.add(pid);
    }
  }

  const why = Object.fromEntries(floor.map((pid) => [pid, whyFate(state, pid, floor, dying)]));

  // What the phones' headers go on showing until the TV has told the story.
  const statusBefore: Record<string, PlayerStatus> = { ...gd.playerStatuses };
  const dead: string[] = [];
  const survived: string[] = [];
  for (const pid of floor) {
    if (dying.has(pid)) {
      dead.push(pid);
      bumpStat(state, 'deaths', pid);
      state.gameData.playerStatuses[pid] = 'ghost';
      state.gameData.ghostStreaks[pid] = 0;
    } else {
      survived.push(pid);
      bumpStat(state, 'survived', pid);
    }
  }

  // The calls: a right one pays, and lights a ghost's candle.
  const callResults: Record<string, FateCall & { right: boolean; cash: number; revived: boolean }> = {};
  for (const [pid, call] of Object.entries((gd.fateCalls || {}) as Record<string, FateCall>)) {
    if (floor.includes(pid) || !floor.includes(call.target) || !state.players[pid] || state.players[pid].left) continue;
    const right = call.lives === survived.includes(call.target);
    const cash = right ? (call.lives ? CALL_LIVES_CASH : CALL_DOOM_CASH) : 0;
    gd.money[pid] += cash;
    if (right) bumpStat(state, 'calls', pid);
    callResults[pid] = { ...call, right, cash, revived: right && statusBefore[pid] === 'ghost' && lightCandle(state, pid) };
  }

  // The only one still breathing gets a moment, and a little something for it.
  const breathing = seated(state, state.playerOrder).filter((pid) => gd.playerStatuses[pid] === 'alive');
  const lastBreathing = dead.length > 0 && breathing.length === 1 ? breathing[0] : null;
  if (lastBreathing) gd.money[lastBreathing] += LAST_BREATH_CASH;
  const nobodyBreathing = dead.length > 0 && breathing.length === 0;

  syncTriviaScores(state);

  let revealAnswer: any = null;
  if (miniGame === 'spin') revealAnswer = { woke: data.woke, scoop: data.scoop, out: data.out };
  if (miniGame === 'math') {
    const solver = floor.find((pid) => answers[pid]);
    revealAnswer = { numbers: data.numbers, target: data.target, solution: (solver && answers[solver]) || lockSolution(data.numbers, data.target) };
  }
  if (miniGame === 'password') revealAnswer = data.exit;
  if (miniGame === 'scramble') revealAnswer = data.word;
  if (miniGame === 'hotpotato') revealAnswer = gd.hotPotatoHolder;
  if (miniGame === 'auction') revealAnswer = gd.auctionBids;
  if (miniGame === 'memory') revealAnswer = { grid: data.grid, targetIndex: data.targetIndex };
  if (miniGame === 'reaction') {
    const revealAt = Number(state.hostData?.revealAt) || 0;
    revealAnswer = Object.fromEntries(floor.map((pid) => {
      const t = answers[pid] as GateTap | undefined;
      return [pid, t ? (t.early ? 'early' : Math.max(0, t.at - revealAt)) : null];
    }));
  }

  state.phase = 'KILLING_FLOOR_RESULTS';
  // The TV shows the survivors, then each death with its own beat (lib/party/reveal-timelines.ts).
  const revealExtras = { calls: Object.keys(callResults).length > 0, last: Boolean(lastBreathing) || nobodyBreathing };
  const reveal = killingFloorReveal(survived.length, dead.length, revealExtras);
  const resultsTime = revealSeconds(reveal.timeline);
  state.hostData = {
    phase: 'KILLING_FLOOR_RESULTS',
    round: gd.round,
    totalRounds: gd.totalRounds,
    miniGame,
    miniGameName: MINI_GAME_NAMES[miniGame],
    dead,
    survived,
    callResults,
    lastBreathing,
    nobodyBreathing,
    revealExtras,
    answer: revealAnswer,
    why,
    how: (solo && SOLO_HOW[miniGame]) || MINI_GAME_HOW[miniGame],
    solo,
    ...(miniGame === 'auction' && solo ? { reserve: data.reserves?.[floor[0]] ?? 0 } : {}),
    ...(miniGame === 'password' ? { doors: { ...answers }, doorRow: data.doors } : {}),
    killingFloorPlayers: floor,
    playerStatuses: gd.playerStatuses,
    playerMoney: gd.money,
    ghostStreaks: gd.ghostStreaks,
    flavor: dead.length > 0 ? randomFlavor('DEATH') : randomFlavor('SURVIVE'),
    revealMs: reveal.timeline[reveal.timeline.length - 1],
    timerStart: now,
    timerDuration: resultsTime,
    autoAdvanceAt: now + resultsTime * 1000,
    autoAdvanceAction: 'NEXT_TRIVIA_ROUND',
  };

  for (const pid of state.playerOrder) {
    const isDead = dead.includes(pid);
    const isOnFloor = floor.includes(pid);
    state.playerData[pid] = {
      phase: 'KILLING_FLOOR_RESULTS',
      miniGame,
      miniGameName: MINI_GAME_NAMES[miniGame],
      killingFloorPlayers: floor,
      dead,
      isDead,
      isOnFloor,
      // The page's header shows these from the start, so they stay as they were until the next screen.
      status: statusBefore[pid],
      money: moneyBefore[pid],
      newStatus: gd.playerStatuses[pid],
      newMoney: gd.money[pid],
      candles: callResults[pid]?.revived ? HAUNT_CANDLES : gd.ghostStreaks[pid] || 0,
      call: callResults[pid] ?? null,
      lastBreathing: pid === lastBreathing,
      yourAnswer: answers[pid],
    };
  }
}

async function nextRoundOrEscape(state: GameState) {
  if (state.gameData.round >= state.gameData.totalRounds) {
    startFinalEscape(state);
  } else {
    await startTriviaRound(state);
  }
}

/**
 * Starting steps by standing: the richest start ESCAPE_START_SPREAD steps in, the poorest at the
 * start, the rest between (ties share a step). Ghosts start one step further back.
 */
export function escapeStartSteps(state: GameState, racers: string[]): Record<string, number> {
  const n = racers.length;
  const money = (pid: string) => state.gameData.money[pid] || 0;
  const steps: Record<string, number> = {};
  for (const pid of racers) {
    const below = racers.filter((o) => money(o) < money(pid)).length;
    let step = n <= 1 ? 0 : Math.round((ESCAPE_START_SPREAD * below) / (n - 1));
    if (state.gameData.playerStatuses[pid] === 'ghost') step = Math.max(0, step - 1);
    steps[pid] = step;
  }
  return steps;
}

function startFinalEscape(state: GameState) {
  const racers = seated(state, state.playerOrder);
  state.gameData.escapeRacers = racers;
  state.gameData.escapeProgress = escapeStartSteps(state, racers);
  state.gameData.escapeQuestionIndex = state.gameData.totalRounds;
  state.gameData.escapeAsked = 0;
  state.gameData.escapedPlayers = [];
  state.gameData.winnerId = null;
  if (racers.length === 0) {
    endTriviaGame(state);
    return;
  }
  askEscapeQuestion(state);
}

function askEscapeQuestion(state: GameState) {
  const now = Date.now();
  const gd = state.gameData;
  const q = gd.questions[gd.escapeQuestionIndex] as TriviaQuestion | undefined;
  if (!q || gd.escapeAsked >= MAX_ESCAPE_QUESTIONS) {
    // Out of questions: the doors open for whoever got furthest.
    crownFurthest(state);
    return;
  }
  gd.escapeAsked++;
  gd.currentEscapeQuestion = q;
  gd.escapeAnswers = {};
  const maxProg = Math.max(...gd.escapeRacers.map((pid: string) => gd.escapeProgress[pid] || 0));

  state.phase = 'FINAL_ESCAPE';
  state.hostData = {
    phase: 'FINAL_ESCAPE',
    question: q.question,
    choices: q.choices,
    category: q.category,
    escapeNumber: gd.escapeAsked,
    escapeProgress: gd.escapeProgress,
    escapeRacers: gd.escapeRacers,
    escapedPlayers: gd.escapedPlayers,
    playerStatuses: gd.playerStatuses,
    playerMoney: gd.money,
    escapeStepsNeeded: ESCAPE_STEPS,
    timerStart: now,
    timerDuration: escapeTime(state),
    autoAdvanceAt: now + escapeTime(state) * 1000,
    autoAdvanceAction: 'FORCE_ESCAPE_ADVANCE',
  };

  for (const pid of state.playerOrder) {
    if (!gd.escapeRacers.includes(pid)) continue;
    state.playerData[pid] = {
      phase: 'FINAL_ESCAPE',
      question: q.question,
      choices: q.choices,
      category: q.category,
      status: gd.playerStatuses[pid],
      escapeProgress: gd.escapeProgress[pid],
      escapeStepsNeeded: ESCAPE_STEPS,
      money: gd.money[pid],
      timerStart: now,
      timerDuration: escapeTime(state),
      flavor: `🚪 ${ESCAPE_STEPS - (gd.escapeProgress[pid] || 0)} step${ESCAPE_STEPS - (gd.escapeProgress[pid] || 0) === 1 ? '' : 's'} to the door. First one out wins!`,
      // Anyone not in the lead may gamble: +2 steps if right, −2 if wrong.
      allowDoubleDown: (gd.escapeProgress[pid] || 0) < maxProg,
    };
  }
}

function resolveEscapeAnswers(state: GameState) {
  const gd = state.gameData;
  const q = gd.currentEscapeQuestion as TriviaQuestion;
  const moves: Record<string, { delta: number; correct: boolean; answered: boolean; doubleDown: boolean }> = {};

  for (const pid of gd.escapeRacers as string[]) {
    const ans = gd.escapeAnswers[pid];
    const correct = Boolean(ans) && ans.answer === q.answer;
    const doubleDown = Boolean(ans?.doubleDown);
    const before = gd.escapeProgress[pid] || 0;
    let after = before;
    if (correct) {
      gd.money[pid] += ESCAPE_CORRECT_CASH;
      after = before + (doubleDown ? 2 : 1);
    } else if (doubleDown) {
      after = before - 2;
    }
    after = Math.max(0, Math.min(ESCAPE_STEPS, after));
    gd.escapeProgress[pid] = after;
    moves[pid] = { delta: after - before, correct, answered: Boolean(ans), doubleDown };
  }

  // Everyone who reached the door this question escapes; the richest of them wins.
  const escapers = (gd.escapeRacers as string[]).filter((pid) => gd.escapeProgress[pid] >= ESCAPE_STEPS);
  let winner: string | null = null;
  if (escapers.length) {
    winner = [...escapers].sort((a, b) => (gd.money[b] || 0) - (gd.money[a] || 0))[0];
  } else {
    const outOfQuestions = !gd.questions[gd.escapeQuestionIndex + 1] || gd.escapeAsked >= MAX_ESCAPE_QUESTIONS;
    if (outOfQuestions) winner = furthestRacer(state);
  }
  gd.escapeQuestionIndex++;
  showEscapeResults(state, moves, escapers, winner, q);
}

function furthestRacer(state: GameState): string | null {
  const gd = state.gameData;
  return [...(gd.escapeRacers as string[])].sort((a, b) =>
    (gd.escapeProgress[b] - gd.escapeProgress[a]) || ((gd.money[b] || 0) - (gd.money[a] || 0)))[0] ?? null;
}

function crownFurthest(state: GameState) {
  const winner = furthestRacer(state);
  if (!winner) {
    endTriviaGame(state);
    return;
  }
  showEscapeResults(state, {}, [], winner, null);
}

function showEscapeResults(
  state: GameState,
  moves: Record<string, { delta: number; correct: boolean; answered: boolean; doubleDown: boolean }>,
  escapers: string[],
  winner: string | null,
  q: TriviaQuestion | null,
) {
  const now = Date.now();
  const gd = state.gameData;
  for (const pid of escapers) {
    gd.playerStatuses[pid] = 'escaped';
    if (!gd.escapedPlayers.includes(pid)) gd.escapedPlayers.push(pid);
  }
  if (winner) {
    gd.winnerId = winner;
    gd.playerStatuses[winner] = 'escaped';
    if (!gd.escapedPlayers.includes(winner)) gd.escapedPlayers.push(winner);
    gd.money[winner] += ESCAPE_WIN_BONUS;
  }
  syncTriviaScores(state);

  const winnerName = winner ? state.players[winner]?.name : null;
  const time = winner ? ESCAPE_WINNER_TIME : ESCAPE_RESULTS_TIME;
  state.phase = 'ESCAPE_RESULTS';
  state.hostData = {
    phase: 'ESCAPE_RESULTS',
    question: q?.question ?? null,
    choices: q?.choices ?? null,
    correctAnswer: q ? q.answer : null,
    escapeNumber: gd.escapeAsked,
    escapeMoves: moves,
    escapeProgress: gd.escapeProgress,
    escapeRacers: gd.escapeRacers,
    escapedPlayers: gd.escapedPlayers,
    escapeStepsNeeded: ESCAPE_STEPS,
    playerStatuses: gd.playerStatuses,
    playerMoney: gd.money,
    winnerId: winner,
    winnerName,
    winBonus: ESCAPE_WIN_BONUS,
    timerStart: now,
    timerDuration: time,
    autoAdvanceAt: now + time * 1000,
    autoAdvanceAction: 'NEXT_ESCAPE_STEP',
  };

  for (const pid of state.playerOrder) {
    const move = moves[pid];
    const base = {
      status: gd.playerStatuses[pid],
      escapeProgress: gd.escapeProgress[pid] || 0,
      escapeStepsNeeded: ESCAPE_STEPS,
      money: gd.money[pid],
      winnerId: winner,
      winnerName,
    };
    state.playerData[pid] = pid === winner
      ? { ...base, phase: 'ESCAPED', winner: true, bonus: ESCAPE_WIN_BONUS }
      : {
        ...base,
        phase: 'ESCAPE_RESULTS',
        correct: move?.correct ?? false,
        answered: move?.answered ?? false,
        delta: move?.delta ?? 0,
        doubleDown: move?.doubleDown ?? false,
        correctAnswer: q ? q.answer : null,
        choices: q?.choices ?? null,
        escaped: gd.playerStatuses[pid] === 'escaped',
      };
  }
}

function endTriviaGame(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  syncTriviaScores(state);
  const winner = state.gameData.winnerId as string | null;
  state.hostData = {
    phase: 'FINAL_RESULTS',
    escapedPlayers: state.gameData.escapedPlayers,
    playerStatuses: state.gameData.playerStatuses,
    playerMoney: state.gameData.money,
    winnerId: winner,
    winnerName: winner ? state.players[winner]?.name : null,
    flavor: 'Do come again. We always have a coffin free.',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'FINAL_RESULTS',
      status: state.gameData.playerStatuses[pid],
      money: state.gameData.money[pid],
      escaped: state.gameData.playerStatuses[pid] === 'escaped',
      winner: pid === winner,
    };
  }
}
