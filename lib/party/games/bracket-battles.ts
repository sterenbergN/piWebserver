import { GameState } from '../types';
import { waitingFor } from '../presence';
import { isPlayerDone } from '../progress';
import { getRandomPrompts } from '../prompts';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { bracketResultTimeline, championTimeline, revealSeconds, robbedTimeline } from './reveal-timing';

// Bracket Battles: a knockout of players. The room is drawn into a bracket (4, 8 or 16 slots; empty
// slots are byes, never bots). Each round, both players of every match write a fresh answer to the
// same prompt, all matches at once, then the room votes match by match and the winner goes through.
// The final is best of three. Whoever isn't writing (knocked out, or on a bye) backs a winner in
// each match for points.
//
//   BRACKET (the tree) → PROMPTING → MATCHUP (→ TIEBREAKER) → MATCH_RESULT, per match → BRACKET …
//   … the final → ROBBED (the best answer that lost) → CHAMPION → FINAL_RESULTS
//
// Who plays whom is public, but which of the two answers is whose is a secret until the match is
// decided: the screen shows sides 'a' and 'b' in a random order, votes name a side, and the order
// (gameData.slots) never leaves the server before the result.

/** A phone sends its running tap count about twice a second; more than this in a 5 s mash is a script. */
export const MAX_TIEBREAK_TAPS = 150;
const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];

export type BracketMatch = {
  id: number;
  p1: string | null;
  p2: string | null;
  winner: string | null;
  resolved: boolean;
  /** A first-round slot with nobody against it: the player goes straight through. */
  bye?: boolean;
  /** The other player left: this one went through without a vote. */
  walkover?: boolean;
  /** Games won by p1 and p2 (the final only: best of three). */
  wins?: [number, number];
};

type DecidedBy = 'votes' | 'mash' | 'audience' | 'coin' | 'forfeit' | 'empty' | 'walkover';

/** One decided game, kept for the champion's road and the best answer that lost. */
type GameRecord = {
  matchId: number;
  prompt: string;
  winner: string;
  loser: string;
  winnerAnswer: string | null;
  loserAnswer: string | null;
  winVotes: number;
  loseVotes: number;
};

export const FINAL_GAMES = 3;
const GAMES_TO_WIN = 2;
const POINTS_PER_VOTE = 100;
export const CROWN_POINTS = 1000;
export const PICK_POINTS = 300;
export const UNDERDOG_POINTS = 200;
export const ROBBED_POINTS = 250;
const MAX_ANSWER = 80;

const DRAW_SECONDS = 6;
const TREE_SECONDS = 6;
const FIRST_WRITE_SECONDS = 60;
const WRITE_SECONDS = 45;
/** Three prompts to answer. */
const FINAL_WRITE_SECONDS = 75;
const VOTE_SECONDS = 15;
const MASH_SECONDS = 5;

function shuffle<T>(array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

const isGone = (state: GameState, pid: string | null) => !pid || !state.players[pid] || !!state.players[pid].left;
const seated = (state: GameState) => state.playerOrder.filter((pid) => !isGone(state, pid));

// ─── The bracket's shape ───────────────────────────────────────────────────────

/** Smallest bracket that holds everyone: 4 slots for 3–4 players, 8 for 5–8, 16 for 9–16. */
export function bracketSizeFor(entries: number): number {
  if (entries <= 2) return 2;
  if (entries <= 4) return 4;
  if (entries <= 8) return 8;
  return 16;
}

const roundCount = (size: number) => Math.round(Math.log2(size));

/** The ids of a round's matches. Matches are numbered round by round: 0…size/2−1 is the first. */
export function roundMatches(size: number, round: number): number[] {
  let first = 0;
  let count = size / 2;
  for (let r = 0; r < round; r++) {
    first += count;
    count /= 2;
  }
  return Array.from({ length: count }, (_, i) => first + i);
}

function roundIndex(size: number, matchId: number): number {
  let r = 0;
  while (r < roundCount(size) - 1 && !roundMatches(size, r).includes(matchId)) r++;
  return r;
}

export function roundLabel(size: number, matchId: number): string {
  const matches = roundMatches(size, roundIndex(size, matchId)).length;
  if (matches === 1) return '🏆 The Final';
  if (matches === 2) return 'Semi-Finals';
  if (matches === 4) return 'Quarter-Finals';
  return 'Round of 16';
}

/** Whether a match is the bracket's final. */
export function isFinalMatch(size: number, matchId: number): boolean {
  return matchId === size - 2;
}

/** Points for winning a match, or one game of the final: 750 from the semi-finals on, 500 before that. */
export function matchPoints(size: number, matchId: number): number {
  return roundMatches(size, roundIndex(size, matchId)).length <= 2 ? 750 : 500;
}

/**
 * First-round slots in an order that spreads what's dealt to them across the bracket (halves
 * first, then quarters), so real matches and byes mix instead of bunching up on one side.
 */
export function spreadOrder(matches: number): number[] {
  const bits = Math.round(Math.log2(matches));
  return Array.from({ length: matches }, (_, i) => {
    let out = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) out |= 1 << (bits - 1 - b);
    return out;
  });
}

