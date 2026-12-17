import { GameState } from '../types';
import { waitingFor } from '../presence';
import { getRandomPrompts, markSeen } from '../prompts';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';

/** Points for each vote an answer wins. */
export const POINTS_PER_VOTE = 500;
/**
 * A Quiplash is a clean sweep: every player who could vote did, all for the same answer, and the
 * audience (if it voted) didn't prefer the other one. It works at any size (with 3 players one voter
 * decides), so the bonus grows with the votes won instead of needing a minimum: +250 a vote.
 */
export const QUIPLASH_BONUS_PER_VOTE = 250;
/** A matchup whose other author didn't answer is won outright, with no vote. */
export const FORFEIT_POINTS = 500;
/** Bonus for the answer the audience liked best. */
const AUDIENCE_FAVORITE_BONUS = 250;
const MIN_PLAYERS = 3;

/** Phones and the audience vote for a slot, never a player id, so nobody learns who wrote what before the reveal. */
const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];

const pollKey = (state: GameState) => `quip-${state.gameData.currentRound}-${state.gameData.currentPromptIndex}`;
const seated = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
/** A real answer from an author who's still here; a missing or departed one forfeits the matchup. */
const hasAnswer = (state: GameState, idx: number, pid: string) =>
  Boolean(state.gameData.answers?.[idx]?.[pid]) && !!state.players[pid] && !state.players[pid].left;

export const quipClashLogic = {
  onStart: async (state: GameState, isNextRound = false) => {
    const activePlayers = seated(state);
    if (activePlayers.length < MIN_PLAYERS) {
      // Between rounds this used to return here and leave an expired timer that fired forever.
      if (isNextRound) endQuipGame(state, 'Not enough players left — game over!');
      return;
    }

    const configuredRounds = state.settings?.rounds ?? state.gameData?.targetRounds;
    const parsedRounds = typeof configuredRounds === 'number' ? Math.round(configuredRounds) : NaN;
    const targetRounds = Number.isFinite(parsedRounds) && parsedRounds >= 1 && parsedRounds <= 5 ? parsedRounds : 3;
    const currentRound = isNextRound && state.gameData ? state.gameData.currentRound + 1 : 0;
    const usedPrompts: string[] = isNextRound ? state.gameData?.usedPrompts ?? [] : [];

    // Every prompt has exactly two authors, so a round needs one prompt per player.
    const prompts = await drawRoundPrompts(state, activePlayers.length, usedPrompts);

    // Circular assignment: player i answers prompts i and i+1, so every prompt
    // has exactly two authors. Everything is keyed by prompt index (not text)
    // so a small prompt pool that repeats a prompt can't merge two matchups.
    const n = activePlayers.length;
    const playerPromptIdx: Record<string, number[]> = {};
    const promptOwners: string[][] = prompts.map(() => []);
    for (let i = 0; i < n; i++) {
      const pid = activePlayers[i];
      const idx = [i, (i + 1) % n];
      playerPromptIdx[pid] = idx;
      for (const k of idx) promptOwners[k].push(pid);
    }

    state.phase = 'PROMPTING';
    state.hostData = {
      message: 'Check your devices and answer your prompts!',
      round: currentRound + 1,
      totalRounds: targetRounds,
      timerStart: Date.now(),
      timerDuration: 60,
      autoAdvanceAt: Date.now() + 60_000,
      autoAdvanceAction: 'FORCE_VOTING',
    };

    state.gameData = {
      ...state.gameData,
      prompts,
      promptOwners,
      answers: {}, // promptIndex -> { playerId: answer } (only real answers)
      currentPromptIndex: 0,
      totalPrompts: prompts.length,
      votes: {}, // promptIndex -> { voterId: votedForPlayerId }
      slots: {}, // promptIndex -> [author in slot a, author in slot b]
      currentRound,
      targetRounds,
      usedPrompts: [...usedPrompts, ...prompts],
    };

    for (const pid of activePlayers) {
      state.playerData[pid] = {
        phase: 'PROMPTING',
        prompts: playerPromptIdx[pid].map((k) => prompts[k]),
        promptIdx: playerPromptIdx[pid],
        answers: ['', ''],
      };
    }
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    await handleAction(state, playerId, action);
    // A timer that fired and changed nothing would fire again every 250 ms, writing the room each
    // time, with the game stuck. Never leave an expired timer behind: end the game instead.
    const hd = state.hostData;
    if (
      typeof action?.deadline === 'number' &&
      action.type === hd?.autoAdvanceAction &&
      hd?.autoAdvanceAt === action.deadline &&
      state.phase !== 'FINAL_RESULTS'
    ) {
      endQuipGame(state);
    }
  },

  onPlayerLeft: async (state: GameState, playerId: string) => {
    if (state.phase === 'PROMPTING') {
      if (seated(state).length < MIN_PLAYERS) return endQuipGame(state, 'Not enough players left — game over!');
      if (allAnswered(state)) await startVotingPhase(state);
      return;
    }
    if (state.phase === 'VOTING') {
      const idx = state.gameData.currentPromptIndex;
      const order: string[] = state.gameData.slots?.[idx] || state.gameData.promptOwners[idx];
      if (order.includes(playerId)) {
        // An author walked out mid-vote: the other answer wins by forfeit.
        closeAudienceVote(state, pollKey(state));
        showForfeit(state, order.find((pid) => pid !== playerId)!, playerId);
        return;
      }
      checkVotingDone(state);
    }
  },
};

