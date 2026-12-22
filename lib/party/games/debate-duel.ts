import { GameState } from '../types';
import { waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { drawFresh } from '../prompts';
import { DEFAULT_DEBATE_HOT_TAKES } from '../default-game-content';
import { CONVERT_POINTS, WINNING_SIDE_POINTS, cleanSwitchWord, isSwitchable, switchWord, toWords, wordCore } from '../debate-words';

// Debate Duel: a spoken debate game built from the room's own hot takes. Everyone
// writes a goofy opinion; pairs then argue one for and against out loud while
// everyone else picks a side on their phone (and moves across the TV with it).
// After the first round of speeches, anyone can edit a word of the topic; the room
// votes for its favourite edit, and the debaters go again on whatever it turned
// into. Anyone not debating can heckle. The sides people end up on are the verdict.
//
// Scoring: debaters get points for everyone on their side at the end and for each
// person who crossed to their side during one of their speeches (a convert);
// spectators get points for backing the winner. With an odd number of players one
// player debates twice, and their second debate counts half.
//
// It takes three: two to argue and somebody to win over. If people leave until only two
// are left, the debate they're in is the last one (with nobody to watch, the debaters
// rate it together and share the points, so rating low never helps); between debates
// the game stops there, with a screen saying why (TOO_FEW), then the results.

export { CONVERT_POINTS, WINNING_SIDE_POINTS, cleanSwitchWord, isSwitchable, switchWord, toWords };

export const TOPIC_SECONDS = 60;
export const INTRO_SECONDS = 7;
export const HANDOFF_SECONDS = 5;
/** Speech length in the first round, then after the switch. */
export const PITCH_SECONDS = [30, 20] as const;
export const SWITCH_SECONDS = 25;
export const SWITCH_VOTE_SECONDS = 10;
export const SWITCH_REVEAL_SECONDS = 6;
export const VERDICT_SECONDS = 15;
export const RESULTS_SECONDS = 10;
export const TOO_FEW_SECONDS = 7;
/** Two to argue and somebody to win over. */
export const MIN_DEBATERS = 3;

export const VOTE_POINTS = 500;
/** Everyone (at least two people) ended up on one side. */
export const MIC_DROP_BONUS = 500;
/** Per star, to both debaters, when they rate the debate together. */
export const SHARED_STAR_POINTS = 100;
export const AUDIENCE_FAVORITE_BONUS = 250;
/** The edit the room voted for. */
export const SWITCH_POINTS = 150;
/** How many edits the room votes between. */
export const SWITCH_CHOICES = 3;

const MAX_TOPIC = 100;
const MAX_HECKLE = 60;
const HECKLE_GAP_MS = 2500;
const MAX_HECKLES_SHOWN = 20;
const MAX_TYPED_LINES = 6;

export const SIDE_LABELS = ['Pro', 'Con'] as const;
export type Side = 0 | 1;
/** The four speeches of a debate: Pro, Con, then (after the switch) Pro, Con. */
export type Stage = 0 | 1 | 2 | 3;

interface SwitchInfo { index: number; from: string; to: string; by: string }
type Proposal = { index: number; word: string } | 'pass';
interface SwitchChoice { by: string; index: number; word: string; words: string[] }

interface Matchup {
  /** The topic as written. */
  original: string[];
  /** The topic now (after the switch, if there was one). */
  words: string[];
  /** Who wrote it; null for a house hot take. */
  author: string | null;
  /** [Pro, Con] */
  debaters: [string, string];
  switch: SwitchInfo | null;
  /** Lines typed by debaters who couldn't talk, per speech. */
  typed: string[][];
  /** People who crossed to each side during that side's speeches. */
  converts: [string[], string[]];
}

interface Heckle { id: number; name: string; text: string }

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Tidy a hot take: one line, capital first letter. */
export function cleanTopic(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TOPIC);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Pair everyone off; with an odd count the last player takes on someone who's already been
 * paired. That debate comes last, and it counts half for the player debating twice.
 */
export function pairPlayers(ids: string[]): [string, string][] {
  const order = shuffle(ids);
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < order.length; i += 2) pairs.push([order[i], order[i + 1]]);
  if (order.length % 2 === 1 && order.length > 1) {
    const last = order[order.length - 1];
    const rival = order[Math.floor(Math.random() * (order.length - 1))];
    pairs.push([last, rival]);
  }
  // Random sides, so the order players were paired in doesn't decide who argues Pro.
  return pairs.map(([a, b]) => (Math.random() < 0.5 ? [a, b] : [b, a]));
}