/** Draw players into a bracket: exactly (players − size/2) real first-round matches, byes for the rest. */
export function drawBracket(players: string[]): BracketMatch[] {
  const size = bracketSizeFor(players.length);
  const bracket: BracketMatch[] = Array.from({ length: size - 1 }, (_, id) => ({ id, p1: null, p2: null, winner: null, resolved: false }));
  const real = players.length - size / 2;
  let next = 0;
  spreadOrder(size / 2).forEach((slot, i) => {
    const match = bracket[slot];
    match.p1 = players[next++];
    if (i < real) {
      match.p2 = players[next++];
    } else {
      match.bye = true;
      match.resolved = true;
      match.winner = match.p1;
      advance(bracket, slot, match.p1);
    }
  });
  return bracket;
}

/** Send a winner on to the next match (match i feeds match floor(i/2) + size/2). */
function advance(bracket: BracketMatch[], matchId: number, winner: string | null) {
  const size = bracket.length + 1;
  if (matchId >= size - 2) return; // the final
  const next = bracket[Math.floor(matchId / 2) + size / 2];
  if (matchId % 2 === 0) next.p1 = winner;
  else next.p2 = winner;
}

const matchesOf = (state: GameState, round: number): BracketMatch[] =>
  roundMatches(state.gameData.bracketSize, round).map((id) => state.gameData.bracket[id]);
const isLastRound = (state: GameState) => state.gameData.round === roundCount(state.gameData.bracketSize) - 1;

/** A round's name. A first round that's mostly byes is a play-in: "Round of 16" would be odd for 9 players. */
function roundName(state: GameState, round: number): string {
  const matches = matchesOf(state, round);
  const byes = matches.filter((m) => m.bye).length;
  if (byes > matches.length / 2) return 'Play-in';
  return roundLabel(state.gameData.bracketSize, matches[0].id);
}

/** What every screen of a round carries: the TV's and phones' "Round 2 of 4" come from these. */
const roundInfo = (state: GameState) => ({
  round: state.gameData.round + 1,
  totalRounds: roundCount(state.gameData.bracketSize),
  roundName: roundName(state, state.gameData.round),
});

const clock = (seconds: number, action: string) => ({
  timerStart: Date.now(),
  timerDuration: seconds,
  autoAdvanceAt: Date.now() + seconds * 1000,
  autoAdvanceAction: action,
});

/** A room saved mid-game by the version that put answers in the bracket can't be played on. */
const isOldGame = (state: GameState) => state.phase !== 'FINAL_RESULTS' && Array.isArray(state.gameData?.bracket) && typeof state.gameData.round !== 'number';

