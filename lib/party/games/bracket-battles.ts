import { GameState } from '../types';
import { waitingFor } from '../presence';
import { getRandomPrompts } from '../prompts';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { championTimeline, headToHeadTimeline, revealSeconds } from './reveal-timing';

// Bracket Battles: everyone answers a prompt (two players share each prompt), the answers go into a
// knockout bracket sized to the room (2, 4, 8 or 16 slots; empty slots are byes, never bot answers),
// everyone predicts the champion, then the room votes match by match until one answer is left.
//
// Answers are known by an opaque entry key (E0, E1…) everywhere the TV or a phone can see, and votes
// name a slot ('a'/'b') of the match on screen, so nobody learns who wrote what before the reveal.
// Each answer keeps the prompt it was written for and is shown with it in every round.

/** A phone sends its running tap count about twice a second; more than this in a 5 s mash is a script. */
export const MAX_TIEBREAK_TAPS = 150;
const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];

export type BracketEntry = { key: string; answer: string; prompt: string };
export type BracketMatch = {
  id: number;
  answer1: BracketEntry | null;
  answer2: BracketEntry | null;
  winnerKey: string | null;
  resolved: boolean;
  /** Round one slot with nobody against it: the entry goes straight through. */
  bye?: boolean;
  /** An author left: the other entry went through without a vote. */
  walkover?: boolean;
};

const ORACLE_POINTS = 750;
const POINTS_PER_VOTE = 100;

