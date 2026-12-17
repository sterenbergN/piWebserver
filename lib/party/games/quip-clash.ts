import { GameState } from '../types';
import { waitingFor } from '../presence';
import { getRandomPrompts, markSeen } from '../prompts';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { finalRoundTimeline, forfeitTimeline, headToHeadTimeline, revealSeconds } from './reveal-timing';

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
/** Final Round: each voter spreads this many votes over the other answers (stacking allowed). */
export const FINAL_VOTES_EACH = 3;
const PROMPT_TIME = 60;
const FINAL_PROMPT_TIME = 45;
const VOTE_TIME = 30;
const FINAL_VOTE_TIME = 40;

/**
 * What one Final Round vote is worth. Everyone spreads FINAL_VOTES_EACH votes, so the final hands out
 * players x 3 votes, while round 1 hands out players x (players - 2) votes at 500. At 500 x 3 a vote the
 * final paid 4.5x a whole first round with 4 players (9x with 3) and decided the game by itself. A vote
 * is worth 500 x (players - 2), at most x3, so the final pays at most three first rounds: 500 a vote
 * with 3 players, 1,000 with 4, 1,500 from 5 up (where it was already under the cap).
 */
export function finalVoteValue(players: number, multiplier = 3): number {
  return POINTS_PER_VOTE * Math.max(1, Math.min(multiplier, players - 2));
}

/** The last round of a game of 2+ rounds is the Final Round: one prompt for everyone. */
export function isFinalRound(roundIndex: number, targetRounds: number): boolean {
  return targetRounds >= 2 && roundIndex === targetRounds - 1;
}

