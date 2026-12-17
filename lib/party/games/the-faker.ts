import { GameState } from '../types';
import { isPresent, waitingFor } from '../presence';
import { getRandomPrompts } from '../prompts';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { FAKER_CATEGORIES } from '../faker-categories';
import { fakerReveal, revealSeconds } from '../reveal-timelines';

// The Faker: everyone but one player gets a secret task (raise your hand if…, point at…).
// Every task has a category that everyone sees, the Faker included, so the Faker knows
// what kind of move to bluff. One Faker plays a few tasks in a row; after each freeze the
// TV shows the task and the room talks it over, then everyone votes. Nobody is knocked
// out: every player plays every round, and the round count set in the lobby is the real one.

/** Rounds when the room hasn't set any (settings.rounds, 1–5). Each round has its own Faker. */
export const DEFAULT_ROUNDS = 3;
/** Tasks the same Faker plays before the vote. */
export const TASKS_PER_ROUND = 3;
/** Time to press and hold the phone to read the task. */
const DELIVERY_TIME = 10;
/** The 3-2-1 before GO, the same on the TV and on the phones (both count to `goAt`). */
export const COUNTDOWN_MS = 3_200;
/** How long everyone holds their move after GO. */
export const FREEZE_MS = 6_000;
const DISCUSSION_TIME = 30;
const VOTING_TIME = 45;
/** Points: each detective who votes for the Faker. */
export const DETECTIVE_POINTS = 1000;
/** Points: the Faker, for each detective whose vote isn't on them. */
export const FAKER_POINTS_PER_MISS = 250;
/** Points: the Faker, for escaping (no more than half the detectives voted for them). */
export const FAKER_ESCAPE_BONUS = 1000;

export { FAKER_CATEGORIES };

export interface FakerTask { category: string; emoji: string; text: string }

/**
 * A task as stored ("[Hands up] Raise your hand if…") split into its category and text.
 * Tasks saved before categories existed have no tag, so the category is worked out from
 * the wording; anything unrecognised is acted out.
 */
export function parseFakerTask(raw: string): FakerTask {
  const s = String(raw ?? '').trim();
  const tag = /^\[([^\]]{1,40})\]\s*(.+)$/.exec(s);
  if (tag) {
    const known = Object.keys(FAKER_CATEGORIES).find((c) => c.toLowerCase() === tag[1].trim().toLowerCase());
    const category = known || tag[1].trim();
    return { category, emoji: FAKER_CATEGORIES[category] || '🎲', text: tag[2].trim() };
  }
  const category = inferCategory(s);
  return { category, emoji: FAKER_CATEGORIES[category], text: s };
}

function inferCategory(text: string): string {
  const t = text.toLowerCase();
  if (/\bthumbs?\b/.test(t)) return 'Thumbs up or down';
  if (/\b(raise|put up|hands? up)\b/.test(t) && /\bhands?\b/.test(t)) return 'Hands up';
  if (/\bpoint\b/.test(t)) return 'Point at someone';
  if (/\bfingers?\b|\bnumber of\b|\bhow many\b/.test(t)) return 'Hold up fingers';
  if (/\bface\b|\bexpression\b/.test(t)) return 'Make a face';
  return 'Act it out';
}

/** Rounds for this game: the lobby's setting (1–5) or the default. */
function roundCount(state: GameState): number {
  const r = Math.round(Number(state.settings?.rounds));
  return Number.isFinite(r) && r >= 1 && r <= 5 ? r : DEFAULT_ROUNDS;
}

const inRound = (state: GameState): string[] =>
  ((state.gameData.activePlayers as string[]) || []).filter((pid) => state.players[pid] && !state.players[pid].left);

const roundTasks = (state: GameState): FakerTask[] => ((state.gameData.tasks as string[]) || []).map(parseFakerTask);

/** What every screen shows during a round: where we are and the current task's category. */
function common(state: GameState) {
  const task = roundTasks(state)[state.gameData.taskIndex] || parseFakerTask('');
  return {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    taskNumber: state.gameData.taskIndex + 1,
    tasksPerRound: (state.gameData.tasks as string[]).length,
    category: task.category,
    categoryEmoji: task.emoji,
  };
}