export const bracketBattlesLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const players = shuffle(seated(state));
    const bracket = drawBracket(players);
    // One prompt per match with two players in it, and three for the final.
    const prompts = await getRandomPrompts('bracket-battles', players.length - 1 + FINAL_GAMES - 1, state.settings?.packs, state);
    let drawn = 0;
    const matchPrompts: Record<number, string[]> = {};
    for (const m of bracket) {
      if (m.bye) continue;
      const count = isFinalMatch(bracket.length + 1, m.id) ? FINAL_GAMES : 1;
      matchPrompts[m.id] = Array.from({ length: count }, () => prompts[drawn++ % prompts.length]);
    }

    state.gameData = {
      ...state.gameData,
      bracket,
      bracketSize: bracket.length + 1,
      round: 0,
      matchPrompts, // match id -> its prompts (secret until written for)
      answers: {}, // match id -> player id -> answers, one per prompt
      picks: {}, // match id -> backer id -> player id
      writers: [] as string[],
      backers: [] as string[],
      currentMatchId: null,
      slots: [] as string[], // the current match's players in the order their answers are shown (a, b)
      votes: {}, // voter id -> 'a' | 'b'
      log: [] as GameRecord[],
    };
    showTree(state, 'draw');
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    if (isOldGame(state)) return endBracketGame(state);
    const gd = state.gameData;
    switch (action.type) {
      case 'START_ROUND': {
        if (state.phase !== 'BRACKET') return;
        startWriting(state);
        break;
      }

      case 'SUBMIT_ANSWER': {
        if (state.phase !== 'PROMPTING') return;
        const match = myLiveMatch(state, playerId);
        const answer = typeof action.answer === 'string' ? action.answer.trim().slice(0, MAX_ANSWER) : '';
        if (!match || !answer) return;
        const prompts: string[] = gd.matchPrompts[match.id];
        const mine: string[] = ((gd.answers[match.id] ||= {})[playerId] ||= []);
        // The phone says which prompt it answered, so a double tap can't fill the next one too.
        if (mine.length >= prompts.length || (action.index !== undefined && Number(action.index) !== mine.length)) return;
        mine.push(answer);
        writerScreen(state, playerId, match);
        checkWritingDone(state);
        break;
      }

      case 'SUBMIT_PREDICTION': {
        // Back a player in one of the round's matches. It can be changed until the round's answers are in.
        if (state.phase !== 'PROMPTING' || !gd.backers.includes(playerId)) return;
        const match = liveMatches(state).find((m) => m.id === Number(action.matchId));
        const pick = String(action.pick ?? '');
        if (!match || (pick !== match.p1 && pick !== match.p2)) return;
        (gd.picks[match.id] ||= {})[playerId] = pick;
        const pd = state.playerData[playerId];
        if (pd) pd.picks = { ...pd.picks, [match.id]: pick };
        checkWritingDone(state);
        break;
      }

      case 'FORCE_MATCHUP': {
        if (state.phase !== 'PROMPTING') return;
        playNextMatch(state);
        break;
      }

      case 'SUBMIT_VOTE': {
        if (state.phase !== 'MATCHUP' || !matchVoters(state).includes(playerId)) return;
        if (!SLOTS.includes(action.slot)) return;
        gd.votes[playerId] = action.slot;
        if (state.playerData[playerId]) state.playerData[playerId].voted = action.slot;
        checkVotesDone(state);
        break;
      }

      case 'FORCE_RESOLVE_MATCH': {
        if (state.phase !== 'MATCHUP') return;
        resolveVotes(state);
        break;
      }

      case 'SUBMIT_TIEBREAKER': {
        // Phones count their own taps and send the running total about twice a second (one room
        // write per tap flooded the Pi's SD card). Keep the highest total each voter has sent.
        if (state.phase !== 'TIEBREAKER' || !gd.votes[playerId]) return;
        const taps = (gd.tiebreakerTaps ||= {});
        const prev = taps[playerId] || 0;
        const sent = action.taps === undefined ? prev + 1 : Math.floor(Number(action.taps));
        if (!Number.isFinite(sent) || sent <= prev) return;
        taps[playerId] = Math.min(sent, MAX_TIEBREAK_TAPS);
        break;
      }

      case 'RESOLVE_TIEBREAKER': {
        if (state.phase !== 'TIEBREAKER') return;
        resolveTiebreaker(state);
        break;
      }

      case 'NEXT_MATCH': {
        if (state.phase !== 'MATCH_RESULT') return;
        playNextMatch(state);
        break;
      }

      case 'CROWN_CHAMPION': {
        if (state.phase !== 'ROBBED') return;
        startChampion(state);
        break;
      }

      case 'FINISH_BRACKET': {
        if (state.phase !== 'CHAMPION') return;
        endBracketGame(state);
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    if (isOldGame(state)) return endBracketGame(state);
    switch (state.phase) {
      case 'PROMPTING':
        // Their opponent keeps writing (the answer still gets its moment), unless that was the last match on.
        checkWritingDone(state);
        return;
      case 'MATCHUP':
      case 'TIEBREAKER': {
        const match = currentMatch(state);
        if (playerId === match.p1 || playerId === match.p2) playNextMatch(state); // a walkover
        else if (state.phase === 'MATCHUP') checkVotesDone(state);
        return;
      }
      // BRACKET: the walkover is found when the round starts. The results screens wait on nobody.
    }
  },
};

// ─── The tree ──────────────────────────────────────────────────────────────────