function shuffle<T>(array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

const seated = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const authorOf = (state: GameState, entry: BracketEntry | null | undefined): string | undefined =>
  entry ? state.gameData.authors?.[entry.key] : undefined;
const authorGone = (state: GameState, entry: BracketEntry) => {
  const pid = authorOf(state, entry);
  return !pid || !state.players[pid] || !!state.players[pid].left;
};

/** Smallest bracket that holds everyone: 4 slots for 3–4 players, 8 for 5–8, 16 for 9–16. */
export function bracketSizeFor(entries: number): number {
  if (entries <= 2) return 2;
  if (entries <= 4) return 4;
  if (entries <= 8) return 8;
  return 16;
}

/** Matches in each round, first round first: a match's round is found from its index. */
function roundOf(size: number, matchId: number): { matches: number; index: number } {
  let offset = 0;
  let count = size / 2;
  let index = 0;
  while (matchId >= offset + count && count > 1) {
    offset += count;
    count /= 2;
    index++;
  }
  return { matches: count, index };
}

export function roundLabel(size: number, matchId: number): string {
  const { matches } = roundOf(size, matchId);
  if (matches === 1) return '🏆 The Final';
  if (matches === 2) return 'Semi-Finals';
  if (matches === 4) return 'Quarter-Finals';
  return 'Round of 16';
}

/** Whether a match is the bracket's final. */
export function isFinalMatch(size: number, matchId: number): boolean {
  return roundOf(size, matchId).matches === 1;
}

/** Points for winning a match: 1,250 in the final, 750 in a semi-final, 500 before that. */
export function matchPoints(size: number, matchId: number): number {
  const { matches } = roundOf(size, matchId);
  return matches === 1 ? 1250 : matches === 2 ? 750 : 500;
}

// Players who wrote an answer in this match sit it out; everyone else votes.
function matchVoters(state: GameState, match: BracketMatch): string[] {
  const authors = [authorOf(state, match.answer1), authorOf(state, match.answer2)];
  return seated(state).filter((pid) => !authors.includes(pid));
}

/** Send the winner on to its next match (match i feeds match floor(i/2) + size/2). */
function advance(state: GameState, matchId: number, winner: BracketEntry) {
  const size = state.gameData.bracketSize;
  if (matchId >= size - 2) return; // the final
  const next = state.gameData.bracket[Math.floor(matchId / 2) + size / 2];
  if (matchId % 2 === 0) next.answer1 = winner;
  else next.answer2 = winner;
}

export const bracketBattlesLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;

    // Players are paired in this order: the two who share a prompt meet in round one.
    const pairOrder = shuffle(seated(state));
    const prompts = await getRandomPrompts('bracket-battles', Math.ceil(pairOrder.length / 2), state.settings?.packs, state);
    const playerPrompts: Record<string, string> = {};
    pairOrder.forEach((pid, i) => { playerPrompts[pid] = prompts[Math.floor(i / 2)] ?? prompts[0]; });

    state.phase = 'PROMPTING';
    const timerDuration = 60;
    state.hostData = {
      message: 'Check your devices!',
      subMessage: 'Everyone write an answer to your prompt. Two of you share each one: beat your rival!',
      timerStart: Date.now(),
      timerDuration,
      autoAdvanceAt: Date.now() + timerDuration * 1000,
      autoAdvanceAction: 'FORCE_PREDICTION',
    };

    state.gameData = {
      ...state.gameData,
      prompts,
      playerPrompts,
      pairOrder,
      answers: {}, // playerId -> answer
      predictions: {}, // playerId -> entry key
      authors: {}, // entry key -> playerId
      bracketSize: 0,
      bracket: [] as BracketMatch[],
      currentMatchId: null,
      slots: [] as string[], // entry keys of the current match, in slot order a, b
      votes: {}, // playerId -> entry key
    };

    for (const pid of pairOrder) {
      state.playerData[pid] = { phase: 'PROMPTING', prompt: playerPrompts[pid] };
    }
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_ANSWER': {
        if (state.phase !== 'PROMPTING' || !state.players[playerId]) return;
        const answer = typeof action.answer === 'string' ? action.answer.trim() : '';
        if (!answer || state.gameData.answers[playerId]) return;
        state.gameData.answers[playerId] = answer;
        state.playerData[playerId] = {
          phase: 'WAITING',
          message: 'Answer locked in! Waiting for everyone else…',
          myAnswer: answer,
          myPrompt: state.gameData.playerPrompts[playerId],
        };
        if (everyoneAnswered(state)) setupBracketAndPredictions(state);
        break;
      }

      case 'FORCE_PREDICTION': {
        if (state.phase !== 'PROMPTING') return;
        setupBracketAndPredictions(state);
        break;
      }

      case 'SUBMIT_PREDICTION': {
        if (state.phase !== 'PREDICTION' || !state.players[playerId]) return;
        const key = String(action.key ?? '');
        if (!state.gameData.authors[key]) return;
        state.gameData.predictions[playerId] = key;
        const picked = findEntry(state, key);
        state.playerData[playerId] = {
          phase: 'WAITING',
          message: 'Prediction locked in! The matches start soon.',
          predicted: picked,
          ...ownAnswer(state, playerId),
        };
        if (everyonePredicted(state)) startNextMatch(state);
        break;
      }

      case 'FORCE_MATCHUP': {
        if (state.phase !== 'PREDICTION') return;
        startNextMatch(state);
        break;
      }

      case 'SUBMIT_VOTE': {
        if (state.phase !== 'MATCHUP') return;
        const match: BracketMatch = state.gameData.bracket[state.gameData.currentMatchId];
        if (!matchVoters(state, match).includes(playerId)) return;
        const slot = SLOTS.indexOf(action.slot as Slot);
        if (slot < 0) return;
        state.gameData.votes[playerId] = state.gameData.slots[slot];
        if (state.playerData[playerId]) state.playerData[playerId].voted = SLOTS[slot];
        checkVotesDone(state);
        break;
      }

      case 'FORCE_RESOLVE_MATCH': {
        if (state.phase !== 'MATCHUP') return;
        resolveMatch(state);
        break;
      }

      case 'SUBMIT_TIEBREAKER': {
        // Phones count their own taps and send the running total about twice a second (one room
        // write per tap flooded the Pi's SD card). Keep the highest total each voter has sent.
        if (state.phase !== 'TIEBREAKER' || !state.gameData.votes[playerId]) return;
        const taps = (state.gameData.tiebreakerTaps ||= {});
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
        startNextMatch(state);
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
    switch (state.phase) {
      case 'PROMPTING':
        if (everyoneAnswered(state)) setupBracketAndPredictions(state);
        return;
      case 'PREDICTION':
        if (everyonePredicted(state)) startNextMatch(state);
        return;
      case 'MATCHUP':
      case 'TIEBREAKER': {
        const match: BracketMatch = state.gameData.bracket[state.gameData.currentMatchId];
        const [a1, a2] = [authorOf(state, match.answer1), authorOf(state, match.answer2)];
        if (playerId === a1 || playerId === a2) {
          // An author walked out mid-match: the other answer goes through.
          closeAudienceVote(state, `bracket-${match.id}`);
          walkover(state, match);
          startNextMatch(state);
        } else if (state.phase === 'MATCHUP') {
          checkVotesDone(state);
        }
        return;
      }
    }
  },
};