export type Topic = { author: string | null; text: string };

/**
 * Give each debate one of the topics, preferring one neither debater wrote. Each topic is used
 * once; pass at least as many topics as debates (buildMatchups tops up with house takes).
 */
export function assignTopics(pairs: [string, string][], topics: Topic[]): Topic[] {
  const unused = shuffle(topics);
  return pairs.map(([a, b]) => {
    if (!unused.length) unused.push(...shuffle(topics));
    let i = unused.findIndex((t) => t.author !== a && t.author !== b);
    if (i < 0) i = 0;
    return unused.splice(i, 1)[0];
  });
}

/** House hot takes to make up a round's topics, never one the room already has this round. */
export function houseTopics(state: GameState, have: string[], count: number): Topic[] {
  if (count <= 0) return [];
  const taken = new Set(have.map((t) => t.toLowerCase()));
  const pool = DEFAULT_DEBATE_HOT_TAKES.filter((t) => !taken.has(t.toLowerCase()));
  return drawFresh(state, 'debateHotTakes', pool, count, true).map((text) => ({ author: null, text }));
}

const pollKey = (state: GameState) => `debate-${state.gameData.currentRound}-${state.gameData.current}`;
const matchup = (state: GameState): Matchup => state.gameData.matchups[state.gameData.current];
const isSeated = (state: GameState, pid: string) => Boolean(state.players[pid] && !state.players[pid].left);
const seatedIds = (state: GameState) => state.playerOrder.filter((pid) => isSeated(state, pid));
const tooFew = (state: GameState) => seatedIds(state).length < MIN_DEBATERS;
/** Everyone in the room who isn't in the current debate. */
const spectators = (state: GameState) => seatedIds(state).filter((pid) => !matchup(state).debaters.includes(pid));
const crowd = (state: GameState): Record<string, Side> => (state.gameData.sides[state.gameData.current] ||= {});

/** Whether this debater already debated earlier this round (their second debate counts half). */
export function isRepeatDebate(state: GameState, index: number, pid: string): boolean {
  return (state.gameData.matchups as Matchup[]).slice(0, index).some((m) => m.debaters.includes(pid));
}