/** Where a player stands as the current round is about to start. */
function standing(state: GameState, pid: string) {
  const gd = state.gameData;
  const match = matchesOf(state, gd.round).find((m) => m.p1 === pid || m.p2 === pid);
  if (!match) return { status: 'out' as const };
  if (!match.resolved) return { status: 'playing' as const, rival: match.p1 === pid ? match.p2 : match.p1 };
  if (match.winner !== pid) return { status: 'out' as const };
  // Straight through (a bye, or the opponent left): who they meet next, or the two playing for it.
  const next = { status: 'bye' as const, nextRound: isLastRound(state) ? null : roundName(state, gd.round + 1) };
  if (isLastRound(state)) return next;
  const feeder = gd.bracket[match.id ^ 1] as BracketMatch;
  return { ...next, nextRivals: (feeder.resolved ? [feeder.winner] : [feeder.p1, feeder.p2]).filter(Boolean) };
}

/** The bracket tree between rounds: the draw before the first, then the winners moving on. Skippable. */
function showTree(state: GameState, stage: 'draw' | 'round') {
  const gd = state.gameData;
  state.phase = 'BRACKET';
  state.audienceVote = null;
  const name = roundName(state, gd.round);
  // The draw lands player by player, so a full bracket gets a little longer.
  const seconds = stage === 'draw' ? DRAW_SECONDS + Math.ceil(gd.bracketSize / 8) : TREE_SECONDS;
  state.hostData = {
    ...roundInfo(state),
    message: stage === 'draw' ? 'The Draw' : name,
    stage,
    bracketSize: gd.bracketSize,
    bracket: gd.bracket,
    roundNames: Array.from({ length: roundCount(gd.bracketSize) }, (_, r) => roundName(state, r)),
    // The matches just decided: their winners walk to their new slots.
    fresh: stage === 'draw' ? [] : roundMatches(gd.bracketSize, gd.round - 1),
    // No timerStart: a countdown would tick and buzz over a screen nobody has to answer.
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'START_ROUND',
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'BRACKET', roundName: name, ...standing(state, pid) };
}

// ─── Writing and backing ───────────────────────────────────────────────────────

/** The round's matches still to be decided. */
const liveMatches = (state: GameState) => matchesOf(state, state.gameData.round).filter((m) => !m.resolved);
const myLiveMatch = (state: GameState, pid: string) => liveMatches(state).find((m) => m.p1 === pid || m.p2 === pid);

function startWriting(state: GameState) {
  const gd = state.gameData;
  // Someone who left before the round began: their opponent goes through.
  for (const m of liveMatches(state)) {
    if (isGone(state, m.p1) || isGone(state, m.p2)) {
      m.walkover = true;
      finishMatch(state, m, isGone(state, m.p1) ? m.p2 : m.p1);
    }
  }
  const live = liveMatches(state);
  if (!live.length) return endRound(state);

  const isFinal = isLastRound(state);
  gd.writers = live.flatMap((m) => [m.p1!, m.p2!]);
  gd.backers = seated(state).filter((pid) => !gd.writers.includes(pid));
  state.phase = 'PROMPTING';
  const name = roundName(state, gd.round);
  state.hostData = {
    ...roundInfo(state),
    message: name,
    subMessage: isFinal
      ? 'Three prompts each. First to win two takes the crown.'
      : `${live.length === 1 ? 'Two rivals, one prompt.' : 'Each pair has the same prompt.'} Write the answer that sends you through!`,
    isFinal,
    matches: live.map((m) => ({ id: m.id, p1: m.p1, p2: m.p2 })),
    backers: gd.backers,
    ...(isFinal ? { road: Object.fromEntries(gd.writers.map((pid: string) => [pid, roadOf(state, pid)])) } : {}),
    ...clock(isFinal ? FINAL_WRITE_SECONDS : gd.round === 0 ? FIRST_WRITE_SECONDS : WRITE_SECONDS, 'FORCE_MATCHUP'),
  };

  for (const m of live) for (const pid of [m.p1!, m.p2!]) writerScreen(state, pid, m);
  for (const pid of state.playerOrder) {
    if (gd.writers.includes(pid)) continue;
    state.playerData[pid] = {
      phase: 'BACKING',
      ...standing(state, pid),
      roundName: name,
      isFinal,
      // The prompt helps them judge who'll be good at it. The final's three stay a surprise.
      matches: live.map((m) => ({ id: m.id, p1: m.p1, p2: m.p2, prompt: isFinal ? null : gd.matchPrompts[m.id][0] })),
      picks: {},
    };
  }
}