function everyoneAnswered(state: GameState) {
  return waitingFor(state, seated(state)).every((pid) => state.gameData.answers[pid]);
}

function everyonePredicted(state: GameState) {
  return waitingFor(state, seated(state)).every((pid) => state.gameData.predictions[pid]);
}

function checkVotesDone(state: GameState) {
  const match: BracketMatch = state.gameData.bracket[state.gameData.currentMatchId];
  if (waitingFor(state, matchVoters(state, match)).every((pid) => state.gameData.votes[pid])) resolveMatch(state);
}

function findEntry(state: GameState, key: string): BracketEntry | null {
  for (const m of state.gameData.bracket as BracketMatch[]) {
    if (m.answer1?.key === key) return m.answer1;
    if (m.answer2?.key === key) return m.answer2;
  }
  return null;
}

/** A player's own answer for their waiting screen (their own, so no secret). */
function ownAnswer(state: GameState, pid: string) {
  const myAnswer = state.gameData.answers?.[pid];
  return myAnswer ? { myAnswer, myPrompt: state.gameData.playerPrompts?.[pid] } : {};
}

function setupBracketAndPredictions(state: GameState) {
  const gd = state.gameData;
  // Only answers from players still here go in: a missing answer is out, not a "Too slow!" entry.
  const answered: string[] = gd.pairOrder.filter((pid: string) => gd.answers[pid] && state.players[pid] && !state.players[pid].left);
  if (answered.length < 2) {
    state.phase = 'FINAL_RESULTS';
    state.audienceVote = null;
    state.hostData = { message: 'Not enough answers for a bracket!' };
    for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
    return;
  }
  const size = bracketSizeFor(answered.length);

  // Round one pairs the two players who answered the same prompt. The bracket needs exactly
  // (players − size/2) full matches; everyone else gets a bye.
  const full: string[][] = [];
  const singles: string[] = [];
  for (let i = 0; i < gd.pairOrder.length; i += 2) {
    const members = [gd.pairOrder[i], gd.pairOrder[i + 1]].filter((pid) => pid && answered.includes(pid));
    if (members.length === 2) full.push(members);
    else singles.push(...members);
  }
  const needFull = answered.length - size / 2;
  shuffle(full);
  while (full.length > needFull) singles.push(...full.pop()!);
  shuffle(singles);
  while (full.length < needFull) full.push([singles.pop()!, singles.pop()!]);

  // Entry keys are handed out in a shuffled order so they say nothing about who wrote what.
  const authors: Record<string, string> = {};
  const keyOf: Record<string, string> = {};
  shuffle([...answered]).forEach((pid, i) => { authors[`E${i}`] = pid; keyOf[pid] = `E${i}`; });
  const entry = (pid: string): BracketEntry => ({ key: keyOf[pid], answer: gd.answers[pid], prompt: gd.playerPrompts[pid] });

  const bracket: BracketMatch[] = Array.from({ length: size - 1 }, (_, id) => ({ id, answer1: null, answer2: null, winnerKey: null, resolved: false }));
  gd.bracket = bracket;
  gd.bracketSize = size;
  gd.authors = authors;

  const roundOne = shuffle([...full.map((pair) => shuffle(pair)), ...singles.map((pid) => [pid])]);
  roundOne.forEach((pids, i) => {
    bracket[i].answer1 = entry(pids[0]);
    if (pids[1]) {
      bracket[i].answer2 = entry(pids[1]);
    } else {
      bracket[i].bye = true;
      bracket[i].resolved = true;
      bracket[i].winnerKey = bracket[i].answer1!.key;
      advance(state, i, bracket[i].answer1!);
    }
  });

  const entries = Object.keys(authors).map((key) => findEntry(state, key)!);
  state.phase = 'PREDICTION';
  state.hostData = {
    message: 'The Bracket is set!',
    subMessage: 'Look at your device and predict the champion!',
    bracketSize: size,
    bracket,
    entries,
    timerStart: Date.now(),
    timerDuration: 30,
    autoAdvanceAt: Date.now() + 30_000,
    autoAdvanceAction: 'FORCE_MATCHUP',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = { phase: 'PREDICTION', entries };
  }
}