/** Points multiplier: ×1 in round 1, ×2 in the rounds after it, ×3 in the Final Round. */
export function roundMultiplier(roundIndex: number, targetRounds: number): number {
  if (isFinalRound(roundIndex, targetRounds)) return 3;
  return roundIndex >= 1 ? 2 : 1;
}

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

    const finalRound = isFinalRound(currentRound, targetRounds);
    const multiplier = roundMultiplier(currentRound, targetRounds);
    const n = activePlayers.length;
    const playerPromptIdx: Record<string, number[]> = {};
    let prompts: string[];
    let promptOwners: string[][];
    if (finalRound) {
      // The Final Round: one prompt, and everyone answers it.
      prompts = await drawRoundPrompts(state, 1, usedPrompts);
      promptOwners = [[...activePlayers]];
      for (const pid of activePlayers) playerPromptIdx[pid] = [0];
    } else {
      // Every prompt has exactly two authors, so a round needs one prompt per player.
      prompts = await drawRoundPrompts(state, n, usedPrompts);
      // Circular assignment: player i answers prompts i and i+1, so every prompt
      // has exactly two authors. Everything is keyed by prompt index (not text)
      // so a small prompt pool that repeats a prompt can't merge two matchups.
      promptOwners = prompts.map(() => []);
      for (let i = 0; i < n; i++) {
        const pid = activePlayers[i];
        const idx = [i, (i + 1) % n];
        playerPromptIdx[pid] = idx;
        for (const k of idx) promptOwners[k].push(pid);
      }
    }

    const timerDuration = finalRound ? FINAL_PROMPT_TIME : PROMPT_TIME;
    state.phase = 'PROMPTING';
    state.hostData = {
      message: finalRound ? 'Final Round! One prompt for everyone.' : 'Check your devices and answer your prompts!',
      round: currentRound + 1,
      totalRounds: targetRounds,
      finalRound,
      multiplier,
      timerStart: Date.now(),
      timerDuration,
      autoAdvanceAt: Date.now() + timerDuration * 1000,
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
      finalRound,
      multiplier,
      finalEntries: [], // Final Round: [{ id, pid, answer }], ids say nothing about authors
      finalVotes: {}, // Final Round: voterId -> { entryId: votes }
      usedPrompts: [...usedPrompts, ...prompts],
    };

    for (const pid of activePlayers) {
      state.playerData[pid] = {
        phase: 'PROMPTING',
        finalRound,
        multiplier,
        prompts: playerPromptIdx[pid].map((k) => prompts[k]),
        promptIdx: playerPromptIdx[pid],
        answers: playerPromptIdx[pid].map(() => ''),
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
      return;
    }
    if (state.phase === 'FINAL_VOTING') checkFinalVotingDone(state);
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
      if (k === undefined) return; // the Final Round has one prompt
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

    case 'SUBMIT_FINAL_VOTES': {
      if (state.phase !== 'FINAL_VOTING' || !state.players[playerId] || state.gameData.finalVotes?.[playerId]) return;
      const votes = cleanFinalVotes(state, playerId, action.votes);
      if (!votes) return;
      state.gameData.finalVotes[playerId] = votes;
      if (state.playerData[playerId]) state.playerData[playerId].voted = votes;
      checkFinalVotingDone(state);
      return;
    }

    case 'FORCE_FINAL_RESULTS':
      if (state.phase !== 'FINAL_VOTING') return;
      resolveFinalRound(state);
      return;

    case 'NEXT_PROMPT':
      if (state.phase === 'FINAL_ROUND_RESULTS') return endQuipGame(state);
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

/** Whether a player has answered every prompt they were given (two, or one in the Final Round). */
export function answeredAll(pd: any): boolean {
  const answers = pd?.answers;
  return Array.isArray(answers) && answers.length > 0 && answers.every(Boolean);
}

function allAnswered(state: GameState) {
  return waitingFor(state, seated(state)).every((pid) => answeredAll(state.playerData[pid]));
}

async function startVotingPhase(state: GameState) {
  state.gameData.currentPromptIndex = 0;
  if (state.gameData.finalRound) return startFinalVoting(state);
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
    finalRound: Boolean(state.gameData.finalRound),
    multiplier: state.gameData.multiplier ?? 1,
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
    timerDuration: VOTE_TIME,
    autoAdvanceAt: Date.now() + VOTE_TIME * 1000,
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
          myAnswer: gd.answers[idx][pid],
        }
      : { phase: 'VOTING', prompt: currentPrompt, answers: displayAnswers, voted: null, multiplier: gd.multiplier ?? 1 };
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
  const multiplier = state.gameData.multiplier ?? 1;
  const earned = FORFEIT_POINTS * multiplier;
  if (state.players[winner]) state.players[winner].score += earned;
  const answers = { [winner]: state.gameData.answers[idx]?.[winner] || '', [loser]: '' };
  const tally = { [winner]: 0, [loser]: 0 };
  const points = { [winner]: earned, [loser]: 0 };
  const revealTimeline = forfeitTimeline();
  const seconds = revealSeconds(revealTimeline);
  state.hostData = {
    prompt: state.gameData.prompts[idx],
    tally,
    ...roundInfo(state),
    audienceTally: null,
    voters: {},
    audienceFavorite: null,
    answers,
    points,
    quipLash: null,
    forfeit: winner,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_PROMPT',
  };
  for (const pid of state.playerOrder) {
    const mine = pid === winner
      ? { role: 'author', points: earned, won: true, votes: 0 }
      : pid === loser ? { role: 'author', points: 0, won: false, votes: 0 } : null;
    state.playerData[pid] = { phase: 'ROUND_RESULTS', prompt: state.gameData.prompts[idx], tally, answers, quipLash: null, forfeit: winner, mine };
  }
}