/** A writer's phone: the next prompt to answer, or what they sent once they're done. */
function writerScreen(state: GameState, pid: string, match: BracketMatch) {
  const gd = state.gameData;
  const prompts: string[] = gd.matchPrompts[match.id];
  const mine: string[] = gd.answers[match.id]?.[pid] || [];
  const rival = match.p1 === pid ? match.p2 : match.p1;
  const isFinal = prompts.length > 1;
  state.playerData[pid] = mine.length < prompts.length
    ? { phase: 'PROMPTING', prompt: prompts[mine.length], index: mine.length, total: prompts.length, rival, isFinal, roundName: roundName(state, gd.round) }
    : { phase: 'WAITING', written: mine.map((answer, i) => ({ prompt: prompts[i], answer })), rival, isFinal };
}

/** Everyone still here has written, or backed someone in every match. */
function checkWritingDone(state: GameState) {
  const live = liveMatches(state);
  const nobodyLeftToMeet = live.every((m) => isGone(state, m.p1) || isGone(state, m.p2));
  if (nobodyLeftToMeet || waitingFor(state, seated(state)).every((pid) => isPlayerDone(state, pid))) playNextMatch(state);
}

// ─── Matches ───────────────────────────────────────────────────────────────────

const currentMatch = (state: GameState): BracketMatch => state.gameData.bracket[state.gameData.currentMatchId];
const gameNumber = (match: BracketMatch) => (match.wins ? match.wins[0] + match.wins[1] : 0);

/** Everyone but the two whose answers are up. */
function matchVoters(state: GameState): string[] {
  const match = currentMatch(state);
  return seated(state).filter((pid) => pid !== match.p1 && pid !== match.p2);
}

function playNextMatch(state: GameState) {
  const gd = state.gameData;
  state.audienceVote = null;
  const match = liveMatches(state)[0];
  if (!match) return endRound(state);
  const [p1, p2] = [match.p1!, match.p2!];
  gd.currentMatchId = match.id;
  gd.votes = {};
  gd.tiebreakerTaps = {};
  gd.audienceTally = null;
  gd.slots = shuffle([p1, p2]);

  const [gone1, gone2] = [isGone(state, p1), isGone(state, p2)];
  if (gone1 && gone2) {
    // Nobody left in it: one of the two holds the place, and the next opponent walks over.
    match.walkover = true;
    finishMatch(state, match, p1);
    return playNextMatch(state);
  }
  if (gone1 || gone2) return showResult(state, gone1 ? p2 : p1, [0, 0], 'walkover');

  const [a1, a2] = [answerOf(state, p1), answerOf(state, p2)];
  if (a1 && a2) return showMatch(state, match);
  // Somebody didn't answer: the other goes through. Neither did: a coin decides, in front of everyone.
  if (a1 || a2) return showResult(state, a1 ? p1 : p2, [0, 0], 'forfeit');
  showResult(state, Math.random() < 0.5 ? p1 : p2, [0, 0], 'empty');
}

/** A player's answer in the current match's current game. */
function answerOf(state: GameState, pid: string): string | null {
  const match = currentMatch(state);
  return state.gameData.answers[match.id]?.[pid]?.[gameNumber(match)] ?? null;
}

const promptNow = (state: GameState): string => {
  const match = currentMatch(state);
  return state.gameData.matchPrompts[match.id][gameNumber(match)];
};

/** What the TV shows of the match itself: who's playing, which match of the round, the final's score. */
function matchInfo(state: GameState, match: BracketMatch) {
  const gd = state.gameData;
  const played = matchesOf(state, gd.round).filter((m) => !m.bye);
  return {
    ...roundInfo(state),
    matchId: match.id,
    matchNumber: played.indexOf(match) + 1,
    matchTotal: played.length,
    isFinal: isFinalMatch(gd.bracketSize, match.id),
    players: [match.p1, match.p2],
    points: matchPoints(gd.bracketSize, match.id),
    prompt: promptNow(state),
  };
}

const shownAnswers = (state: GameState) => state.gameData.slots.map((pid: string, i: number) => ({ slot: SLOTS[i], answer: answerOf(state, pid) }));