function walkover(state: GameState, match: BracketMatch) {
  const gone1 = authorGone(state, match.answer1!);
  const gone2 = authorGone(state, match.answer2!);
  const winner = gone1 && !gone2 ? match.answer2! : !gone1 && gone2 ? match.answer1! : shuffle([match.answer1!, match.answer2!])[0];
  match.resolved = true;
  match.walkover = true;
  match.winnerKey = winner.key;
  advance(state, match.id, winner);
}

function startNextMatch(state: GameState) {
  const bracket: BracketMatch[] = state.gameData.bracket;
  for (;;) {
    const match = bracket.find((m) => !m.resolved && m.answer1 && m.answer2);
    if (!match) return startChampion(state);
    // A match with a departed author goes through without a vote.
    if (authorGone(state, match.answer1!) || authorGone(state, match.answer2!)) {
      walkover(state, match);
      continue;
    }
    return showMatch(state, match);
  }
}

function showMatch(state: GameState, match: BracketMatch) {
  const gd = state.gameData;
  state.phase = 'MATCHUP';
  gd.currentMatchId = match.id;
  gd.votes = {};
  gd.tiebreakerTaps = {};

  // Random sides on screen; votes name the side.
  const order = shuffle([match.answer1!, match.answer2!]);
  gd.slots = order.map((e) => e.key);
  const answers = order.map((e, i) => ({ slot: SLOTS[i], answer: e.answer, prompt: e.prompt }));
  const samePrompt = order[0].prompt === order[1].prompt ? order[0].prompt : null;
  const label = roundLabel(gd.bracketSize, match.id);

  const isFinal = isFinalMatch(gd.bracketSize, match.id);
  state.hostData = {
    message: label,
    matchId: match.id,
    isFinal,
    points: matchPoints(gd.bracketSize, match.id),
    prompt: samePrompt,
    answers,
    bracketSize: gd.bracketSize,
    bracket: gd.bracket,
    timerStart: Date.now(),
    timerDuration: 15,
    autoAdvanceAt: Date.now() + 15_000,
    autoAdvanceAction: 'FORCE_RESOLVE_MATCH',
  };

  openAudienceVote(state, {
    key: `bracket-${match.id}`,
    prompt: samePrompt || 'Which answer should go through?',
    choices: answers.map((a) => ({ id: a.slot, label: a.answer })),
  });

  const authors = [authorOf(state, match.answer1), authorOf(state, match.answer2)];
  for (const pid of state.playerOrder) {
    state.playerData[pid] = authors.includes(pid)
      ? { phase: 'WAITING', message: 'Your answer is on screen now! Let the crowd decide.', onScreen: true, ...ownAnswer(state, pid) }
      : { phase: 'MATCHUP', matchId: match.id, roundLabel: label, isFinal, prompt: samePrompt, answers, voted: null };
  }
}

function resolveMatch(state: GameState) {
  const gd = state.gameData;
  const match: BracketMatch = gd.bracket[gd.currentMatchId];
  const [k1, k2] = [match.answer1!.key, match.answer2!.key];
  const votes: Record<string, string> = gd.votes;

  let p1 = 0;
  let p2 = 0;
  for (const pid in votes) {
    if (votes[pid] === k1) p1++;
    if (votes[pid] === k2) p2++;
  }
  // The audience voted for a side; its majority counts as one extra vote.
  const audience = closeAudienceVote(state, `bracket-${match.id}`);
  const audienceByKey: Record<string, number> = { [gd.slots[0]]: audience.tally.a || 0, [gd.slots[1]]: audience.tally.b || 0 };
  const audienceWinner = audience.winner ? gd.slots[SLOTS.indexOf(audience.winner as Slot)] : null;
  const v1 = p1 + (audienceWinner === k1 ? 1 : 0);
  const v2 = p2 + (audienceWinner === k2 ? 1 : 0);
  gd.audienceTally = audience.total > 0 ? audienceByKey : null;

  if (v1 !== v2) {
    const [winner, loser] = v1 > v2 ? [match.answer1!, match.answer2!] : [match.answer2!, match.answer1!];
    return finalizeMatchWinner(state, winner, loser, v1, v2, 'votes');
  }
  // A tie both sides' voters can mash out goes to a button-mash.
  if (p1 > 0 && p2 > 0) return startTiebreaker(state, match, v1, v2);
  // A tie only the audience made (or no votes at all): only players can mash, so a mash would always
  // go to the side with player voters. The audience's margin decides instead, else a coin flip.
  const margin = (audienceByKey[k1] || 0) - (audienceByKey[k2] || 0);
  const firstWins = margin > 0 || (margin === 0 && Math.random() < 0.5);
  const [winner, loser] = firstWins ? [match.answer1!, match.answer2!] : [match.answer2!, match.answer1!];
  finalizeMatchWinner(state, winner, loser, v1, v2, margin !== 0 ? 'audience' : 'coin');
}