export const debateDuelLogic = {
  onStart: async (state: GameState, isNextRound = false) => {
    if (tooFew(state)) return;
    const targetRounds = state.gameData?.targetRounds || 1;
    const currentRound = isNextRound && state.gameData ? state.gameData.currentRound + 1 : 0;
    state.gameData = {
      ...state.gameData,
      currentRound,
      targetRounds,
      topics: {},
      matchups: [],
      current: 0,
      sides: {},
      locked: {},
      ratings: {},
      proposals: {},
      switchVotes: {},
      switchChoices: [],
      speechCrowd: {},
      lastHeckle: {},
      heckleSeq: state.gameData?.heckleSeq || 0,
    };
    startTopics(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_TOPIC': {
        if (state.phase !== 'TOPIC' || !isSeated(state, playerId)) return;
        const text = cleanTopic(action.text);
        if (!text) return;
        state.gameData.topics[playerId] = text;
        if (state.playerData[playerId]) state.playerData[playerId].topic = text;
        if (allTopicsIn(state)) buildMatchups(state);
        break;
      }

      case 'FORCE_MATCHUPS':
        // Debates the room didn't write a take for get a house hot take.
        if (playerId !== state.hostId || state.phase !== 'TOPIC') return;
        buildMatchups(state);
        break;

      case 'START_PITCH':
        if (playerId !== state.hostId || state.phase !== 'UP_NEXT') return;
        startPitch(state);
        break;

      case 'SUBMIT_PITCH_LINE': {
        if (state.phase !== 'PITCH' || playerId !== state.hostData.speakerId) return;
        const text = typeof action.text === 'string' ? action.text.trim() : '';
        const typed = matchup(state).typed[state.hostData.stage];
        if (!text || typed.length >= MAX_TYPED_LINES) return;
        typed.push(text);
        state.hostData.typed = [...typed];
        break;
      }

      case 'SUBMIT_PITCH_DONE':
        if (state.phase !== 'PITCH' || playerId !== state.hostData.speakerId) return;
        endPitch(state);
        break;

      case 'END_PITCH':
        if (playerId !== state.hostId || state.phase !== 'PITCH') return;
        endPitch(state);
        break;

      case 'SUBMIT_HECKLE':
        if (!isSeated(state, playerId)) return;
        if (addHeckle(state, playerId, state.players[playerId].name, action.text)) bumpStat(state, 'heckles', playerId);
        break;

      case 'SUBMIT_SIDE': {
        // Spectators move between Pro and Con whenever they like, until they lock in.
        if (!['UP_NEXT', 'PITCH', 'SWITCH', 'SWITCH_VOTE', 'SWITCH_REVEAL', 'VERDICT'].includes(state.phase)) return;
        if (state.hostData.mode === 'rate' || !spectators(state).includes(playerId)) return;
        if (state.gameData.locked[playerId]) return;
        const side = action.side;
        if (side !== 0 && side !== 1) return;
        crowd(state)[playerId] = side;
        state.hostData.crowd = { ...crowd(state) };
        break;
      }

      case 'SUBMIT_SWITCH': {
        if (state.phase !== 'SWITCH' || !isSeated(state, playerId)) return;
        const words = matchup(state).words;
        let proposal: Proposal;
        if (action.pass === true) {
          proposal = 'pass';
        } else {
          const index = Number(action.index);
          const word = cleanSwitchWord(action.word);
          if (!Number.isInteger(index) || !words[index] || !isSwitchable(words[index]) || !word) return;
          if (word.toLowerCase() === wordCore(words[index]).toLowerCase()) return;
          proposal = { index, word };
        }
        // Sending again replaces your edit, until the switch is decided.
        state.gameData.proposals[playerId] = proposal;
        if (state.playerData[playerId]) {
          state.playerData[playerId].proposed = true;
          state.playerData[playerId].proposal = proposal === 'pass' ? 'pass' : { ...proposal, text: switchWord(words, proposal.index, proposal.word).join(' ') };
        }
        state.hostData.proposed = Object.keys(state.gameData.proposals).length;
        if (allSwitchesIn(state)) resolveSwitch(state);
        break;
      }

      case 'FORCE_SWITCH':
        if (playerId !== state.hostId || state.phase !== 'SWITCH') return;
        resolveSwitch(state);
        break;

      case 'SUBMIT_SWITCH_VOTE': {
        if (state.phase !== 'SWITCH_VOTE' || !isSeated(state, playerId)) return;
        const choice = Number(action.choice);
        const choices: SwitchChoice[] = state.gameData.switchChoices;
        if (!Number.isInteger(choice) || !choices[choice] || choices[choice].by === playerId) return;
        state.gameData.switchVotes[playerId] = choice;
        if (state.playerData[playerId]) state.playerData[playerId].voted = choice;
        state.hostData.switchVoteCount = Object.keys(state.gameData.switchVotes).length;
        if (allSwitchVotesIn(state)) applySwitchVote(state);
        break;
      }

      case 'FORCE_SWITCH_VOTE':
        if (playerId !== state.hostId || state.phase !== 'SWITCH_VOTE') return;
        applySwitchVote(state);
        break;

      case 'NEXT_SPEECH':
        if (playerId !== state.hostId || state.phase !== 'SWITCH_REVEAL') return;
        upNext(state, 2);
        break;

      case 'SUBMIT_VOTE': {
        // The final call: lock in a side (pre-filled with wherever you were standing).
        if (state.phase !== 'VERDICT' || state.hostData.mode !== 'vote') return;
        const side = action.side;
        if (!spectators(state).includes(playerId) || (side !== 0 && side !== 1)) return;
        crowd(state)[playerId] = side;
        state.gameData.locked[playerId] = true;
        state.hostData.crowd = { ...crowd(state) };
        if (state.playerData[playerId]) state.playerData[playerId].chosen = side;
        if (allVerdictsIn(state)) tally(state);
        break;
      }

      case 'SUBMIT_RATING': {
        if (state.phase !== 'VERDICT' || state.hostData.mode !== 'rate') return;
        const m = matchup(state);
        const stars = Math.round(Number(action.stars));
        if (!m.debaters.includes(playerId) || !(stars >= 1 && stars <= 5)) return;
        (state.gameData.ratings[state.gameData.current] ||= {})[playerId] = stars;
        if (state.playerData[playerId]) state.playerData[playerId].chosen = stars;
        if (allVerdictsIn(state)) tally(state);
        break;
      }

      case 'FORCE_TALLY':
        if (playerId !== state.hostId || state.phase !== 'VERDICT') return;
        tally(state);
        break;

      case 'SHOW_FINAL':
        if (playerId !== state.hostId || state.phase !== 'TOO_FEW') return;
        finish(state);
        break;

      case 'NEXT_MATCHUP':
        if (playerId !== state.hostId || state.phase !== 'VERDICT_RESULTS') return;
        await nextMatchup(state);
        break;
    }
  },

  /** A player left: nobody waits on them, and they're never left scheduled to debate. */
  onPlayerLeft: async (state: GameState, playerId: string) => {
    if (state.phase === 'TOPIC') {
      delete state.gameData.topics[playerId];
      if (tooFew(state)) return stopShort(state);
      if (seatedIds(state).length && allTopicsIn(state)) buildMatchups(state);
      return;
    }
    const matchups: Matchup[] = state.gameData.matchups || [];
    if (!matchups.length || state.phase === 'FINAL_RESULTS' || state.phase === 'TOO_FEW') return;
    const current: number = state.gameData.current;
    // Later debates: someone else steps in, or the debate is dropped.
    for (let i = matchups.length - 1; i > current; i--) {
      if (matchups[i].debaters.includes(playerId)) fixMatchup(state, i);
    }
    if (state.phase === 'VERDICT_RESULTS') return; // nextMatchup sees who's left
    // Two left: a debate that has begun is played out as the last one; one that hasn't, or a debater alone, stops here.
    if (seatedIds(state).length < 2 || (tooFew(state) && state.phase === 'UP_NEXT' && state.hostData.stage === 0)) return stopShort(state);
    state.hostData.lastDebate = tooFew(state);

    const m = matchup(state);
    if (!m.debaters.includes(playerId)) {
      // A spectator: their place on the floor goes, and the phase stops waiting for them.
      delete crowd(state)[playerId];
      state.hostData.crowd = { ...crowd(state) };
      if (state.phase === 'SWITCH' && allSwitchesIn(state)) resolveSwitch(state);
      else if (state.phase === 'SWITCH_VOTE' && allSwitchVotesIn(state)) applySwitchVote(state);
      else if (state.phase === 'VERDICT' && allVerdictsIn(state)) tally(state);
      return;
    }

    // A debater in the current debate.
    if (state.phase === 'UP_NEXT' && state.hostData.stage === 0) {
      // Nothing's been said yet: someone steps in (or the debate is skipped).
      if (fixMatchup(state, current)) upNext(state, 0);
      else await startMatchupOrFinish(state);
      return;
    }
    if (!m.debaters.some((pid) => isSeated(state, pid))) {
      // Both debaters are gone: on to the next debate.
      await nextMatchup(state);
      return;
    }
    if (state.phase === 'PITCH' && state.hostData.speakerId === playerId) endPitch(state);
    else if (state.phase === 'UP_NEXT' && state.hostData.speakerId === playerId) afterSpeech(state, state.hostData.stage);
    else if (state.phase === 'SWITCH' && allSwitchesIn(state)) resolveSwitch(state);
    else if (state.phase === 'SWITCH_VOTE' && allSwitchVotesIn(state)) applySwitchVote(state);
    else if (state.phase === 'VERDICT' && allVerdictsIn(state)) tally(state);
  },
};

