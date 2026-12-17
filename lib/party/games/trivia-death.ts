import { GameState } from '../types';
import { waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { getRandomTriviaQuestions, TriviaQuestion } from '../prompts';
import { killingFloorReveal, revealSeconds, triviaReveal } from '../reveal-timelines';

const TOTAL_ROUNDS = 7;
const QUESTION_TIME = 15;
const KILLING_FLOOR_TIME = 10;
const SPIN_TIME = 6;
/**
 * The TV covers the screen with a "The Killing Floor" title card for this long on entering it
 * (components/party/HostShow.tsx), so a mini-game's clock starts after it.
 */
export const TITLE_CARD_MS = 2600;
/** The Séance shows its symbols for this long, then asks where one of them was. */
const SEANCE_SHOW_TIME = 4;
const SEANCE_ANSWER_TIME = 8;
/** Alone on the Chainsaw floor you live if you tap within this long of the "TAP!" (server time). */
export const CHAINSAW_SOLO_WINDOW_MS = 1000;
/** A tap this close before the reveal still counts, for phones whose clock runs slightly ahead. */
const CHAINSAW_EARLY_GRACE_MS = 150;
/** Wheel of Misfortune: each spinner's chance of dying, alone or not. */
const WHEEL_DEATH_CHANCE = 0.4;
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
export type MiniGame = 'spin' | 'math' | 'password' | 'memory' | 'hotpotato' | 'scramble' | 'reaction' | 'auction';
type ReactionTap = { at: number; early: boolean };

const MINI_GAMES: MiniGame[] = ['spin', 'math', 'password', 'memory', 'hotpotato', 'scramble', 'reaction', 'auction'];

const MINI_GAME_NAMES: Record<MiniGame, string> = {
  spin:      'Wheel of Misfortune',
  math:      'Death Math',
  password:  'Russian Roulette',
  memory:    'The Séance',
  hotpotato: 'Hot Coffin',
  scramble:  'Coffin Scramble',
  reaction:  'Chainsaw Dodge',
  auction:   'Grim Auction',
};

const MINI_GAME_SUBTITLES: Record<MiniGame, string> = {
  spin:      'Fate decides who dies. The killer spins the wheel...',
  math:      'Solve the equation or meet your maker.',
  password:  'One door hides the killer. Pick a door... or one gets picked for you.',
  memory:    'Memorize the symbols. The spirits will ask where one was.',
  hotpotato: 'Your phone is a ticking coffin. Tap to pass the doom!',
  scramble:  'Unscramble the word before the killer unscrambles YOU.',
  reaction:  'Wait for the green... then TAP. Too early or too slow and you\'re sawn in half.',
  auction:   'Bid your hard-earned cash to escape the floor.',
};

/** Subtitles for a lone player, whose rules differ (see resolveKillingFloor). */
const SOLO_SUBTITLES: Partial<Record<MiniGame, string>> = {
  reaction: 'Wait for the green, then TAP within a second. Too early or too slow and you\'re sawn in half.',
  auction:  'The killer has a secret price. Bid at least that much to walk free. Your bid is spent.',
};

const HOST_FLAVOR: Record<string, string[]> = {
  QUESTION: [
    'Answer correctly, or I\'ll be seeing you shortly...',
    'Take your time. The Killing Floor isn\'t going anywhere.',
    'Such confident faces. We\'ll see how long that lasts.',
    'Every correct answer buys you one more minute of life.',
    'I\'ve redecorated the Killing Floor. You\'re going to hate it.',
  ],
  KILLING_FLOOR: [
    'Welcome to my favorite part of the evening.',
    'Don\'t worry. This will only hurt... a lot.',
    'The screaming always starts here.',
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

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A mini-game that works for this many players: Hot Coffin needs someone to pass to. */
export function pickMiniGame(floorCount: number): MiniGame {
  const games = MINI_GAMES.filter((g) => g !== 'hotpotato' || floorCount >= 2);
  return games[Math.floor(Math.random() * games.length)];
}

function generateMathQuestion(): { question: string; answer: number } {
  const ops = ['+', '-', '*'];
  const op = ops[Math.floor(Math.random() * ops.length)];
  let a: number, b: number, answer: number;
  if (op === '+') { a = Math.floor(Math.random() * 50) + 10; b = Math.floor(Math.random() * 50) + 10; answer = a + b; }
  else if (op === '-') { a = Math.floor(Math.random() * 50) + 30; b = Math.floor(Math.random() * 30) + 1; answer = a - b; }
  else { a = Math.floor(Math.random() * 9) + 2; b = Math.floor(Math.random() * 9) + 2; answer = a * b; }
  return { question: `${a} ${op === '*' ? '×' : op} ${b}`, answer };
}

const MEMORY_SYMBOLS = ['🦇', '🕷️', '💀', '🕯️', '🌙', '⚰️', '🔮', '🩸', '🗡️', '🦴'];
export const SEANCE_TILES = 6;

const SCRAMBLE_WORDS = [
  'GHOST', 'COFFIN', 'MURDER', 'KILLER', 'ESCAPE', 'HAUNT', 'CORPSE', 'VICTIM',
  'DAGGER', 'VENOM', 'TERROR', 'SCREAM', 'CURSED', 'WICKED', 'GRIEVE', 'MORTAL',
];
function pickScrambleWord(): { word: string; scrambled: string } {
  const word = SCRAMBLE_WORDS[Math.floor(Math.random() * SCRAMBLE_WORDS.length)];
  let scrambled = word;
  for (let i = 0; i < 10 && scrambled === word; i++) scrambled = shuffle(word.split('')).join('');
  return { word, scrambled };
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
      state.gameData.money[pid] = START_CASH; // Starting cash for hotel auctions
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

      case 'SUBMIT_KILLING_FLOOR_ANSWER': {
        if (state.phase !== 'KILLING_FLOOR') return;
        // Only players on the killing floor take part in its mini-game.
        if (!state.gameData.killingFloorPlayers.includes(playerId)) return;
        const mg = state.gameData.killingFloorMiniGame as MiniGame;

        if (mg === 'spin') return;

        if (mg === 'hotpotato') {
          // Pass the coffin to another random player on the floor.
          if (playerId !== state.gameData.hotPotatoHolder) return;
          const candidates = state.gameData.killingFloorPlayers.filter((p: string) => p !== playerId);
          if (candidates.length === 0) return;
          setHotPotatoHolder(state, candidates[Math.floor(Math.random() * candidates.length)]);
          state.gameData.hotPotatoPasses++;
          state.hostData = { ...state.hostData, passes: state.gameData.hotPotatoPasses };
          return;
        }

        if (mg === 'reaction') {
          if (state.gameData.killingFloorAnswers[playerId] !== undefined) return;
          // Judged on the server's clock against the reveal on the TV and phones.
          const now = Date.now();
          const revealAt = Number(state.hostData?.revealAt) || 0;
          const tap: ReactionTap = { at: now, early: now < revealAt - CHAINSAW_EARLY_GRACE_MS };
          state.gameData.killingFloorAnswers[playerId] = tap;
          if (killingFloorAllDone(state)) resolveKillingFloor(state);
          return;
        }

        if (mg === 'auction') {
          if (state.gameData.auctionBids[playerId] !== undefined) return;
          const raw = Math.floor(Number(action.answer) || 0);
          const bid = Math.max(0, Math.min(raw, state.gameData.money[playerId] || 0));
          state.gameData.auctionBids[playerId] = bid;
          if (killingFloorAllDone(state)) resolveKillingFloor(state);
          return;
        }

        if (mg === 'memory') {
          // No answers while the symbols are still showing; the answer is a tile's position.
          if (state.gameData.killingFloorData?.stage !== 'ask') return;
          if (!Number.isInteger(action.answer) || action.answer < 0 || action.answer >= SEANCE_TILES) return;
        }

        if (mg === 'password' && !(Number.isInteger(action.answer) && action.answer >= 1 && action.answer <= 5)) return;

        if (state.gameData.killingFloorAnswers[playerId] !== undefined) return;
        state.gameData.killingFloorAnswers[playerId] = action.answer;
        if (killingFloorAllDone(state)) resolveKillingFloor(state);
        break;
      }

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

  /** Stop waiting on someone who left, and keep them off the Killing Floor and the escape. */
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
            setHotPotatoHolder(state, gd.killingFloorPlayers[Math.floor(Math.random() * gd.killingFloorPlayers.length)]);
          }
          return;
        }
        if (killingFloorAllDone(state)) resolveKillingFloor(state);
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
  state.hostData = { ...state.hostData, hotPotatoHolder: next };
}

function everyoneAnswered(state: GameState) {
  const eligible = seated(state, state.playerOrder).filter((pid) => state.gameData.playerStatuses[pid] !== 'escaped');
  return waitingFor(state, eligible).every((pid) => state.gameData.currentAnswers[pid] !== undefined && state.gameData.currentAnswers[pid] !== null);
}

/** Whether everyone still on the floor has done what the mini-game asks (Wheel and Hot Coffin run on the clock). */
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
        ? '👻 Answer correctly 3 times in a row to resurrect!'
        : '💀 Answer wrong and you go to the Killing Floor...',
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

  const audience = closeAudienceVote(state, `trivia-${state.gameData.round}`);
  for (const [audienceId, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[audienceId];
    if (member && choice === String(correctIdx)) member.score++;
  }

  for (const pid of state.playerOrder) {
    // Someone who left isn't sent to the Killing Floor.
    if (!state.players[pid] || state.players[pid].left) continue;
    const status = state.gameData.playerStatuses[pid];
    if (status === 'escaped') continue;

    const answered = state.gameData.currentAnswers[pid];
    const correct = answered === correctIdx;
    if (correct) bumpStat(state, 'correct', pid);

    if (status === 'alive') {
      if (correct) {
        state.gameData.money[pid] += stake;
      } else {
        state.gameData.killingFloorPlayers.push(pid);
        roundRecord.killingFloor = true;
      }
    } else if (status === 'ghost') {
      if (correct) {
        state.gameData.ghostStreaks[pid]++;
        state.gameData.money[pid] += 200;
        if (state.gameData.ghostStreaks[pid] >= 3) {
          bumpStat(state, 'resurrected', pid);
          state.gameData.playerStatuses[pid] = 'alive';
          state.gameData.ghostStreaks[pid] = 0;
          state.gameData.money[pid] += 500; // resurrection bonus
        }
      } else {
        state.gameData.ghostStreaks[pid] = 0;
      }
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
    const status = state.gameData.playerStatuses[pid];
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
      status,
      ghostStreak: state.gameData.ghostStreaks[pid] || 0,
      money: state.gameData.money[pid],
      ...(q.explanation ? { explanation: q.explanation } : {}),
      // Each phone sends this to its own account, which saves it only if the question is theirs.
      ...(q.studyId ? { study: { questionId: q.studyId, round: state.gameData.round, answer: Number.isInteger(answered) && q.choiceMap?.[answered] !== undefined ? [q.choiceMap[answered]] : [] } } : {}),
      message: correct
        ? (status === 'ghost' ? `👻 Streak: ${state.gameData.ghostStreaks[pid]}/3 to resurrect` : `✅ Correct! +$${stake}`)
        : (state.gameData.killingFloorPlayers.includes(pid) ? '💀 To the Killing Floor!' : '❌ Wrong'),
    };
  }
}

/** Send this round's wrong answerers to a mini-game (random unless one is given, as tests do). */
export function startKillingFloor(state: GameState, forced?: MiniGame) {
  const floor: string[] = state.gameData.killingFloorPlayers;
  const miniGame = forced ?? pickMiniGame(floor.length);
  const solo = floor.length === 1;
  // The clock starts once the TV's title card has gone.
  const start = Date.now() + TITLE_CARD_MS;
  state.gameData.killingFloorMiniGame = miniGame;
  state.gameData.killingFloorAnswers = {};
  state.gameData.hotPotatoPasses = 0;
  state.gameData.hotPotatoHolder = null;
  state.gameData.auctionBids = {};
  state.phase = 'KILLING_FLOOR';

  const duration = miniGame === 'spin' ? SPIN_TIME : miniGame === 'memory' ? SEANCE_SHOW_TIME : KILLING_FLOOR_TIME;
  const hostData: Record<string, any> = {
    phase: 'KILLING_FLOOR',
    miniGame,
    miniGameName: MINI_GAME_NAMES[miniGame],
    miniGameSubtitle: (solo && SOLO_SUBTITLES[miniGame]) || MINI_GAME_SUBTITLES[miniGame],
    killingFloorPlayers: floor,
    playerStatuses: state.gameData.playerStatuses,
    playerMoney: state.gameData.money,
    flavor: randomFlavor('KILLING_FLOOR'),
    solo,
    timerStart: start,
    timerDuration: duration,
    autoAdvanceAt: start + duration * 1000,
    autoAdvanceAction: miniGame === 'memory' ? 'SEANCE_HIDE' : 'FORCE_KILLING_FLOOR_RESOLVE',
  };
  const extra: Record<string, (pid: string) => Record<string, any>> = {};
  let data: any = { type: miniGame };

  if (miniGame === 'spin') {
    // Every spinner, alone or not, has the same chance of the wheel stopping on death.
    const outcomes: Record<string, boolean> = {};
    for (const pid of floor) outcomes[pid] = Math.random() >= WHEEL_DEATH_CHANCE;
    data = { type: 'spin', outcomes };
  } else if (miniGame === 'math') {
    const mathQ = generateMathQuestion();
    data = { type: 'math', question: mathQ.question, answer: mathQ.answer };
    hostData.question = mathQ.question;
    extra.math = (pid) => ({ mathQuestion: floor.includes(pid) ? mathQ.question : null });
  } else if (miniGame === 'password') {
    data = { type: 'password', deathNumber: Math.floor(Math.random() * 5) + 1 };
  } else if (miniGame === 'memory') {
    const grid = shuffle(MEMORY_SYMBOLS).slice(0, SEANCE_TILES);
    const targetIndex = Math.floor(Math.random() * SEANCE_TILES);
    data = { type: 'memory', grid, targetIndex, target: grid[targetIndex], stage: 'show' };
    hostData.grid = grid;
    hostData.seanceStage = 'show';
    extra.memory = (pid) => ({ grid: floor.includes(pid) ? grid : null, seanceStage: 'show' });
  } else if (miniGame === 'hotpotato') {
    const holder = floor[Math.floor(Math.random() * floor.length)];
    state.gameData.hotPotatoHolder = holder;
    data = { type: 'hotpotato', startHolder: holder };
    hostData.hotPotatoHolder = holder;
    hostData.passes = 0;
    extra.hotpotato = (pid) => ({ hotPotatoHolder: holder, isHolder: pid === holder });
  } else if (miniGame === 'scramble') {
    const { word, scrambled } = pickScrambleWord();
    data = { type: 'scramble', word, scrambled };
    hostData.scrambled = scrambled;
    extra.scramble = (pid) => ({ scrambled: floor.includes(pid) ? scrambled : null });
  } else if (miniGame === 'reaction') {
    // The TV and phones show WAIT until revealAt, then TAP. Phones read it from the TV's data
    // (player-stream), which is where a pause shifts it (shiftOnResume).
    const revealAt = start + 2000 + Math.floor(Math.random() * 4000);
    data = { type: 'reaction' };
    hostData.revealAt = revealAt;
    hostData.shiftOnResume = ['revealAt'];
  } else if (miniGame === 'auction') {
    // Alone, the killer has a secret reserve price between 20% and 60% of your cash.
    const reserves: Record<string, number> = {};
    for (const pid of floor) {
      const cash = state.gameData.money[pid] || 0;
      reserves[pid] = Math.round((cash * (0.2 + Math.random() * 0.4)) / 10) * 10;
    }
    data = { type: 'auction', reserves };
    extra.auction = (pid) => ({ maxBid: floor.includes(pid) ? state.gameData.money[pid] : 0, solo });
  }

  state.gameData.killingFloorData = data;
  state.hostData = hostData;
  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'KILLING_FLOOR',
      miniGame,
      miniGameName: MINI_GAME_NAMES[miniGame],
      killingFloorPlayers: floor,
      isOnFloor: floor.includes(pid),
      status: state.gameData.playerStatuses[pid],
      money: state.gameData.money[pid],
      solo,
      timerStart: start,
      timerDuration: duration,
      ...(extra[miniGame]?.(pid) || {}),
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

function resolveKillingFloor(state: GameState) {
  const now = Date.now();
  const miniGame = state.gameData.killingFloorMiniGame as MiniGame;
  const data = state.gameData.killingFloorData;
  const floor: string[] = seated(state, state.gameData.killingFloorPlayers);
  state.gameData.killingFloorPlayers = floor;
  const answers = state.gameData.killingFloorAnswers;
  const solo = floor.length === 1;
  const dying = new Set<string>();

  if (miniGame === 'spin') {
    for (const pid of floor) if (!data.outcomes[pid]) dying.add(pid);
  } else if (miniGame === 'math') {
    for (const pid of floor) if (parseInt(answers[pid] ?? '-999', 10) !== data.answer) dying.add(pid);
  } else if (miniGame === 'password') {
    // Not picking a door doesn't make you safe: the killer picks one for you.
    for (const pid of floor) {
      if (answers[pid] === undefined) answers[pid] = Math.floor(Math.random() * 5) + 1;
      if (answers[pid] === data.deathNumber) dying.add(pid);
    }
  } else if (miniGame === 'memory') {
    for (const pid of floor) if (answers[pid] !== data.targetIndex) dying.add(pid);
  } else if (miniGame === 'hotpotato') {
    // Whoever is holding when time runs out dies.
    for (const pid of floor) if (pid === state.gameData.hotPotatoHolder) dying.add(pid);
  } else if (miniGame === 'scramble') {
    for (const pid of floor) if (String(answers[pid] || '').trim().toUpperCase() !== data.word) dying.add(pid);
  } else if (miniGame === 'reaction') {
    const revealAt = Number(state.hostData?.revealAt) || 0;
    const tap = (pid: string) => answers[pid] as ReactionTap | undefined;
    if (solo) {
      const t = tap(floor[0]);
      if (!t || t.early || t.at - revealAt > CHAINSAW_SOLO_WINDOW_MS) dying.add(floor[0]);
    } else {
      // Too early or never: dead. If everyone tapped in time, the slowest is.
      for (const pid of floor) if (!tap(pid) || tap(pid)!.early) dying.add(pid);
      const valid = floor.filter((pid) => tap(pid) && !tap(pid)!.early).sort((a, b) => tap(a)!.at - tap(b)!.at);
      if (dying.size === 0 && valid.length > 0) dying.add(valid[valid.length - 1]);
    }
  } else if (miniGame === 'auction') {
    const bids = state.gameData.auctionBids;
    for (const pid of floor) {
      if (bids[pid] === undefined) bids[pid] = 0;
      state.gameData.money[pid] = Math.max(0, state.gameData.money[pid] - bids[pid]);
    }
    if (solo) {
      if (bids[floor[0]] < (data.reserves?.[floor[0]] ?? 0)) dying.add(floor[0]);
    } else if (floor.length > 1) {
      // Lowest bid dies. If everyone bid the same, the killer picks one of them, so a floor
      // can't agree to all bid nothing and walk away.
      const lowest = Math.min(...floor.map((pid) => bids[pid]));
      const atLowest = floor.filter((pid) => bids[pid] === lowest);
      if (atLowest.length === floor.length) dying.add(atLowest[Math.floor(Math.random() * atLowest.length)]);
      else for (const pid of atLowest) dying.add(pid);
    }
  }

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

  syncTriviaScores(state);

  let revealAnswer: any = null;
  if (miniGame === 'math') revealAnswer = data.answer;
  if (miniGame === 'password') revealAnswer = data.deathNumber;
  if (miniGame === 'scramble') revealAnswer = data.word;
  if (miniGame === 'hotpotato') revealAnswer = state.gameData.hotPotatoHolder;
  if (miniGame === 'auction') revealAnswer = state.gameData.auctionBids;
  if (miniGame === 'memory') revealAnswer = { grid: data.grid, targetIndex: data.targetIndex };
  if (miniGame === 'reaction') {
    const revealAt = Number(state.hostData?.revealAt) || 0;
    revealAnswer = Object.fromEntries(floor.map((pid) => {
      const t = answers[pid] as ReactionTap | undefined;
      return [pid, t ? (t.early ? 'early' : Math.max(0, t.at - revealAt)) : null];
    }));
  }

  state.phase = 'KILLING_FLOOR_RESULTS';
  // The TV shows the survivors, then each death with its own beat (lib/party/reveal-timelines.ts).
  const reveal = killingFloorReveal(survived.length, dead.length);
  const resultsTime = revealSeconds(reveal.timeline);
  state.hostData = {
    phase: 'KILLING_FLOOR_RESULTS',
    miniGame,
    miniGameName: MINI_GAME_NAMES[miniGame],
    dead,
    survived,
    answer: revealAnswer,
    solo,
    ...(miniGame === 'auction' && solo ? { reserve: data.reserves?.[floor[0]] ?? 0 } : {}),
    ...(miniGame === 'password' ? { doors: { ...answers } } : {}),
    killingFloorPlayers: floor,
    playerStatuses: state.gameData.playerStatuses,
    playerMoney: state.gameData.money,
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
      status: state.gameData.playerStatuses[pid],
      yourAnswer: answers[pid],
      money: state.gameData.money[pid],
      message: !isOnFloor ? 'Look at the TV!' : isDead ? '💀 You\'ve been slain...' : '🎉 You survived!',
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
    flavor: 'The Murder Hotel thanks you for your... patronage.',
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