function showMatch(state: GameState, match: BracketMatch) {
  const gd = state.gameData;
  state.phase = 'MATCHUP';
  const info = matchInfo(state, match);
  const answers = shownAnswers(state);
  const game = info.isFinal ? { game: gameNumber(match) + 1, wins: match.wins ?? [0, 0] } : {};

  state.hostData = { ...info, ...game, message: info.roundName, answers, ...clock(VOTE_SECONDS, 'FORCE_RESOLVE_MATCH') };
  openAudienceVote(state, {
    key: pollKey(match),
    prompt: info.prompt,
    choices: answers.map((a: { slot: Slot; answer: string }) => ({ id: a.slot, label: a.answer })),
  });

  for (const pid of state.playerOrder) {
    const slot = gd.slots.indexOf(pid);
    state.playerData[pid] = {
      phase: slot >= 0 ? 'WAITING' : 'MATCHUP',
      matchId: match.id,
      game: gameNumber(match),
      roundName: info.roundName,
      isFinal: info.isFinal,
      players: info.players,
      prompt: info.prompt,
      answers,
      ...(slot >= 0 ? { onScreen: true, mySlot: SLOTS[slot] } : { voted: null }),
    };
  }
}

const pollKey = (match: BracketMatch) => `bracket-${match.id}-${gameNumber(match)}`;

function checkVotesDone(state: GameState) {
  if (waitingFor(state, matchVoters(state)).every((pid) => state.gameData.votes[pid])) resolveVotes(state);
}

function resolveVotes(state: GameState) {
  const gd = state.gameData;
  const votes = Object.values(gd.votes as Record<string, Slot>);
  const cast = SLOTS.map((s) => votes.filter((v) => v === s).length);
  // The audience's majority counts as one extra vote.
  const audience = closeAudienceVote(state, pollKey(currentMatch(state)));
  gd.audienceTally = audience.total > 0 ? { a: audience.tally.a || 0, b: audience.tally.b || 0 } : null;
  const total = SLOTS.map((s, i) => cast[i] + (audience.winner === s ? 1 : 0)) as [number, number];

  if (total[0] !== total[1]) return showResult(state, gd.slots[total[0] > total[1] ? 0 : 1], total, 'votes');
  // A tie both sides' voters can mash out goes to a button-mash.
  if (cast[0] > 0 && cast[1] > 0) return startTiebreaker(state, total);
  // A tie only the audience made (or no votes at all): only players can mash, so a mash would always
  // go to the side with player voters. The audience's margin decides instead, else a coin flip.
  const margin = (audience.tally.a || 0) - (audience.tally.b || 0);
  const winner = gd.slots[margin > 0 || (margin === 0 && Math.random() < 0.5) ? 0 : 1];
  showResult(state, winner, total, margin !== 0 ? 'audience' : 'coin');
}

function startTiebreaker(state: GameState, votes: [number, number]) {
  const gd = state.gameData;
  const match = currentMatch(state);
  state.phase = 'TIEBREAKER';
  gd.tiebreakerTaps = {};
  gd.tiebreakerVotes = votes;
  const info = matchInfo(state, match);
  const answers = shownAnswers(state);
  state.hostData = {
    ...info,
    ...(info.isFinal ? { game: gameNumber(match) + 1, wins: match.wins ?? [0, 0] } : {}),
    message: 'TIEBREAKER!',
    subMessage: 'Voters: mash the button on your phone for your side!',
    answers,
    ...clock(MASH_SECONDS, 'RESOLVE_TIEBREAKER'),
  };
  for (const pid of state.playerOrder) {
    const mySide: Slot | undefined = gd.votes[pid];
    const slot = gd.slots.indexOf(pid);
    state.playerData[pid] = mySide
      ? { phase: 'TIEBREAKER', matchId: match.id, game: gameNumber(match), answers, mySide }
      : { phase: 'WAITING', mashing: true, answers, prompt: info.prompt, ...(slot >= 0 ? { onScreen: true, mySlot: SLOTS[slot] } : {}) };
  }
}

function resolveTiebreaker(state: GameState) {
  const gd = state.gameData;
  const taps = SLOTS.map((s) => Object.entries(gd.votes as Record<string, Slot>).reduce((sum, [pid, v]) => sum + (v === s ? gd.tiebreakerTaps?.[pid] || 0 : 0), 0));
  const winner = gd.slots[taps[0] > taps[1] || (taps[0] === taps[1] && Math.random() < 0.5) ? 0 : 1];
  showResult(state, winner, gd.tiebreakerVotes, taps[0] === taps[1] ? 'coin' : 'mash');
}

/** Decide a match (or one game of the final) and pay the backers who called it. */
function finishMatch(state: GameState, match: BracketMatch, winner: string | null) {
  match.resolved = true;
  match.winner = winner;
  advance(state.gameData.bracket, match.id, winner);
}