export const fakerLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    state.gameData = {
      round: 1,
      totalRounds: roundCount(state),
      roundHistory: [] as any[],
      activePlayers: [...state.playerOrder],
      fakerId: null,
      tasks: [] as string[],
      taskIndex: 0,
      votes: {},
    };
    await startNewFakerRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'PROCEED_TO_ACTION':
        if (state.phase !== 'TASK_DELIVERY') return;
        startAction(state);
        break;

      case 'PROCEED_TO_DISCUSSION':
        if (state.phase !== 'ACTION') return;
        startDiscussion(state);
        break;

      case 'NEXT_FAKER_TASK':
        if (state.phase !== 'DISCUSSION') return;
        if (state.gameData.taskIndex + 1 < (state.gameData.tasks as string[]).length) {
          state.gameData.taskIndex++;
          startTask(state);
        } else {
          startVoting(state);
        }
        break;

      case 'PROCEED_TO_VOTING':
        // The host skipping the rest of the round's tasks straight to the vote.
        if (state.phase !== 'ACTION' && state.phase !== 'DISCUSSION') return;
        startVoting(state);
        break;

      case 'SUBMIT_VOTE': {
        if (state.phase !== 'VOTING') return;
        const players = inRound(state);
        if (!players.includes(playerId)) return;
        // A vote must name another player who is still in the round.
        if (action.votedFor === playerId || !players.includes(action.votedFor)) return;
        state.gameData.votes[playerId] = action.votedFor;
        state.playerData[playerId] = { ...state.playerData[playerId], hasVoted: true, votedFor: action.votedFor };
        if (everyoneVoted(state)) calculateFakerRoundResult(state);
        break;
      }

      case 'FORCE_FAKER_RESULTS':
        if (state.phase !== 'VOTING') return;
        calculateFakerRoundResult(state);
        break;

      case 'NEXT_FAKER_ROUND':
        if (state.phase !== 'RESULTS') return;
        if (state.gameData.round >= state.gameData.totalRounds) {
          endFakerGame(state);
        } else {
          state.gameData.round++;
          await startNewFakerRound(state);
        }
        break;

      case 'END_FAKER_GAME':
        endFakerGame(state);
        break;
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    if (!['TASK_DELIVERY', 'ACTION', 'DISCUSSION', 'VOTING'].includes(state.phase)) return;
    if (playerId === state.gameData.fakerId) {
      voidFakerRound(state);
      return;
    }
    delete state.gameData.votes?.[playerId];
    if (state.phase === 'VOTING' && everyoneVoted(state)) calculateFakerRoundResult(state);
  },
};

function everyoneVoted(state: GameState): boolean {
  return waitingFor(state, inRound(state)).every((pid) => state.gameData.votes[pid]);
}

async function startNewFakerRound(state: GameState) {
  const activePlayers = state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
  state.gameData.activePlayers = activePlayers;
  // Three players is the least this game works with; fewer left means the game is over.
  if (activePlayers.length < 3) {
    endFakerGame(state);
    return;
  }

  // Everyone fakes once before anyone fakes twice, and never twice in a row.
  const previousFaker = state.gameData.fakerId;
  const pastFakers = new Set<string>(((state.gameData.roundHistory as any[]) || []).map((r) => r.fakerId).filter(Boolean));
  const connected = waitingFor(state, activePlayers);
  const pool = connected.length > 0 ? connected : activePlayers;
  const freshPool = pool.filter((pid) => pid !== previousFaker && !pastFakers.has(pid));
  const nonRepeatPool = pool.filter((pid) => pid !== previousFaker);
  const candidates = freshPool.length > 0 ? freshPool : nonRepeatPool.length > 0 ? nonRepeatPool : pool;
  state.gameData.fakerId = candidates[Math.floor(Math.random() * candidates.length)];

  state.gameData.tasks = await getRandomPrompts('the-faker', TASKS_PER_ROUND, state.settings?.packs, state);
  state.gameData.taskIndex = 0;
  state.gameData.votes = {};
  startTask(state);
}

function startTask(state: GameState) {
  const fakerId = state.gameData.fakerId;
  const task = roundTasks(state)[state.gameData.taskIndex];
  state.phase = 'TASK_DELIVERY';
  // The TV shows the category only: the task itself is a secret until after the freeze.
  state.hostData = {
    ...common(state),
    message: 'Check your phones!',
    subMessage: 'Press and hold to see your task. One of you is faking it — don’t say it out loud!',
    timerStart: Date.now(),
    timerDuration: DELIVERY_TIME,
    autoAdvanceAt: Date.now() + DELIVERY_TIME * 1000,
    autoAdvanceAction: 'PROCEED_TO_ACTION',
  };
  for (const pid of inRound(state)) {
    const isFaker = pid === fakerId;
    state.playerData[pid] = {
      phase: 'TASK_DELIVERY',
      role: isFaker ? 'FAKER' : 'INNOCENT',
      ...common(state),
      // Same shape for everyone, so a glance at a phone can't tell who the Faker is.
      prompt: isFaker ? null : task.text,
    };
  }
}