function startTiebreaker(state: GameState, match: BracketMatch, v1: number, v2: number) {
  const gd = state.gameData;
  state.phase = 'TIEBREAKER';
  gd.tiebreakerTaps = {};
  gd.tiebreakerVotes = { v1, v2 };
  const answers = gd.slots.map((key: string, i: number) => {
    const e = key === match.answer1!.key ? match.answer1! : match.answer2!;
    return { slot: SLOTS[i], answer: e.answer, prompt: e.prompt };
  });
  const samePrompt = answers[0].prompt === answers[1].prompt ? answers[0].prompt : null;

  state.hostData = {
    message: 'TIEBREAKER!',
    subMessage: 'Voters: mash the button on your phone for your side!',
    roundLabel: roundLabel(gd.bracketSize, match.id),
    matchId: match.id,
    prompt: samePrompt,
    answers,
    bracketSize: gd.bracketSize,
    bracket: gd.bracket,
    timerStart: Date.now(),
    timerDuration: 5,
    autoAdvanceAt: Date.now() + 5_000,
    autoAdvanceAction: 'RESOLVE_TIEBREAKER',
  };

  const authors = [authorOf(state, match.answer1), authorOf(state, match.answer2)];
  for (const pid of state.playerOrder) {
    const side = gd.slots.indexOf(gd.votes[pid]);
    state.playerData[pid] = side >= 0
      ? { phase: 'TIEBREAKER', matchId: match.id, answers, mySide: SLOTS[side] }
      : {
          phase: 'WAITING',
          message: 'Tiebreaker! The voters are mashing…',
          onScreen: authors.includes(pid),
          ...(authors.includes(pid) ? ownAnswer(state, pid) : {}),
        };
  }
}

function resolveTiebreaker(state: GameState) {
  const gd = state.gameData;
  const match: BracketMatch = gd.bracket[gd.currentMatchId];
  const taps: Record<string, number> = gd.tiebreakerTaps || {};
  const votes: Record<string, string> = gd.votes;

  let t1 = 0;
  let t2 = 0;
  for (const pid of state.playerOrder) {
    if (votes[pid] === match.answer1!.key) t1 += taps[pid] || 0;
    if (votes[pid] === match.answer2!.key) t2 += taps[pid] || 0;
  }
  const firstWins = t1 > t2 || (t1 === t2 && Math.random() < 0.5);
  const [winner, loser] = firstWins ? [match.answer1!, match.answer2!] : [match.answer2!, match.answer1!];
  finalizeMatchWinner(state, winner, loser, gd.tiebreakerVotes.v1, gd.tiebreakerVotes.v2, t1 === t2 ? 'coin' : 'mash');
}