/** A heckle from a spectator or the audience. Returns false if it was dropped (too soon, empty, wrong moment, or from a debater). */
export function addHeckle(state: GameState, senderId: string, name: string, raw: unknown): boolean {
  if (state.gameType !== 'debate-duel' || state.phase !== 'PITCH') return false;
  if (matchup(state)?.debaters.includes(senderId)) return false;
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_HECKLE) : '';
  if (!text) return false;
  const now = Date.now();
  if (now - (state.gameData.lastHeckle?.[senderId] || 0) < HECKLE_GAP_MS) return false;
  (state.gameData.lastHeckle ||= {})[senderId] = now;
  const id = (state.gameData.heckleSeq = (state.gameData.heckleSeq || 0) + 1);
  const heckles: Heckle[] = [...(state.hostData.heckles || []), { id, name, text }];
  state.hostData.heckles = heckles.slice(-MAX_HECKLES_SHOWN);
  return true;
}

// ── Who the phase is waiting on ───────────────────────────────────────────────

const allTopicsIn = (state: GameState) => waitingFor(state, seatedIds(state)).every((pid) => state.gameData.topics[pid]);
const allSwitchesIn = (state: GameState) => waitingFor(state, seatedIds(state)).every((pid) => state.gameData.proposals[pid]);
/** Everyone who can vote on the switch: anyone with a choice that isn't their own edit. */
const switchVoters = (state: GameState) => seatedIds(state).filter((pid) => (state.gameData.switchChoices as SwitchChoice[]).some((c) => c.by !== pid));
const allSwitchVotesIn = (state: GameState) => waitingFor(state, switchVoters(state)).every((pid) => state.gameData.switchVotes[pid] !== undefined);
function allVerdictsIn(state: GameState): boolean {
  if (state.hostData.mode === 'vote') return waitingFor(state, spectators(state)).every((pid) => state.gameData.locked[pid]);
  const m = matchup(state);
  const live = m.debaters.filter((pid) => isSeated(state, pid));
  return waitingFor(state, live).every((pid) => state.gameData.ratings[state.gameData.current]?.[pid] !== undefined);
}