function calculateRoundVotes(state: GameState) {
  state.phase = 'ROUND_RESULTS';
  const gd = state.gameData;
  const currentIdx = gd.currentPromptIndex;
  const currentPrompt = gd.prompts[currentIdx];
  const order: string[] = gd.slots?.[currentIdx] || gd.promptOwners[currentIdx];
  const votes: Record<string, string> = gd.votes[currentIdx] || {};
  const multiplier: number = gd.multiplier ?? 1;

  const tally: Record<string, number> = {};
  const points: Record<string, number> = {};
  for (const pid of order) { tally[pid] = 0; points[pid] = 0; }
  for (const voterId in votes) if (votes[voterId] in tally) tally[votes[voterId]]++;

  for (const pid of order) points[pid] += tally[pid] * POINTS_PER_VOTE * multiplier;
  for (const pid of order) bumpStat(state, 'votes', pid, tally[pid]);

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
      points[pid] += QUIPLASH_BONUS_PER_VOTE * totalVotes * multiplier;
      bumpStat(state, 'quiplash', pid);
    }
  }

  if (favorite) {
    points[favorite] = (points[favorite] ?? 0) + AUDIENCE_FAVORITE_BONUS;
    bumpStat(state, 'audienceFavorite', favorite);
  }
  for (const pid of order) if (state.players[pid]) state.players[pid].score += points[pid];

  const answers = Object.fromEntries(order.map((pid) => [pid, gd.answers[currentIdx]?.[pid] || '']));
  const revealTimeline = headToHeadTimeline(totalVotes, Boolean(quipLash));
  const seconds = revealSeconds(revealTimeline);
  state.hostData = {
    prompt: currentPrompt,
    tally,
    ...roundInfo(state),
    audienceTally: audience.total > 0 ? audienceTally : null,
    // Who voted for which answer, so the TV can show their faces on it.
    voters: Object.fromEntries(order.map((pid) => [pid, Object.keys(votes).filter((v) => votes[v] === pid)])),
    audienceFavorite: favorite,
    answers,
    points,
    quipLash,
    forfeit: null,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_PROMPT',
  };

  const best = Math.max(...order.map((pid) => tally[pid]));
  for (const pid of state.playerOrder) {
    let mine: Record<string, unknown> | null = null;
    if (order.includes(pid)) {
      mine = { role: 'author', points: points[pid], votes: tally[pid], won: tally[pid] === best && best > 0, sweep: quipLash === pid };
    } else if (votes[pid]) {
      mine = { role: 'voter', votedFor: votes[pid], won: tally[votes[pid]] === best };
    }
    state.playerData[pid] = { phase: 'ROUND_RESULTS', prompt: currentPrompt, tally, answers, quipLash, forfeit: null, mine };
  }
}

// ─── The Final Round ─────────────────────────────────────────────────────────
// One prompt, everyone answers. Each voter then spreads FINAL_VOTES_EACH votes over the other
// answers (several on one is fine), and each vote is worth finalVoteValue (at most ×3).

type FinalEntry = { id: string; pid: string; answer: string };

function startFinalVoting(state: GameState) {
  const gd = state.gameData;
  const owners: string[] = gd.promptOwners[0] || [];
  const answered = owners.filter((pid) => hasAnswer(state, 0, pid));
  if (answered.length === 0) return endQuipGame(state);
  // Shuffled, with ids that say nothing about who wrote what.
  const shuffled = [...answered];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const entries: FinalEntry[] = shuffled.map((pid, i) => ({ id: `F${i}`, pid, answer: gd.answers[0][pid] as string }));
  gd.finalEntries = entries;
  gd.finalVotes = {};
  gd.finalVoteValue = finalVoteValue(seated(state).length, gd.multiplier ?? 3);
  // One answer has nothing to vote against: it wins outright.
  if (entries.length === 1) return resolveFinalRound(state);

  const prompt = gd.prompts[0];
  const shown = entries.map((e) => ({ id: e.id, answer: e.answer }));
  state.phase = 'FINAL_VOTING';
  state.hostData = {
    prompt,
    answers: shown,
    votesEach: FINAL_VOTES_EACH,
    voteValue: gd.finalVoteValue,
    ...roundInfo(state),
    timerStart: Date.now(),
    timerDuration: FINAL_VOTE_TIME,
    autoAdvanceAt: Date.now() + FINAL_VOTE_TIME * 1000,
    autoAdvanceAction: 'FORCE_FINAL_RESULTS',
  };
  openAudienceVote(state, { key: pollKey(state), prompt, choices: shown.map((a) => ({ id: a.id, label: a.answer })) });

  for (const pid of state.playerOrder) {
    const own = entries.find((e) => e.pid === pid);
    state.playerData[pid] = {
      phase: 'VOTING',
      finalRound: true,
      multiplier: gd.multiplier ?? 3,
      votesEach: FINAL_VOTES_EACH,
      voteValue: gd.finalVoteValue,
      prompt,
      answers: shown.filter((a) => a.id !== own?.id),
      myAnswer: own?.answer ?? null,
      voted: null,
    };
  }
}