async function handleAction(state: GameState, playerId: string, action: any) {
  switch (action.type) {
    case 'SUBMIT_ANSWER': {
      if (state.phase !== 'PROMPTING') return;
      const { promptIndex } = action; // 0 or 1
      const answer = typeof action.answer === 'string' ? action.answer.trim() : '';
      const pd = state.playerData[playerId];
      if (!pd?.promptIdx || (promptIndex !== 0 && promptIndex !== 1) || !answer) return;
      const k = pd.promptIdx[promptIndex];
      if (!state.gameData.answers[k]) state.gameData.answers[k] = {};
      state.gameData.answers[k][playerId] = answer;
      pd.answers[promptIndex] = answer;
      if (allAnswered(state)) await startVotingPhase(state);
      return;
    }

    case 'FORCE_VOTING': // Host (or the prompt timer) ends the writing phase
      if (playerId !== state.hostId || state.phase !== 'PROMPTING') return;
      await startVotingPhase(state);
      return;

    case 'SUBMIT_VOTE': {
      if (state.phase !== 'VOTING' || !state.players[playerId]) return;
      const idx = state.gameData.currentPromptIndex;
      const order: string[] | undefined = state.gameData.slots?.[idx];
      const slot = SLOTS.indexOf(action.slot as Slot);
      // Authors can't vote on their own matchup, and a vote must name one of the two slots.
      if (!order || slot < 0 || order.includes(playerId)) return;
      if (!state.gameData.votes[idx]) state.gameData.votes[idx] = {};
      state.gameData.votes[idx][playerId] = order[slot];
      if (state.playerData[playerId]) state.playerData[playerId].voted = SLOTS[slot];
      checkVotingDone(state);
      return;
    }

    case 'NEXT_PROMPT':
      if (state.phase !== 'ROUND_RESULTS') return;
      state.gameData.currentPromptIndex++;
      await goToMatchup(state);
      return;

    case 'FORCE_NEXT_VOTE':
      // Auto-advance voting when timer runs out
      if (state.phase !== 'VOTING') return;
      calculateRoundVotes(state);
      return;
  }
}

/**
 * This round's prompts, none of them used earlier in this game while unused ones remain (the
 * room's memory alone can't promise that once its order is reshuffled or trimmed). Only the
 * prompts actually shown are marked seen. A pool smaller than the round repeats in turn.
 */
async function drawRoundPrompts(state: GameState, count: number, usedThisGame: string[]): Promise<string[]> {
  const used = new Set(usedThisGame);
  // Draw against a copy of the room's memory, then record only what's picked.
  const scratch = { seen: state.seen };
  const drawn = await getRandomPrompts('quip-clash', count + used.size, state.settings?.packs, scratch);
  const distinct = [...new Set(drawn)];
  const fresh = distinct.filter((p) => !used.has(p));
  const reused = usedThisGame.filter((p, i) => distinct.includes(p) && usedThisGame.indexOf(p) === i);
  const picked = [...fresh, ...reused].slice(0, count);
  const base = picked.length ? [...picked] : drawn;
  for (let i = 0; picked.length < count && base.length > 0; i++) picked.push(base[i % base.length]);
  markSeen(state, 'quipClash', [...new Set(picked)]);
  return picked;
}