// ── Phases ─────────────────────────────────────────────────────────────────────

function startTopics(state: GameState) {
  const now = Date.now();
  state.phase = 'TOPIC';
  state.hostData = {
    round: state.gameData.currentRound + 1,
    totalRounds: state.gameData.targetRounds,
    timerStart: now,
    timerDuration: TOPIC_SECONDS,
    autoAdvanceAt: now + TOPIC_SECONDS * 1000,
    autoAdvanceAction: 'FORCE_MATCHUPS',
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'TOPIC', topic: state.gameData.topics[pid] || null };
  }
}

function buildMatchups(state: GameState) {
  const pairs = pairPlayers(seatedIds(state));
  const written: Topic[] = Object.entries(state.gameData.topics as Record<string, string>)
    .filter(([author]) => isSeated(state, author))
    .map(([author, text]) => ({ author, text }));
  // One topic per debate, none twice in a round: short of takes, the house writes the rest.
  const distinct = written.filter((t, i) => written.findIndex((u) => u.text.toLowerCase() === t.text.toLowerCase()) === i);
  const topics = [...distinct, ...houseTopics(state, distinct.map((t) => t.text), pairs.length - distinct.length)];
  const assigned = assignTopics(pairs, topics);
  state.gameData.matchups = pairs.map((debaters, i): Matchup => {
    const words = toWords(assigned[i].text);
    return { original: words, words, author: assigned[i].author, debaters, switch: null, typed: [[], [], [], []], converts: [[], []] };
  });
  state.gameData.current = 0;
  upNext(state, 0);
}

/**
 * Replace debaters who left matchup `index` with someone seated who isn't in it (whoever has
 * the fewest debates this round). With nobody to step in the debate is dropped. Returns
 * whether the matchup is still on.
 */
function fixMatchup(state: GameState, index: number): boolean {
  const matchups: Matchup[] = state.gameData.matchups;
  const m = matchups[index];
  for (let side = 0; side < 2; side++) {
    if (isSeated(state, m.debaters[side])) continue;
    const debates = (pid: string) => matchups.filter((x) => x.debaters.includes(pid)).length;
    const pool = shuffle(seatedIds(state).filter((pid) => !m.debaters.includes(pid)));
    const stand = pool.sort((a, b) => debates(a) - debates(b))[0];
    if (!stand) {
      matchups.splice(index, 1);
      return false;
    }
    m.debaters[side] = stand;
    if (index === state.gameData.current) delete crowd(state)[stand];
  }
  return true;
}

/** Start the current debate (after fixing anyone who's left), or finish the round. */
async function startMatchupOrFinish(state: GameState) {
  const more = state.gameData.current < state.gameData.matchups.length || state.gameData.currentRound < state.gameData.targetRounds - 1;
  if (more && tooFew(state)) return stopShort(state);
  while (state.gameData.current < state.gameData.matchups.length && !fixMatchup(state, state.gameData.current)) {
    // fixMatchup dropped it; the next one moved into its place.
  }
  state.gameData.locked = {};
  state.gameData.proposals = {};
  if (state.gameData.current < state.gameData.matchups.length) {
    upNext(state, 0);
  } else if (state.gameData.currentRound < state.gameData.targetRounds - 1) {
    await debateDuelLogic.onStart(state, true);
  } else {
    finish(state);
  }
}

function finish(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'The debates are over!' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}

/** Too many people have left to go on: say so, then show the results as they stand. */
function stopShort(state: GameState) {
  state.phase = 'TOO_FEW';
  state.audienceVote = null;
  state.hostData = { left: seatedIds(state).length, autoAdvanceAt: Date.now() + TOO_FEW_SECONDS * 1000, autoAdvanceAction: 'SHOW_FINAL' };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'TOO_FEW' };
}

