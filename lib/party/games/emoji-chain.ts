import { GameState } from '../types';
import { waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { drawPhrase } from '../emoji-words';
import { guessCloseness, sanitizeEmojiClue } from './emoji-text';
import {
  SURVIVED_AT, type ChainStep, chainPlaySeconds, chainPlayTimeline, chainResultSeconds, chainResultTimeline, quickOnesSeconds, quickOnesTimeline,
} from './emoji-chain-timing';

// Emoji Telephone's Chain mode. Everyone starts with a secret phrase and every chain moves at once:
// phrase → emojis → a phrase guessed from only those emojis → emojis → … Nobody touches a chain
// twice, so there are never more steps than players. Then the TV plays the chains back like
// stories, and after each one the room votes for its funniest step.

/** The first drawing also takes reading your phrase in. */
const FIRST_DRAW_TIME = 60;
const DRAW_TIME = 50;
const READ_TIME = 35;
export const FUNNY_VOTE_TIME = 15;

/** To everyone who wrote a step in a chain whose last phrase matches its first (part of it: part of this). */
export const SURVIVE_POINTS = 500;
/** To a step's author for each vote. */
export const FUNNY_POINTS = 250;
/**
 * Chains played back in full in one go. A chain takes about 35 seconds (19 to play, up to 15 to
 * vote, 8 for the result), so six are about 3½ minutes; the others show as "the quick ones",
 * start against end on one screen, and still pay for surviving.
 */
export const CHAINS_SHOWN = 6;

/** Steps in a chain: even, so it ends on a phrase to hold against the first, and never more than players. */
export const chainSteps = (players: number) => (players >= 6 ? 6 : 4);
/** A small room's chains are over in five minutes, so it plays two sets. */
export const chainSets = (players: number) => (players <= 5 ? 2 : 1);

export type Chain = { id: number; ownerId: string; phrase: string; writers: string[]; steps: ChainStep[] };

const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const chainsOf = (state: GameState) => state.gameData.chains as Chain[];

/** The phrase the chain has reached: the last one written (or passed on), or the one it started with. */
const phraseNow = (c: Chain) => [...c.steps].reverse().find((s) => s.kind === 'phrase')?.text ?? c.phrase;
const written = (c: Chain) => c.steps.filter((s) => !s.standIn);
/** Where the chain ended up: the last phrase a player wrote. Null when nobody wrote one. */
export const chainEnd = (c: Chain) => [...c.steps].reverse().find((s) => s.kind === 'phrase' && !s.standIn)?.text ?? null;
export const chainCloseness = (c: Chain) => { const end = chainEnd(c); return end === null ? 0 : guessCloseness(end, c.phrase); };
const survivalPoints = (closeness: number) => Math.round((closeness * SURVIVE_POINTS) / 50) * 50;

/**
 * Who writes each step of each chain. Chain c's step k goes to seat c + offset k; the offsets go
 * 0, +1, −1, +2, −2… so nobody has a chain twice, everyone has one step in every round of
 * writing, and you hardly ever follow the same person twice.
 */
export function chainWriters(seats: string[], steps: number): string[][] {
  const n = seats.length;
  const offset = (k: number) => (k % 2 ? (k + 1) / 2 : n - k / 2) % n;
  return seats.map((_, c) => Array.from({ length: steps }, (_, k) => seats[(c + offset(k)) % n]));
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const timed = (seconds: number, action: string) => ({
  timerStart: Date.now(),
  timerDuration: seconds,
  autoAdvanceAt: Date.now() + seconds * 1000,
  autoAdvanceAction: action,
});

/** For the show's screens: they move on by themselves, without a clock on the TV (its last seconds tick and buzz). */
const lasts = (seconds: number, action: string) => ({ autoAdvanceAt: Date.now() + seconds * 1000, autoAdvanceAction: action });

/** "Round 1 of 2" for the top bar, only when there's more than one set. */
const setLabel = (state: GameState) => (state.gameData.sets > 1 ? { round: state.gameData.set, totalRounds: state.gameData.sets } : {});

export async function startChains(state: GameState) {
  const seats = shuffled(seatedIds(state));
  state.gameData = { ...state.gameData, mode: 'chain', set: 0, sets: chainSets(seats.length) };
  await startSet(state);
}

async function startSet(state: GameState) {
  const g = state.gameData;
  const seats = shuffled(seatedIds(state));
  // Too few left for a chain of different people: call it there.
  if (seats.length < 3) { finishChains(state); return; }
  g.set++;
  // Three players (someone left between sets) still get a chain that ends on a phrase.
  g.steps = Math.min(chainSteps(seats.length), seats.length - (seats.length % 2));
  const phrases = await drawGameContent('emojiTelephone', seats.length, state.settings?.packs, state);
  const writers = chainWriters(seats, g.steps);
  g.chains = seats.map((pid, i): Chain => ({ id: i, ownerId: pid, phrase: phrases[i % phrases.length], writers: writers[i], steps: [] }));
  g.step = 0;
  g.show = [];
  g.at = -1;
  await nextStep(state);
}

/** Open the next step of every chain at once, or start the show after the last one. */
async function nextStep(state: GameState) {
  const g = state.gameData;
  g.step++;
  if (g.step > g.steps) { await startShow(state); return; }
  const drawing = g.step % 2 === 1;
  state.phase = drawing ? 'CHAIN_DRAW' : 'CHAIN_READ';
  state.hostData = {
    ...setLabel(state),
    message: drawing ? 'Say it in emojis!' : 'What does it say?',
    subMessage: drawing
      ? (g.step === 1 ? 'Everyone has a secret phrase. Turn it into emojis: no letters, no numbers.' : 'Someone’s guess just landed on your phone. Turn it back into emojis.')
      : 'Someone’s emojis just landed on your phone. Write the phrase you think they mean.',
    step: g.step,
    steps: g.steps,
    ...timed(drawing ? (g.step === 1 ? FIRST_DRAW_TIME : DRAW_TIME) : READ_TIME, 'FORCE_CHAIN_STEP'),
  };
  for (const pid of state.playerOrder) {
    const chain = chainsOf(state).find((c) => c.writers[g.step - 1] === pid);
    state.playerData[pid] = {
      phase: state.phase,
      step: g.step,
      steps: g.steps,
      ...(chain
        ? { ...(drawing ? { prompt: phraseNow(chain) } : { emojis: chain.steps[chain.steps.length - 1].text }), submitted: null }
        : { watching: true, submitted: true }),
    };
  }
}

const stepDone = (state: GameState) => {
  const g = state.gameData;
  const writers = chainsOf(state).map((c) => c.writers[g.step - 1]);
  return waitingFor(state, writers).every((pid) => chainsOf(state).some((c) => c.writers[g.step - 1] === pid && c.steps.length >= g.step));
};

/**
 * Close the step. A chain nobody wrote on goes on anyway: the house draws a phrase that wasn't
 * drawn, and a phrase that wasn't guessed passes on as it was. The show says so.
 */
async function closeStep(state: GameState) {
  const g = state.gameData;
  const drawing = g.step % 2 === 1;
  for (const c of chainsOf(state)) {
    if (c.steps.length >= g.step) continue;
    c.steps.push({
      kind: drawing ? 'emoji' : 'phrase',
      authorId: c.writers[g.step - 1],
      text: drawing ? drawPhrase(phraseNow(c)) : phraseNow(c),
      standIn: drawing ? 'drawn' : 'passed',
    });
  }
  await nextStep(state);
}

/** What the TV and phones see of a chain once it's being played back. */
function chainView(state: GameState, c: Chain) {
  const g = state.gameData;
  return {
    number: g.at + 1,
    total: g.show.length,
    ownerId: c.ownerId,
    phrase: c.phrase,
    steps: c.steps,
    end: chainEnd(c),
    closeness: chainCloseness(c),
  };
}

/**
 * Which chains get played back: all of them up to CHAINS_SHOWN. With more, the set that shares
 * the screen time (and so the votes) most evenly, and among those the most derailed.
 */
export function pickShown(chains: Chain[], limit = CHAINS_SHOWN): number[] {
  // A chain with fewer than two written steps has no story to tell.
  const ready = chains.filter((c) => written(c).length >= 2);
  const derailed = (c: Chain) => (chainEnd(c) === null ? -1 : 1 - chainCloseness(c));
  let best = ready;
  if (ready.length > limit) {
    let bestScore = -Infinity;
    const people = [...new Set(chains.flatMap((c) => c.writers))];
    const pick: Chain[] = [];
    const seen: Record<string, number> = Object.fromEntries(people.map((p) => [p, 0]));
    // At most 924 sets (12 chains, 6 shown).
    const walk = (from: number) => {
      if (pick.length === limit) {
        const counts = Object.values(seen);
        const score = -10 * (Math.max(...counts) - Math.min(...counts)) + pick.reduce((sum, c) => sum + derailed(c), 0) / limit;
        if (score > bestScore) { bestScore = score; best = [...pick]; }
        return;
      }
      for (let i = from; i <= ready.length - (limit - pick.length); i++) {
        pick.push(ready[i]);
        for (const s of written(ready[i])) seen[s.authorId]++;
        walk(i + 1);
        for (const s of written(ready[i])) seen[s.authorId]--;
        pick.pop();
      }
    };
    walk(0);
  }
  // The biggest derailment closes the show; the rest come in any order, so nothing's given away.
  const last = [...best].sort((a, b) => derailed(b) - derailed(a))[0];
  return [...shuffled(best.filter((c) => c !== last)), ...(last ? [last] : [])].map((c) => c.id);
}

async function startShow(state: GameState) {
  const g = state.gameData;
  g.show = pickShown(chainsOf(state));
  g.at = -1;
  const rest = chainsOf(state).filter((c) => !g.show.includes(c.id) && written(c).length > 0);
  if (rest.length) showQuickOnes(state, rest);
  else await advance(state);
}

/** Pay everyone who wrote a step in the chain for how much of it survived. */
function paySurvival(state: GameState, c: Chain) {
  const closeness = chainCloseness(c);
  const points = survivalPoints(closeness);
  const ids = [...new Set(written(c).map((s) => s.authorId))].filter((pid) => state.players[pid]);
  for (const pid of ids) {
    state.players[pid].score += points;
    if (closeness >= SURVIVED_AT) bumpStat(state, 'survived', pid);
  }
  return { points, ids };
}

/** The chains that don't get played back: start against end, all on one screen. */
function showQuickOnes(state: GameState, rest: Chain[]) {
  const earned: Record<string, number> = {};
  const quick = rest.map((c) => {
    const { points, ids } = paySurvival(state, c);
    for (const pid of ids) earned[pid] = (earned[pid] || 0) + points;
    return { ownerId: c.ownerId, phrase: c.phrase, end: chainEnd(c), closeness: chainCloseness(c), points, writers: ids };
  });
  state.phase = 'CHAIN_QUICK';
  state.hostData = {
    ...setLabel(state),
    message: 'The quick ones',
    quick,
    revealTimeline: quickOnesTimeline(quick.length),
    ...lasts(quickOnesSeconds(quick.length), 'NEXT_CHAIN'),
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'CHAIN_QUICK', myPoints: earned[pid] || 0 };
}

/** Play the next chain back. False when there are none left. */
function nextChain(state: GameState): boolean {
  const g = state.gameData;
  g.at++;
  g.votes = {};
  if (g.at >= g.show.length) return false;
  const c = chainsOf(state)[g.show[g.at]];
  state.phase = 'CHAIN_PLAY';
  state.hostData = {
    ...setLabel(state),
    message: `Chain ${g.at + 1} of ${g.show.length}`,
    chain: chainView(state, c),
    revealTimeline: chainPlayTimeline(c.steps.length),
    ...lasts(chainPlaySeconds(c.steps.length), 'OPEN_CHAIN_VOTE'),
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'CHAIN_PLAY', myStep: myStepIn(c, pid) };
  return true;
}

/** Which step (from 1) of the chain a player wrote, or null. */
const myStepIn = (c: Chain, pid: string) => { const i = c.steps.findIndex((s) => s.authorId === pid && !s.standIn); return i < 0 ? null : i + 1; };
/** The steps a player can vote for: written ones that aren't theirs. */
const votableBy = (c: Chain, pid: string) => c.steps.flatMap((s, i) => (!s.standIn && s.authorId !== pid ? [i + 1] : []));
const currentChain = (state: GameState): Chain => chainsOf(state)[state.gameData.show[state.gameData.at]];
const pollKey = (state: GameState) => `emoji-chain-${state.gameData.set}-${state.gameData.at}`;

function openVote(state: GameState) {
  const c = currentChain(state);
  state.phase = 'CHAIN_VOTE';
  state.hostData = {
    ...setLabel(state),
    message: 'Which step was the funniest?',
    chain: chainView(state, c),
    ...timed(FUNNY_VOTE_TIME, 'FORCE_CHAIN_VOTE'),
  };
  for (const pid of state.playerOrder) {
    const options = votableBy(c, pid);
    state.playerData[pid] = { phase: 'CHAIN_VOTE', myStep: myStepIn(c, pid), options, canVote: options.length > 0, voted: null };
  }
  openAudienceVote(state, {
    key: pollKey(state),
    prompt: 'Which step was the funniest?',
    choices: c.steps.flatMap((s, i) => (s.standIn ? [] : [{ id: `s${i + 1}`, label: s.text }])),
  });
  if (voteDone(state)) showChainResult(state);
}

const voteDone = (state: GameState) => {
  const c = currentChain(state);
  const voters = seatedIds(state).filter((pid) => votableBy(c, pid).length);
  return !voters.length || waitingFor(state, voters).every((pid) => state.gameData.votes[pid]);
};

function showChainResult(state: GameState) {
  const c = currentChain(state);
  const audience = closeAudienceVote(state, pollKey(state));
  const votes: Record<number, string[]> = {};
  for (const [pid, step] of Object.entries(state.gameData.votes as Record<string, number>)) (votes[step] ||= []).push(pid);
  const audiencePick = audience.winner ? Number(audience.winner.slice(1)) : null;
  const count = (step: number) => (votes[step]?.length || 0) + (audiencePick === step ? 1 : 0);
  const earned: Record<string, number> = {};
  const give = (pid: string, pts: number) => { if (state.players[pid]) earned[pid] = (earned[pid] || 0) + pts; };

  const most = Math.max(0, ...c.steps.map((_, i) => count(i + 1)));
  c.steps.forEach((s, i) => {
    const n = count(i + 1);
    if (!n || s.standIn || !state.players[s.authorId]) return;
    state.players[s.authorId].score += n * FUNNY_POINTS;
    give(s.authorId, n * FUNNY_POINTS);
    bumpStat(state, 'funny', s.authorId, n);
  });
  const survival = paySurvival(state, c);
  for (const pid of survival.ids) give(pid, survival.points);

  state.phase = 'CHAIN_RESULT';
  state.hostData = {
    ...setLabel(state),
    message: 'The funniest step',
    chain: chainView(state, c),
    votes,
    audiencePick,
    funniest: most > 0 ? c.steps.flatMap((_, i) => (count(i + 1) === most ? [i + 1] : [])) : [],
    stepPoints: Object.fromEntries(c.steps.map((_, i) => [i + 1, count(i + 1) * FUNNY_POINTS])),
    survivalPoints: survival.points,
    revealTimeline: chainResultTimeline(most),
    ...lasts(chainResultSeconds(most), 'NEXT_CHAIN'),
  };
  for (const pid of state.playerOrder) {
    const mine = myStepIn(c, pid);
    state.playerData[pid] = {
      phase: 'CHAIN_RESULT',
      myStep: mine,
      myVotes: mine ? count(mine) : 0,
      myPoints: earned[pid] || 0,
    };
  }
}

function finishChains(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'Lost in Translation!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}

export async function chainAction(state: GameState, playerId: string, action: any) {
  const g = state.gameData;
  switch (action.type) {
    case 'SUBMIT_EMOJIS':
    case 'SUBMIT_GUESS': {
      const drawing = action.type === 'SUBMIT_EMOJIS';
      if (state.phase !== (drawing ? 'CHAIN_DRAW' : 'CHAIN_READ')) return;
      // Sent for an earlier step, but it got here late.
      if (typeof action.step === 'number' && action.step !== g.step) return;
      const chain = chainsOf(state).find((c) => c.writers[g.step - 1] === playerId);
      if (!chain || chain.steps.length >= g.step) return;
      const raw = drawing ? action.emojis : action.guess;
      if (typeof raw !== 'string') return;
      const text = drawing ? sanitizeEmojiClue(raw) : raw.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!text) return;
      chain.steps.push({ kind: drawing ? 'emoji' : 'phrase', authorId: playerId, text });
      state.playerData[playerId] = { ...state.playerData[playerId], submitted: text };
      if (stepDone(state)) await closeStep(state);
      break;
    }
    case 'FORCE_CHAIN_STEP':
      if (state.phase === 'CHAIN_DRAW' || state.phase === 'CHAIN_READ') await closeStep(state);
      break;
    case 'OPEN_CHAIN_VOTE':
      if (state.phase === 'CHAIN_PLAY') openVote(state);
      break;
    case 'SUBMIT_FUNNY_VOTE': {
      if (state.phase !== 'CHAIN_VOTE' || g.votes[playerId]) return;
      if (!seatedIds(state).includes(playerId) || !votableBy(currentChain(state), playerId).includes(action.step)) return;
      g.votes[playerId] = action.step;
      state.playerData[playerId] = { ...state.playerData[playerId], voted: action.step };
      if (voteDone(state)) showChainResult(state);
      break;
    }
    case 'FORCE_CHAIN_VOTE':
      if (state.phase === 'CHAIN_VOTE') showChainResult(state);
      break;
    case 'NEXT_CHAIN':
      if (state.phase !== 'CHAIN_RESULT' && state.phase !== 'CHAIN_QUICK') return;
      await advance(state);
      break;
  }
}

/** The next chain, the next set, or the end. */
async function advance(state: GameState) {
  if (nextChain(state)) return;
  if (state.gameData.set < state.gameData.sets) await startSet(state);
  else finishChains(state);
}

export async function chainPlayerLeft(state: GameState) {
  if ((state.phase === 'CHAIN_DRAW' || state.phase === 'CHAIN_READ') && stepDone(state)) await closeStep(state);
  else if (state.phase === 'CHAIN_VOTE' && voteDone(state)) showChainResult(state);
}