function startAction(state: GameState) {
  state.phase = 'ACTION';
  const now = Date.now();
  const goAt = now + COUNTDOWN_MS;
  state.hostData = {
    ...common(state),
    message: '3… 2… 1… GO!',
    subMessage: 'Do your task and FREEZE! Look around — who is blending in?',
    goAt,
    freezeUntil: goAt + FREEZE_MS,
    timerStart: now,
    timerDuration: (COUNTDOWN_MS + FREEZE_MS) / 1000,
    autoAdvanceAt: goAt + FREEZE_MS,
    autoAdvanceAction: 'PROCEED_TO_DISCUSSION',
  };
  for (const pid of inRound(state)) {
    state.playerData[pid] = { ...state.playerData[pid], phase: 'ACTION' };
  }
}

function startDiscussion(state: GameState) {
  state.phase = 'DISCUSSION';
  const tasks = roundTasks(state);
  const task = tasks[state.gameData.taskIndex];
  const last = state.gameData.taskIndex + 1 >= tasks.length;
  state.hostData = {
    ...common(state),
    message: 'Who was faking it?',
    subMessage: last ? 'Talk it over. The vote is next!' : 'Talk it over. Another task is coming.',
    task: task.text,
    // Every task so far this round, now that they've all been done.
    tasksSoFar: tasks.slice(0, state.gameData.taskIndex + 1),
    lastTask: last,
    timerStart: Date.now(),
    timerDuration: DISCUSSION_TIME,
    autoAdvanceAt: Date.now() + DISCUSSION_TIME * 1000,
    autoAdvanceAction: 'NEXT_FAKER_TASK',
  };
  for (const pid of inRound(state)) {
    state.playerData[pid] = { ...state.playerData[pid], phase: 'DISCUSSION' };
  }
}

function startVoting(state: GameState) {
  state.phase = 'VOTING';
  state.gameData.votes = {};
  const players = inRound(state);
  const tasks = roundTasks(state);
  state.hostData = {
    ...common(state),
    message: 'Time to vote!',
    subMessage: 'Who is The Faker? Vote on your phones!',
    tasksSoFar: tasks.slice(0, state.gameData.taskIndex + 1),
    timerStart: Date.now(),
    timerDuration: VOTING_TIME,
    autoAdvanceAt: Date.now() + VOTING_TIME * 1000,
    autoAdvanceAction: 'FORCE_FAKER_RESULTS',
  };
  openAudienceVote(state, {
    key: `faker-${state.gameData.round}`,
    prompt: 'Who is The Faker?',
    choicesArePlayers: true,
    choices: players.map((pid: string) => ({ id: pid, label: state.players[pid]?.name || '?' })),
  });
  for (const pid of players) {
    state.playerData[pid] = {
      ...state.playerData[pid],
      phase: 'VOTING',
      showAction: false,
      activePlayers: players,
      hasVoted: false,
      votedFor: null,
    };
  }
}

/**
 * The detectives the vote is counted against: everyone in the round but the Faker who
 * voted or could have (a phone that dropped long ago doesn't count against the room).
 */
function eligibleDetectives(state: GameState, votes: Record<string, string>): string[] {
  const fakerId = state.gameData.fakerId;
  const detectives = inRound(state).filter((pid) => pid !== fakerId);
  const reachable = detectives.filter((pid) => votes[pid] || isPresent(state.players[pid]));
  return reachable.length ? reachable : detectives;
}