async function nextMatchup(state: GameState) {
  state.gameData.current++;
  await startMatchupOrFinish(state);
}

function baseHostData(state: GameState) {
  const m = matchup(state);
  return {
    round: state.gameData.currentRound + 1,
    totalRounds: state.gameData.targetRounds,
    matchNumber: state.gameData.current + 1,
    totalMatches: state.gameData.matchups.length,
    debaters: m.debaters,
    author: m.author,
    house: m.author === null,
    original: m.original,
    words: m.words,
    switch: m.switch ? { ...m.switch, byName: state.players[m.switch.by]?.name || null } : null,
    crowd: { ...crowd(state) },
    halved: m.debaters.map((pid) => isRepeatDebate(state, state.gameData.current, pid)),
    lastDebate: tooFew(state),
  };
}

/** Phone data for the current debate: where each player stands in it. */
function seatData(state: GameState, phase: string, pid: string) {
  const mySide = matchup(state).debaters.indexOf(pid);
  return { phase, mySide: mySide >= 0 ? mySide : null };
}

/** The moment before a speech: who's up, which side, and the topic. A debater who left is skipped. */
function upNext(state: GameState, stage: Stage) {
  const side = (stage % 2) as Side;
  if (!isSeated(state, matchup(state).debaters[side])) {
    afterSpeech(state, stage);
    return;
  }
  const now = Date.now();
  const seconds = stage === 0 ? INTRO_SECONDS : HANDOFF_SECONDS;
  state.phase = 'UP_NEXT';
  state.hostData = {
    ...baseHostData(state),
    stage,
    debateRound: stage < 2 ? 1 : 2,
    speakerSide: side,
    speakerId: matchup(state).debaters[side],
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.${stage}.next`,
    timerStart: now,
    timerDuration: seconds,
    autoAdvanceAt: now + seconds * 1000,
    autoAdvanceAction: 'START_PITCH',
  };
  for (const pid of state.playerOrder) state.playerData[pid] = seatData(state, 'UP_NEXT', pid);
}

function startPitch(state: GameState) {
  const now = Date.now();
  const stage = state.hostData.stage as Stage;
  const seconds = PITCH_SECONDS[stage < 2 ? 0 : 1];
  state.phase = 'PITCH';
  state.hostData = {
    ...baseHostData(state),
    stage,
    debateRound: stage < 2 ? 1 : 2,
    speakerSide: stage % 2,
    speakerId: state.hostData.speakerId,
    typed: [],
    heckles: [],
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.${stage}.pitch`,
    timerStart: now,
    timerDuration: seconds,
    autoAdvanceAt: now + seconds * 1000,
    autoAdvanceAction: 'END_PITCH',
  };
  state.gameData.lastHeckle = {};
  // Where the floor stood when the speech began, to count who it won over.
  state.gameData.speechCrowd = { ...crowd(state) };
  for (const pid of state.playerOrder) state.playerData[pid] = seatData(state, 'PITCH', pid);
}

function endPitch(state: GameState) {
  const stage = state.hostData.stage as Stage;
  const side = (stage % 2) as Side;
  const before: Record<string, Side> = state.gameData.speechCrowd || {};
  const m = matchup(state);
  for (const [pid, now] of Object.entries(crowd(state))) {
    if (now === side && before[pid] !== side && spectators(state).includes(pid)) m.converts[side].push(pid);
  }
  afterSpeech(state, stage);
}

/** What comes after a speech (or a skipped one). */
function afterSpeech(state: GameState, stage: Stage) {
  if (stage === 0 || stage === 2) upNext(state, (stage + 1) as Stage);
  else if (stage === 1) startSwitch(state);
  else startVerdict(state);
}