/** Who backed whom in a decided match, and what a right call pays: more when few saw it coming. */
function payBackers(state: GameState, match: BracketMatch) {
  const picks = Object.entries((state.gameData.picks[match.id] || {}) as Record<string, string>).filter(([pid]) => !isGone(state, pid));
  const right = picks.filter(([, pick]) => pick === match.winner).map(([pid]) => pid);
  const wrong = picks.filter(([, pick]) => pick !== match.winner).map(([pid]) => pid);
  const underdog = right.length > 0 && picks.length >= 3 && right.length * 3 <= picks.length;
  const points = PICK_POINTS + (underdog ? UNDERDOG_POINTS : 0);
  for (const pid of right) {
    state.players[pid].score += points;
    bumpStat(state, 'oracle', pid);
  }
  return { right, wrong, underdog, points };
}

/** Show who won, whose answer was whose, the points, and who backed the winner. `total` is by side. */
function showResult(state: GameState, winner: string, total: [number, number], decidedBy: DecidedBy) {
  const gd = state.gameData;
  const match = currentMatch(state);
  const info = matchInfo(state, match);
  const loser = winner === match.p1 ? match.p2! : match.p1!;
  const [winSide, loseSide] = gd.slots[0] === winner ? [0, 1] : [1, 0];
  const answers = shownAnswers(state).map((a: { slot: Slot; answer: string | null }, i: number) => ({ ...a, author: gd.slots[i] }));
  const game = gameNumber(match) + 1;

  // Winning without writing anything takes you through, but it isn't worth points.
  const wrote = Boolean(answers[winSide].answer);
  const earned = {
    [winner]: (wrote ? info.points : 0) + total[winSide] * POINTS_PER_VOTE,
    [loser]: total[loseSide] * POINTS_PER_VOTE,
  };
  for (const [pid, votes] of [[winner, total[winSide]], [loser, total[loseSide]]] as const) {
    if (!state.players[pid]) continue;
    state.players[pid].score += earned[pid];
    bumpStat(state, 'votesReceived', pid, votes);
  }
  (gd.log as GameRecord[]).push({
    matchId: match.id, prompt: info.prompt, winner, loser,
    winnerAnswer: answers[winSide].answer, loserAnswer: answers[loseSide].answer,
    winVotes: total[winSide], loseVotes: total[loseSide],
  });

  if (info.isFinal) {
    match.wins = [...(match.wins ?? [0, 0])] as [number, number];
    match.wins[winner === match.p1 ? 0 : 1]++;
  }
  // Someone who left can't play the rest of a final.
  const over = !info.isFinal || decidedBy === 'walkover' || Math.max(...match.wins!) >= GAMES_TO_WIN;
  let backing: ReturnType<typeof payBackers> | null = null;
  if (over) {
    if (decidedBy === 'walkover') match.walkover = true;
    finishMatch(state, match, winner);
    bumpStat(state, 'matchWins', winner);
    backing = payBackers(state, match);
  }
  const backed = backing && backing.right.length + backing.wrong.length > 0 ? backing : null;

  const votes = gd.votes as Record<string, Slot>;
  const voters = decidedBy === 'walkover' ? [] : Object.keys(votes);
  const voted = !['walkover', 'forfeit', 'empty'].includes(decidedBy);
  const revealTimeline = bracketResultTimeline(voted ? voters.length : null, Boolean(backed));
  state.phase = 'MATCH_RESULT';
  state.hostData = {
    ...info,
    ...(info.isFinal ? { game, wins: match.wins } : {}),
    message: over ? 'Winner advances!' : `Game ${game}`,
    answers,
    winner: answers[winSide],
    loser: answers[loseSide],
    winnerAuthor: winner,
    loserAuthor: loser,
    matchOver: over,
    earned,
    decidedBy,
    votes: { a: total[0], b: total[1] },
    voters: { a: voters.filter((pid) => votes[pid] === 'a'), b: voters.filter((pid) => votes[pid] === 'b') },
    audienceTally: decidedBy === 'walkover' ? null : gd.audienceTally ?? null,
    backing: backed,
    revealTimeline,
    ...clock(revealSeconds(revealTimeline), 'NEXT_MATCH'),
  };

  for (const pid of state.playerOrder) {
    const vote = voters.includes(pid) ? votes[pid] : null;
    const pick: string | undefined = over ? gd.picks[match.id]?.[pid] : undefined;
    state.playerData[pid] = {
      phase: 'MATCH_RESULT',
      matchId: match.id,
      game,
      myRole: pid === winner ? 'winner' : pid === loser ? 'loser' : vote ? 'voter' : null,
      myPoints: earned[pid] ?? 0,
      myVote: vote ? (vote === answers[winSide].slot ? 'won' : 'lost') : null,
      myPick: pick ? { player: pick, won: pick === winner, points: pick === winner ? backing!.points : 0 } : null,
    };
  }
}