function finalizeMatchWinner(
  state: GameState,
  winner: BracketEntry,
  loser: BracketEntry,
  v1: number,
  v2: number,
  decidedBy: 'votes' | 'mash' | 'audience' | 'coin',
) {
  const gd = state.gameData;
  const match: BracketMatch = gd.bracket[gd.currentMatchId];
  state.phase = 'MATCH_RESULT';
  match.resolved = true;
  match.winnerKey = winner.key;
  advance(state, match.id, winner);

  const points = matchPoints(gd.bracketSize, match.id);
  const winVotes = winner.key === match.answer1!.key ? v1 : v2;
  const loseVotes = loser.key === match.answer1!.key ? v1 : v2;
  const winnerAuthor = authorOf(state, winner)!;
  const loserAuthor = authorOf(state, loser)!;

  const earned = { [winnerAuthor]: points + winVotes * POINTS_PER_VOTE, [loserAuthor]: loseVotes * POINTS_PER_VOTE };
  if (state.players[winnerAuthor]) {
    state.players[winnerAuthor].score += earned[winnerAuthor];
    bumpStat(state, 'matchWins', winnerAuthor);
    bumpStat(state, 'votesReceived', winnerAuthor, winVotes);
  }
  if (state.players[loserAuthor]) {
    state.players[loserAuthor].score += earned[loserAuthor];
    bumpStat(state, 'votesReceived', loserAuthor, loseVotes);
  }

  const votes: Record<string, string> = gd.votes || {};
  // Both answers stay on screen in the order they were shown.
  const answers = gd.slots.map((key: string, i: number) => ({ slot: SLOTS[i], ...(key === winner.key ? winner : loser) }));
  // The reveal: voters' faces → the bars → the authors → the points (see reveal-timing.ts).
  const revealTimeline = headToHeadTimeline(Object.keys(votes).length);
  const seconds = revealSeconds(revealTimeline);
  const isFinal = isFinalMatch(gd.bracketSize, match.id);
  state.hostData = {
    message: 'Winner Advances!',
    roundLabel: roundLabel(gd.bracketSize, match.id),
    answers,
    prompt: answers[0].prompt === answers[1].prompt ? answers[0].prompt : null,
    matchId: match.id,
    winner,
    loser,
    winnerAuthor,
    loserAuthor,
    points,
    earned,
    isFinal,
    decidedBy,
    votes: { [winner.key]: winVotes, [loser.key]: loseVotes },
    voters: {
      [winner.key]: Object.keys(votes).filter((pid) => votes[pid] === winner.key),
      [loser.key]: Object.keys(votes).filter((pid) => votes[pid] === loser.key),
    },
    audienceTally: gd.audienceTally ?? null,
    bracketSize: gd.bracketSize,
    bracket: gd.bracket,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_MATCH',
  };

  for (const pid of state.playerOrder) {
    const myRole = pid === winnerAuthor ? 'winner' : pid === loserAuthor ? 'loser' : votes[pid] ? 'voter' : null;
    state.playerData[pid] = {
      phase: 'MATCH_RESULT',
      winner,
      loser,
      winnerAuthor,
      loserAuthor,
      isFinal,
      myRole,
      myPoints: earned[pid] ?? 0,
      myPick: votes[pid] ? (votes[pid] === winner.key ? 'won' : 'lost') : null,
    };
  }
}

/** The champion's moment: the winning answer, its author and who called it, before the final scores. */
function startChampion(state: GameState) {
  const gd = state.gameData;
  const finalMatch: BracketMatch = gd.bracket[gd.bracketSize - 2];
  const champion = [finalMatch?.answer1, finalMatch?.answer2].find((e) => e && e.key === finalMatch.winnerKey) ?? null;
  if (!champion) return endBracketGame(state);
  const championAuthor = authorOf(state, champion)!;

  const predictors = state.playerOrder.filter((pid) => gd.predictions[pid] === champion.key);
  for (const pid of predictors) {
    if (!state.players[pid]) continue;
    state.players[pid].score += ORACLE_POINTS;
    bumpStat(state, 'oracle', pid);
  }
  gd.champion = champion;
  gd.championAuthor = championAuthor;

  state.phase = 'CHAMPION';
  state.audienceVote = null;
  // Built up: a drumroll, the answer, its author, who called it, then the oracle points.
  const revealTimeline = championTimeline(predictors.length);
  const seconds = revealSeconds(revealTimeline, 9);
  state.hostData = {
    message: 'Tournament Champion!',
    champion,
    championAuthor,
    predictors,
    oraclePoints: ORACLE_POINTS,
    bracketSize: gd.bracketSize,
    bracket: gd.bracket,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'FINISH_BRACKET',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'CHAMPION',
      champion,
      championAuthor,
      isChampion: pid === championAuthor,
      predicted: Boolean(gd.predictions[pid]),
      predictedCorrectly: predictors.includes(pid),
    };
  }
}

function endBracketGame(state: GameState) {
  const gd = state.gameData;
  state.phase = 'FINAL_RESULTS';
  state.audienceVote = null;
  state.hostData = { message: 'Tournament Champion!', champion: gd.champion ?? null, championAuthor: gd.championAuthor ?? null };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
}