function allAnswered(state: GameState) {
  return waitingFor(state, seated(state)).every(
    (pid) => state.playerData[pid]?.answers?.[0] && state.playerData[pid]?.answers?.[1],
  );
}

async function startVotingPhase(state: GameState) {
  state.gameData.currentPromptIndex = 0;
  await goToMatchup(state);
}

/**
 * Show the matchup at currentPromptIndex, or the first one after it that has an answer. A matchup
 * with one answer is won by forfeit (no vote: a "Too slow!" filler used to win votes); one with no
 * answers is skipped. Past the last matchup the next round starts, or the game ends.
 */
async function goToMatchup(state: GameState) {
  const gd = state.gameData;
  if (seated(state).length < MIN_PLAYERS) return endQuipGame(state, 'Not enough players left — game over!');
  while (gd.currentPromptIndex < gd.prompts.length) {
    const idx = gd.currentPromptIndex;
    const owners: string[] = gd.promptOwners[idx];
    const answered = owners.filter((pid) => hasAnswer(state, idx, pid));
    if (answered.length === 2) return startVotingRound(state);
    if (answered.length === 1) return showForfeit(state, answered[0], owners.find((pid) => pid !== answered[0])!);
    gd.currentPromptIndex++;
  }
  if (gd.currentRound < gd.targetRounds - 1) {
    await quipClashLogic.onStart(state, true);
  } else {
    endQuipGame(state);
  }
}

function endQuipGame(state: GameState, message = 'Game Over! Look at the winners.') {
  state.phase = 'FINAL_RESULTS';
  state.audienceVote = null;
  state.hostData = { message };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}

function roundInfo(state: GameState) {
  return {
    round: (state.gameData.currentRound ?? 0) + 1,
    totalRounds: state.gameData.targetRounds ?? 3,
    promptNumber: state.gameData.currentPromptIndex + 1,
    totalPrompts: state.gameData.totalPrompts,
  };
}

function startVotingRound(state: GameState) {
  state.phase = 'VOTING';
  const gd = state.gameData;
  const idx = gd.currentPromptIndex;
  const currentPrompt = gd.prompts[idx];
  const owners: string[] = gd.promptOwners[idx];
  const order = Math.random() < 0.5 ? [owners[0], owners[1]] : [owners[1], owners[0]];
  gd.slots = { ...(gd.slots || {}), [idx]: order };
  const displayAnswers = order.map((pid, i) => ({ slot: SLOTS[i], answer: gd.answers[idx][pid] as string }));

  // 30s voting timer per prompt (keep hostData.round/totalRounds as actual game rounds, not prompt index)
  state.hostData = {
    prompt: currentPrompt,
    answers: displayAnswers,
    ...roundInfo(state),
    timerStart: Date.now(),
    timerDuration: 30,
    autoAdvanceAt: Date.now() + 30_000,
    autoAdvanceAction: 'FORCE_NEXT_VOTE',
  };

  openAudienceVote(state, {
    key: pollKey(state),
    prompt: currentPrompt,
    choices: displayAnswers.map((a) => ({ id: a.slot, label: a.answer })),
  });

  for (const pid of state.playerOrder) {
    state.playerData[pid] = owners.includes(pid)
      ? {
          phase: 'WAITING',
          message: 'Your prompt is on screen! Shhh!',
          prompt: currentPrompt,
          answers: displayAnswers.map((a) => ({ answer: a.answer })),
        }
      : { phase: 'VOTING', prompt: currentPrompt, answers: displayAnswers, voted: null };
  }
}