function endRound(state: GameState) {
  if (isLastRound(state)) return startRobbed(state);
  state.gameData.round += 1;
  showTree(state, 'round');
}

// ─── The finale ────────────────────────────────────────────────────────────────

const finalWinner = (state: GameState): string | null => {
  const winner = (state.gameData.bracket as BracketMatch[])[state.gameData.bracketSize - 2].winner;
  return winner && state.players[winner] ? winner : null;
};

/** The answers a player won with, in order: their road through the bracket. */
const roadOf = (state: GameState, pid: string) =>
  (state.gameData.log as GameRecord[]).filter((g) => g.winner === pid && g.winnerAnswer).map((g) => ({ matchId: g.matchId, prompt: g.prompt, answer: g.winnerAnswer! }));

/** The best answer that lost: the biggest share of a vote, then the most votes. Never the champion's. */
export function bestLoser(log: GameRecord[], allowed: (pid: string) => boolean): GameRecord | null {
  const share = (g: GameRecord) => g.loseVotes / (g.winVotes + g.loseVotes);
  return log
    .filter((g) => g.loserAnswer && g.loseVotes > 0 && allowed(g.loser))
    .sort((x, y) => share(y) - share(x) || y.loseVotes - x.loseVotes)[0] ?? null;
}

/** The losers' moment, before the crown: the best answer that got knocked out. */
function startRobbed(state: GameState) {
  const champion = finalWinner(state);
  const robbed = bestLoser(state.gameData.log, (pid) => pid !== champion && !isGone(state, pid));
  if (!robbed) return startChampion(state);

  state.players[robbed.loser].score += ROBBED_POINTS;
  bumpStat(state, 'robbed', robbed.loser);
  state.phase = 'ROBBED';
  state.audienceVote = null;
  const revealTimeline = robbedTimeline();
  state.hostData = {
    message: 'Robbed!',
    prompt: robbed.prompt,
    answer: robbed.loserAnswer,
    author: robbed.loser,
    beatenBy: robbed.winner,
    roundName: roundName(state, roundIndex(state.gameData.bracketSize, robbed.matchId)),
    votes: robbed.loseVotes,
    totalVotes: robbed.winVotes + robbed.loseVotes,
    points: ROBBED_POINTS,
    revealTimeline,
    ...clock(revealSeconds(revealTimeline), 'CROWN_CHAMPION'),
  };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'ROBBED', mine: pid === robbed.loser };
}

/** The champion's moment: their name, the answers that got them there, and the crown's points. */
function startChampion(state: GameState) {
  const gd = state.gameData;
  const champion = finalWinner(state);
  if (!champion) return endBracketGame(state);
  state.players[champion].score += CROWN_POINTS;
  gd.champion = champion;

  const road = roadOf(state, champion).map((step) => ({ ...step, roundName: roundName(state, roundIndex(gd.bracketSize, step.matchId)) }));
  const calls = (gd.stats?.oracle || {}) as Record<string, number>;
  const most = Math.max(0, ...seated(state).map((pid) => calls[pid] || 0));
  const topPickers = most > 0 ? seated(state).filter((pid) => calls[pid] === most) : [];

  state.phase = 'CHAMPION';
  state.audienceVote = null;
  const revealTimeline = championTimeline(road.length);
  state.hostData = {
    message: 'Tournament Champion!',
    championAuthor: champion,
    road,
    crownPoints: CROWN_POINTS,
    topPickers,
    topPicks: most,
    revealTimeline,
    ...clock(revealSeconds(revealTimeline, 9), 'FINISH_BRACKET'),
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'CHAMPION', isChampion: pid === champion, myPicks: calls[pid] || 0, topPicker: topPickers.includes(pid) };
  }
}

function endBracketGame(state: GameState) {
  state.phase = 'FINAL_RESULTS';
  state.audienceVote = null;
  state.hostData = { message: 'Tournament Champion!', championAuthor: state.gameData?.champion ?? null };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