function calculateFakerRoundResult(state: GameState) {
  state.phase = 'RESULTS';
  const fakerId: string = state.gameData.fakerId;
  const votes: Record<string, string> = state.gameData.votes || {};
  const players = inRound(state);

  // Audience members who spotted the faker get a play-along point.
  const audience = closeAudienceVote(state, `faker-${state.gameData.round}`);
  for (const [audienceId, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[audienceId];
    if (member && choice === fakerId) member.score++;
  }

  const voteCounts: Record<string, number> = {};
  for (const pid of players) voteCounts[pid] = 0;
  for (const target of Object.values(votes)) if (target in voteCounts) voteCounts[target]++;

  // Caught means more than half of the detectives voted for the Faker. The base is
  // everyone who could vote, not the votes cast: one early vote out of eight isn't a majority.
  const eligible = eligibleDetectives(state, votes);
  const votesOnFaker = eligible.filter((pid) => votes[pid] === fakerId).length;
  const fakerCaught = votesOnFaker > eligible.length / 2;

  const points: Record<string, number> = {};
  for (const pid of eligible) if (votes[pid] === fakerId) points[pid] = DETECTIVE_POINTS;
  points[fakerId] = FAKER_POINTS_PER_MISS * (eligible.length - votesOnFaker) + (fakerCaught ? 0 : FAKER_ESCAPE_BONUS);
  for (const [pid, pts] of Object.entries(points)) if (state.players[pid] && pts) state.players[pid].score += pts;

  if (!fakerCaught) bumpStat(state, 'escapes', fakerId);
  for (const [voterId, target] of Object.entries(votes)) {
    if (voterId !== fakerId && target === fakerId) bumpStat(state, 'detective', voterId);
    if (target !== fakerId) bumpStat(state, 'suspected', target);
  }

  const tasks = roundTasks(state).slice(0, state.gameData.taskIndex + 1);
  state.gameData.roundHistory.push({
    round: state.gameData.round,
    fakerId,
    fakerCaught,
    votesOnFaker,
    eligible: eligible.length,
    tasks,
  });

  const isGameOver = state.gameData.round >= state.gameData.totalRounds;
  const voters = Object.fromEntries(players.map((pid) => [pid, Object.keys(votes).filter((v) => votes[v] === pid)]));
  // The TV reveals the votes one by one (lib/party/reveal-timelines.ts); the phase lasts that long plus time to read.
  const reveal = fakerReveal(Object.values(voters).reduce((n, ids) => n + ids.length, 0));
  const resultsTime = revealSeconds(reveal.timeline);
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    fakerId,
    tasks,
    task: tasks[tasks.length - 1]?.text,
    fakerCaught,
    votesOnFaker,
    eligibleCount: eligible.length,
    fakerPoints: points[fakerId],
    detectivePoints: DETECTIVE_POINTS,
    voteCounts,
    voters,
    revealMs: reveal.timeline[reveal.beats.verdict],
    isGameOver,
    timerStart: Date.now(),
    timerDuration: resultsTime,
    autoAdvanceAt: Date.now() + resultsTime * 1000,
    autoAdvanceAction: isGameOver ? 'END_FAKER_GAME' : 'NEXT_FAKER_ROUND',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'RESULTS',
      fakerCaught,
      wasFaker: pid === fakerId,
      fakerId,
      fakerName: state.players[fakerId]?.name,
      points: points[pid] || 0,
      message: buildPlayerResultMessage(pid, fakerId, fakerCaught, votes, points[pid] || 0),
    };
  }
}

function buildPlayerResultMessage(pid: string, fakerId: string, fakerCaught: boolean, votes: Record<string, string>, pts: number): string {
  const plus = pts ? ` +${pts.toLocaleString('en-US')} pts` : '';
  if (pid === fakerId) return fakerCaught ? `You were caught! 🚔${plus}` : `You got away with it! 🏃${plus}`;
  if (votes[pid] === fakerId) return fakerCaught ? `You caught the Faker! 🎯${plus}` : `You spotted the Faker, but the room didn’t 🎯${plus}`;
  if (votes[pid]) return fakerCaught ? 'Wrong pick — but the room caught the Faker.' : 'Wrong pick — the Faker got away!';
  return fakerCaught ? 'No vote from you — the room caught the Faker.' : 'No vote from you — the Faker got away!';
}

/** The Faker left mid-round: nobody scores, and the game goes on with a new Faker. */
function voidFakerRound(state: GameState) {
  state.phase = 'RESULTS';
  closeAudienceVote(state, `faker-${state.gameData.round}`);
  const fakerId = state.gameData.fakerId;
  const tasks = roundTasks(state).slice(0, state.gameData.taskIndex + 1);
  state.gameData.roundHistory.push({ round: state.gameData.round, fakerId, voided: true, tasks });
  const isGameOver = state.gameData.round >= state.gameData.totalRounds;
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    voided: true,
    fakerId,
    tasks,
    isGameOver,
    timerStart: Date.now(),
    timerDuration: 8,
    autoAdvanceAt: Date.now() + 8_000,
    autoAdvanceAction: isGameOver ? 'END_FAKER_GAME' : 'NEXT_FAKER_ROUND',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'RESULTS', voided: true, fakerId, message: 'The Faker fled! No points this round.' };
  }
}

function endFakerGame(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = {
    message: 'Game Over!',
    roundHistory: state.gameData.roundHistory,
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'FINAL_RESULTS' };
  }
}