function checkVotingDone(state: GameState) {
  if (state.phase !== 'VOTING') return;
  const idx = state.gameData.currentPromptIndex;
  const owners: string[] = state.gameData.promptOwners[idx];
  const voters = waitingFor(state, seated(state).filter((pid) => !owners.includes(pid)));
  if (voters.every((pid) => state.gameData.votes[idx]?.[pid])) calculateRoundVotes(state);
}

function showForfeit(state: GameState, winner: string, loser: string) {
  state.phase = 'ROUND_RESULTS';
  const idx = state.gameData.currentPromptIndex;
  if (state.players[winner]) state.players[winner].score += FORFEIT_POINTS;
  const answers = { [winner]: state.gameData.answers[idx]?.[winner] || '', [loser]: '' };
  const tally = { [winner]: 0, [loser]: 0 };
  state.hostData = {
    prompt: state.gameData.prompts[idx],
    tally,
    ...roundInfo(state),
    audienceTally: null,
    voters: {},
    audienceFavorite: null,
    answers,
    quipLash: null,
    forfeit: winner,
    timerStart: Date.now(),
    timerDuration: 5,
    autoAdvanceAt: Date.now() + 5_000,
    autoAdvanceAction: 'NEXT_PROMPT',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'ROUND_RESULTS', prompt: state.gameData.prompts[idx], tally, answers, quipLash: null, forfeit: winner };
  }
}

function calculateRoundVotes(state: GameState) {
  state.phase = 'ROUND_RESULTS';
  const gd = state.gameData;
  const currentIdx = gd.currentPromptIndex;
  const currentPrompt = gd.prompts[currentIdx];
  const order: string[] = gd.slots?.[currentIdx] || gd.promptOwners[currentIdx];
  const votes: Record<string, string> = gd.votes[currentIdx] || {};

  const tally: Record<string, number> = {};
  for (const pid of order) tally[pid] = 0;
  for (const voterId in votes) if (votes[voterId] in tally) tally[votes[voterId]]++;

  for (const pid of order) {
    if (state.players[pid]) state.players[pid].score += tally[pid] * POINTS_PER_VOTE;
    bumpStat(state, 'votes', pid, tally[pid]);
  }

  // The audience voted for a slot; map it back to the author.
  const audience = closeAudienceVote(state, pollKey(state));
  const authorOf = (slot: string | null) => (slot ? order[SLOTS.indexOf(slot as Slot)] ?? null : null);
  const favorite = authorOf(audience.winner);
  const audienceTally = Object.fromEntries(order.map((pid, i) => [pid, audience.tally[SLOTS[i]] || 0]));

  // Quiplash: every player who could vote did, all for one answer, and the audience didn't prefer the other.
  const totalVotes = Object.keys(votes).length;
  const eligible = waitingFor(state, seated(state).filter((pid) => !order.includes(pid)));
  let quipLash: string | null = null;
  for (const pid of order) {
    if (totalVotes > 0 && tally[pid] === totalVotes && eligible.every((v) => votes[v]) && (!favorite || favorite === pid)) {
      quipLash = pid;
      if (state.players[pid]) state.players[pid].score += QUIPLASH_BONUS_PER_VOTE * totalVotes;
      bumpStat(state, 'quiplash', pid);
    }
  }

  if (favorite && state.players[favorite]) {
    state.players[favorite].score += AUDIENCE_FAVORITE_BONUS;
    bumpStat(state, 'audienceFavorite', favorite);
  }

  const answers = Object.fromEntries(order.map((pid) => [pid, gd.answers[currentIdx]?.[pid] || '']));
  state.hostData = {
    prompt: currentPrompt,
    tally,
    ...roundInfo(state),
    audienceTally: audience.total > 0 ? audienceTally : null,
    // Who voted for which answer, so the TV can show their faces on it.
    voters: Object.fromEntries(order.map((pid) => [pid, Object.keys(votes).filter((v) => votes[v] === pid)])),
    audienceFavorite: favorite,
    answers,
    quipLash,
    forfeit: null,
    timerStart: Date.now(),
    timerDuration: 7,
    autoAdvanceAt: Date.now() + 7_000,
    autoAdvanceAction: 'NEXT_PROMPT',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'ROUND_RESULTS', prompt: currentPrompt, tally, answers, quipLash, forfeit: null };
  }
}