/** After the first round of speeches, anyone can edit a word of the topic. */
function startSwitch(state: GameState) {
  const now = Date.now();
  state.gameData.proposals = {};
  state.gameData.switchVotes = {};
  state.gameData.switchChoices = [];
  state.phase = 'SWITCH';
  state.hostData = {
    ...baseHostData(state),
    proposed: 0,
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.switch`,
    timerStart: now,
    timerDuration: SWITCH_SECONDS,
    autoAdvanceAt: now + SWITCH_SECONDS * 1000,
    autoAdvanceAction: 'FORCE_SWITCH',
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { ...seatData(state, 'SWITCH', pid), proposed: false, proposal: null };
}

/**
 * The edits are in. None leaves the topic as it was; one is used as it is; with more, the room
 * votes between up to three of them on the TV.
 */
function resolveSwitch(state: GameState) {
  const m = matchup(state);
  const seen = new Set<string>();
  const edits: SwitchChoice[] = [];
  for (const [by, p] of shuffle(Object.entries(state.gameData.proposals as Record<string, Proposal>))) {
    if (p === 'pass' || !isSeated(state, by)) continue;
    const words = switchWord(m.words, p.index, p.word);
    const key = words.join(' ').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    edits.push({ by, index: p.index, word: p.word, words });
  }
  if (edits.length <= 1) {
    revealSwitch(state, edits[0] ?? null, edits);
    return;
  }
  const now = Date.now();
  const choices = edits.slice(0, SWITCH_CHOICES);
  state.gameData.switchChoices = choices;
  state.gameData.switchVotes = {};
  state.phase = 'SWITCH_VOTE';
  state.hostData = {
    ...baseHostData(state),
    // No names yet: the room votes for the edit, not the friend.
    choices: choices.map((c) => ({ text: c.words.join(' '), index: c.index, word: c.word })),
    switchVoteCount: 0,
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.switchvote`,
    timerStart: now,
    timerDuration: SWITCH_VOTE_SECONDS,
    autoAdvanceAt: now + SWITCH_VOTE_SECONDS * 1000,
    autoAdvanceAction: 'FORCE_SWITCH_VOTE',
  };
  for (const pid of state.playerOrder) {
    const own = choices.findIndex((c) => c.by === pid);
    state.playerData[pid] = { ...seatData(state, 'SWITCH_VOTE', pid), canVote: switchVoters(state).includes(pid), own: own >= 0 ? own : null, voted: null };
  }
}

/** The room's favourite edit wins; a tie (or no votes) is settled at random among the leaders. */
function applySwitchVote(state: GameState) {
  const choices: SwitchChoice[] = state.gameData.switchChoices;
  const cast = Object.entries(state.gameData.switchVotes as Record<string, number>).filter(([pid]) => isSeated(state, pid)).map(([, v]) => v);
  const votes = choices.map((_, i) => cast.filter((v) => v === i).length);
  const top = Math.max(...votes);
  const leaders = choices.filter((_, i) => votes[i] === top);
  revealSwitch(state, leaders[Math.floor(Math.random() * leaders.length)], choices, votes);
}