/** A valid spread of exactly FINAL_VOTES_EACH votes over other players' answers, or null. */
function cleanFinalVotes(state: GameState, voterId: string, raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entries: FinalEntry[] = state.gameData.finalEntries || [];
  const out: Record<string, number> = {};
  let total = 0;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const entry = entries.find((e) => e.id === id);
    const n = typeof value === 'number' ? value : NaN;
    if (!entry || entry.pid === voterId || !Number.isInteger(n) || n < 0) return null;
    if (n === 0) continue;
    out[id] = n;
    total += n;
  }
  return total === FINAL_VOTES_EACH ? out : null;
}

function checkFinalVotingDone(state: GameState) {
  if (state.phase !== 'FINAL_VOTING') return;
  if (waitingFor(state, seated(state)).every((pid) => state.gameData.finalVotes?.[pid])) resolveFinalRound(state);
}

function resolveFinalRound(state: GameState) {
  const gd = state.gameData;
  const entries: FinalEntry[] = gd.finalEntries || [];
  const allVotes: Record<string, Record<string, number>> = gd.finalVotes || {};
  const multiplier: number = gd.multiplier ?? 3;
  const voteValue: number = gd.finalVoteValue ?? finalVoteValue(seated(state).length, multiplier);
  const forfeit = entries.length === 1;
  const audience = closeAudienceVote(state, pollKey(state));
  const favoriteId = audience.winner;

  const results = entries.map((e) => {
    const voters = Object.keys(allVotes)
      .filter((v) => allVotes[v][e.id])
      .map((v) => ({ pid: v, count: allVotes[v][e.id] }));
    const votes = voters.reduce((sum, v) => sum + v.count, 0);
    let points = forfeit ? FORFEIT_POINTS * multiplier : votes * voteValue;
    const audienceFavorite = favoriteId === e.id;
    if (audienceFavorite) points += AUDIENCE_FAVORITE_BONUS;
    if (state.players[e.pid]) state.players[e.pid].score += points;
    bumpStat(state, 'votes', e.pid, votes);
    if (audienceFavorite) bumpStat(state, 'audienceFavorite', e.pid);
    return { ...e, votes, voters, points, audience: audience.tally[e.id] || 0, audienceFavorite };
  });
  // Revealed fewest votes first, so the room builds to the winner. Ties go in a random order.
  results.sort((a, b) => a.votes - b.votes || Math.random() - 0.5);
  const top = Math.max(0, ...results.map((r) => r.votes));
  const winners = forfeit ? results.map((r) => r.pid) : top > 0 ? results.filter((r) => r.votes === top).map((r) => r.pid) : [];

  const revealTimeline = finalRoundTimeline(results.map((r) => r.voters.length));
  const seconds = revealSeconds(revealTimeline);
  state.phase = 'FINAL_ROUND_RESULTS';
  state.hostData = {
    prompt: gd.prompts[0],
    ...roundInfo(state),
    results,
    winners,
    forfeit,
    audienceShown: audience.total > 0,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_PROMPT',
  };
  for (const pid of state.playerOrder) {
    const own = results.find((r) => r.pid === pid);
    const gave = allVotes[pid] || null;
    state.playerData[pid] = {
      phase: 'FINAL_ROUND_RESULTS',
      prompt: gd.prompts[0],
      mine: own ? { role: 'author', points: own.points, votes: own.votes, won: winners.includes(pid) } : null,
      gave,
    };
  }
}