function revealSwitch(state: GameState, chosen: SwitchChoice | null, options: SwitchChoice[], votes?: number[]) {
  const now = Date.now();
  const m = matchup(state);
  if (chosen) {
    m.switch = { index: chosen.index, from: wordCore(m.words[chosen.index]), to: chosen.word, by: chosen.by };
    m.words = chosen.words;
    if (state.players[chosen.by]) state.players[chosen.by].score += SWITCH_POINTS;
    bumpStat(state, 'switches', chosen.by);
  }
  state.phase = 'SWITCH_REVEAL';
  state.hostData = {
    ...baseHostData(state),
    // Every edit in the running, now with who wrote it.
    options: options.map((o, i) => ({ byName: state.players[o.by]?.name || '?', text: o.words.join(' '), chosen: o === chosen, votes: votes ? votes[i] : null })),
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.reveal`,
    timerStart: now,
    timerDuration: SWITCH_REVEAL_SECONDS,
    autoAdvanceAt: now + SWITCH_REVEAL_SECONDS * 1000,
    autoAdvanceAction: 'NEXT_SPEECH',
  };
  for (const pid of state.playerOrder) state.playerData[pid] = seatData(state, 'SWITCH_REVEAL', pid);
}

function startVerdict(state: GameState) {
  const now = Date.now();
  const m = matchup(state);
  const mode = spectators(state).length ? 'vote' : 'rate';
  state.phase = 'VERDICT';
  state.hostData = {
    ...baseHostData(state),
    mode,
    matchId: `${state.gameData.currentRound}.${state.gameData.current}.verdict`,
    timerStart: now,
    timerDuration: VERDICT_SECONDS,
    autoAdvanceAt: now + VERDICT_SECONDS * 1000,
    autoAdvanceAction: 'FORCE_TALLY',
  };
  openAudienceVote(state, {
    key: pollKey(state),
    prompt: 'Who won the debate?',
    choices: m.debaters.map((pid, side) => ({ id: String(side), label: `${SIDE_LABELS[side]}: ${state.players[pid]?.name || '?'}` })),
  });
  for (const pid of state.playerOrder) {
    const mySide = m.debaters.indexOf(pid);
    if (mode === 'vote') {
      state.playerData[pid] = mySide >= 0
        ? { phase: 'VERDICT', mySide, waiting: true }
        : { phase: 'VERDICT', mySide: null, canVote: true, chosen: null };
    } else {
      state.playerData[pid] = mySide >= 0 ? { phase: 'VERDICT', mySide, canRate: true, chosen: null } : { phase: 'VERDICT', mySide: null, waiting: true };
    }
  }
}

function tally(state: GameState) {
  const now = Date.now();
  const idx: number = state.gameData.current;
  const m = matchup(state);
  const mode = state.hostData.mode as 'vote' | 'rate';
  const points: [number, number] = [0, 0];
  const counts: [number, number] = [0, 0];
  const voters: [string[], string[]] = [[], []];
  let micDrop: Side | null = null;
  let winnerSide: Side | null = null;
  let crowdBonus: { side: Side; ids: string[]; points: number } | null = null;

  if (mode === 'vote') {
    // Wherever each spectator ended up standing is their vote.
    for (const [pid, side] of Object.entries(crowd(state)) as [string, Side][]) {
      if (m.debaters.includes(pid) || !isSeated(state, pid)) continue;
      counts[side]++;
      voters[side].push(pid);
    }
    points[0] = counts[0] * VOTE_POINTS;
    points[1] = counts[1] * VOTE_POINTS;
    const total = counts[0] + counts[1];
    winnerSide = counts[0] === counts[1] ? null : counts[0] > counts[1] ? 0 : 1;
    if (winnerSide !== null && total >= 2 && counts[winnerSide] === total) {
      micDrop = winnerSide;
      points[winnerSide] += MIC_DROP_BONUS;
    }
    if (winnerSide !== null) {
      crowdBonus = { side: winnerSide, ids: voters[winnerSide], points: WINNING_SIDE_POINTS };
      for (const pid of voters[winnerSide]) state.players[pid].score += WINNING_SIDE_POINTS;
    }
  } else {
    // Nobody to watch: the debaters rate the debate together and both get every star, so a low rating only costs you.
    const ratings: Record<string, number> = state.gameData.ratings[idx] || {};
    m.debaters.forEach((pid, side) => { counts[side] = ratings[pid] || 0; });
    const shared = (counts[0] + counts[1]) * SHARED_STAR_POINTS;
    points[0] = shared;
    points[1] = shared;
  }
  const converts: [number, number] = [m.converts[0].length, m.converts[1].length];
  points[0] += converts[0] * CONVERT_POINTS;
  points[1] += converts[1] * CONVERT_POINTS;

  const audience = closeAudienceVote(state, pollKey(state));
  const audienceFavorite: Side | null = audience.winner === '0' ? 0 : audience.winner === '1' ? 1 : null;
  if (audienceFavorite !== null) points[audienceFavorite] += AUDIENCE_FAVORITE_BONUS;
  if (mode === 'rate' && audienceFavorite !== null) winnerSide = audienceFavorite;

  // A second debate in the same round (odd player counts) counts half.
  const halved = m.debaters.map((pid) => isRepeatDebate(state, idx, pid));
  halved.forEach((half, side) => { if (half) points[side] = Math.round(points[side] / 2); });

  m.debaters.forEach((pid, side) => {
    if (state.players[pid]) state.players[pid].score += points[side];
    if (mode === 'vote') bumpStat(state, 'votes', pid, counts[side]);
  });
  if (winnerSide !== null) bumpStat(state, 'debatesWon', m.debaters[winnerSide]);
  if (micDrop !== null) bumpStat(state, 'micDrop', m.debaters[micDrop]);
  if (audienceFavorite !== null) bumpStat(state, 'audienceFavorite', m.debaters[audienceFavorite]);

  state.phase = 'VERDICT_RESULTS';
  state.hostData = {
    ...baseHostData(state),
    mode,
    tally: counts,
    voters,
    points,
    winnerSide,
    micDrop,
    converts,
    convertIds: m.converts,
    crowdBonus,
    audienceTally: audience.total > 0 ? [audience.tally['0'] || 0, audience.tally['1'] || 0] : null,
    audienceFavorite,
    matchId: `${state.gameData.currentRound}.${idx}.results`,
    timerStart: now,
    timerDuration: RESULTS_SECONDS,
    autoAdvanceAt: now + RESULTS_SECONDS * 1000,
    autoAdvanceAction: 'NEXT_MATCHUP',
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'VERDICT_RESULTS' };
}
