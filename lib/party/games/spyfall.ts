import { GameState } from '../types';
import { isPresent, waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { getGameContent, markSeen, seenBefore, type SpyfallLocation } from '../prompts';

// Out of Place (its id is still "spyfall"): everyone knows the secret place and has a role there,
// except the Spy. Players question each other out loud; whoever asks taps who they're asking, so
// the TV can show the trail and who's up next. Anyone may accuse someone by name, once per round;
// it passes only if (nearly) everyone else agrees. A caught Spy gets one last guess at the
// place. When the clock runs out, everyone takes a turn accusing until one passes.

const TOTAL_ROUNDS = 3;
/** Long enough for everyone to ask a few questions. Two minutes rushed it. */
export const DISCUSSION_TIME = 8 * 60;
/** No accusations in the first minute: an instant accusation is a coin flip that favours the Spy. */
export const ACCUSE_LOCK_SECONDS = 60;
export const ACCUSATION_VOTE_TIME = 20;
/** A player's turn to accuse once time has run out. */
export const ACCUSE_TURN_TIME = 20;
/** A caught Spy's last chance to name the place. */
export const LAST_CHANCE_TIME = 15;
const RESULTS_TIME = 14;
/** From this many players an accusation passes with one dissenter (one stubborn friend can't save the Spy). */
export const LENIENT_FROM_PLAYERS = 7;
/** Places on the board for one game, if the chosen packs have that many: a bigger board makes the Spy work harder. 24 fit the TV. */
export const LOCATIONS_PER_GAME = 24;
/** Questions the TV's trail shows. */
export const TRAIL_SHOWN = 8;
/** The room's memory of secret locations (the board itself is remembered as spyfallLocations). */
const SECRET_LIST = 'spyfallSecret';

/** Points (also in guides.ts). */
export const POINTS = {
  /** Each detective when the Spy is caught (or guesses wrong). */
  detectiveWin: 800,
  /** The player whose accusation caught the Spy. */
  accuserBonus: 250,
  /** The Spy for escaping, or for naming the place. */
  spyWin: 1200,
  /** A caught Spy who names the place on their last chance (detectives' points are halved). */
  spyLastChance: 400,
  /** Consolation when the Spy wins: each detective who accused the Spy or agreed to accuse them. */
  consolation: 250,
};

const SAMPLE_QUESTIONS = [
  'What are you wearing right now at this place?',
  'How long do people usually stay here?',
  'What is the loudest sound you hear around us?',
  'Did you need special training to be here?',
  'Would you bring a child to this place?',
  'What is the worst part about working or visiting here?',
  'Is it hot, cold, or cramped where we are?',
];

type Accusation = { accuserId: string; accusedId: string; votes: Record<string, boolean>; final: boolean };

/** One question: who asked whom. */
type Question = { from: string; to: string };

const inGame = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const placeList = (state: GameState) => (state.gameData.locations as SpyfallLocation[]).map((l) => ({ name: l.name, emoji: l.emoji }));

export const spyfallLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const locations = await getGameContent('spyfallLocations', LOCATIONS_PER_GAME, state.settings?.packs, state);
    state.gameData = {
      round: 0,
      totalRounds: TOTAL_ROUNDS,
      locations,
      usedLocations: [] as string[],
      spyHistory: [] as string[],
      location: '',
      locationEmoji: '',
      spyId: '',
      roles: {} as Record<string, string>,
    };
    startSpyfallRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    const g = state.gameData;
    switch (action.type) {
      // One tap per question: the asker says who they're asking, and that player asks next. The
      // clock never waits for it, so a forgotten tap costs nothing but the trail.
      case 'SUBMIT_QUESTION': {
        if (state.phase !== 'DISCUSSION' || !inGame(state).includes(playerId)) return;
        const askedId = String(action.askedId || '');
        const last = questionsOf(state).at(-1);
        if (playerId === g.askerId) ask(state, askedId);
        // Tapped the wrong name: whoever asked last can change it until the next question.
        else if (last && playerId === last.from && last.to === g.askerId && action.change === true) changeQuestion(state, askedId);
        // The asker's phone has dropped off: whoever they asked out loud can say so.
        else if (askedId === playerId && state.players[g.askerId]?.connected === false) ask(state, askedId);
        break;
      }

      // The TV or the VIP passes the question on for someone whose phone is asleep.
      case 'PASS_QUESTION':
        if (state.phase !== 'DISCUSSION' || playerId !== state.hostId) return;
        ask(state, String(action.askedId || ''));
        break;

      case 'SUBMIT_ACCUSATION': {
        const accusedId = String(action.accusedId || '');
        if (!inGame(state).includes(playerId) || !inGame(state).includes(accusedId) || accusedId === playerId) return;
        if (state.phase === 'DISCUSSION') {
          if (Date.now() < g.accuseOpensAt) return;
          if ((g.accusers as string[]).includes(playerId)) return;
          g.accusers.push(playerId);
          g.discussionLeftMs = Math.max(0, g.discussionEndsAt - Date.now());
          startAccusation(state, playerId, accusedId, false);
        } else if (state.phase === 'ACCUSE_TURN') {
          if (playerId !== g.finalQueue[g.finalIndex]) return;
          startAccusation(state, playerId, accusedId, true);
        }
        break;
      }

      case 'SUBMIT_ACCUSATION_VOTE': {
        if (state.phase !== 'ACCUSATION') return;
        const acc: Accusation = g.accusation;
        if (playerId === acc.accusedId || !inGame(state).includes(playerId) || playerId in acc.votes) return;
        acc.votes[playerId] = action.agree === true;
        state.playerData[playerId] = { ...state.playerData[playerId], hasVoted: true };
        if (action.agree === true && playerId !== g.spyId && acc.accusedId === g.spyId) peg(state, playerId);
        checkAccusation(state, false);
        break;
      }

      case 'FORCE_ACCUSATION_RESULT':
        if (state.phase !== 'ACCUSATION') return;
        checkAccusation(state, true);
        break;

      case 'DISCUSSION_TIME_UP':
      case 'CALL_VOTE': // older rooms scheduled this at the end of the clock
        if (state.phase !== 'DISCUSSION' || playerId !== state.hostId) return;
        startFinalAccusations(state);
        break;

      case 'SKIP_ACCUSE_TURN':
        if (state.phase !== 'ACCUSE_TURN') return;
        nextAccuseTurn(state);
        break;

      case 'SPY_GUESS_LOCATION': {
        // The Spy may give themselves up and guess any time except during an accusation vote.
        if (!['DISCUSSION', 'ACCUSE_TURN', 'SPY_LAST_CHANCE'].includes(state.phase)) return;
        if (playerId !== g.spyId) return;
        const guess = typeof action.location === 'string' ? action.location.trim() : '';
        if (!(g.locations as SpyfallLocation[]).some((l) => l.name === guess)) return;
        g.spyGuess = guess;
        if (state.phase === 'SPY_LAST_CHANCE') resolveSpyfallRound(state, guess === g.location ? 'CAUGHT_BUT_GUESSED' : 'SPY_CAUGHT');
        else resolveSpyfallRound(state, guess === g.location ? 'SPY_GUESSED_RIGHT' : 'SPY_GUESSED_WRONG');
        break;
      }

      case 'FORCE_LAST_CHANCE':
        if (state.phase !== 'SPY_LAST_CHANCE') return;
        resolveSpyfallRound(state, 'SPY_CAUGHT');
        break;

      case 'NEXT_SPYFALL_ROUND': {
        if (state.phase !== 'RESULTS') return;
        if (g.round >= g.totalRounds) {
          state.phase = 'FINAL_RESULTS';
          state.hostData = { message: 'Mission Complete!' };
          for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
        } else {
          startSpyfallRound(state);
        }
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    const g = state.gameData;
    if (!['DISCUSSION', 'ACCUSATION', 'ACCUSE_TURN', 'SPY_LAST_CHANCE'].includes(state.phase)) return;
    if (playerId === g.askerId) g.askerId = nextUnasked(state);
    if (playerId === g.spyId) {
      // Already caught: the detectives keep their win. Otherwise there's no round left to play.
      if (state.phase === 'SPY_LAST_CHANCE') resolveSpyfallRound(state, 'SPY_CAUGHT');
      else resolveSpyfallRound(state, 'SPY_FLED');
      return;
    }
    if (state.phase === 'DISCUSSION') {
      state.hostData = { ...state.hostData, ...questionView(state) };
    } else if (state.phase === 'ACCUSATION') {
      const acc: Accusation = g.accusation;
      if (playerId === acc.accusedId) {
        // Nobody left to convict: back to where the accusation came from.
        afterFailedAccusation(state, { ...acc, votes: {} }, true);
        return;
      }
      delete acc.votes[playerId];
      checkAccusation(state, false);
    } else if (state.phase === 'ACCUSE_TURN') {
      if (playerId === g.finalQueue[g.finalIndex]) nextAccuseTurn(state);
    }
  },
};

// ─── The question trail ────────────────────────────────────────────────────────

/** Who the asker may ask: anyone but whoever just asked them (unless that leaves only one choice). */
function askable(state: GameState, askerId: string, askedBy: string | undefined): string[] {
  const others = inGame(state).filter((pid) => pid !== askerId);
  return others.length > 2 ? others.filter((pid) => pid !== askedBy) : others;
}

/** Who asked the current asker, if that was the last question. */
function askedBy(state: GameState): string | undefined {
  const g = state.gameData;
  const last = questionsOf(state).at(-1);
  return last?.to === g.askerId ? last?.from : undefined;
}

function ask(state: GameState, askedId: string) {
  const g = state.gameData;
  if (!askable(state, g.askerId, askedBy(state)).includes(askedId)) return;
  g.questions.push({ from: g.askerId, to: askedId });
  bumpStat(state, 'asked', askedId);
  g.askerId = askedId;
  state.hostData = { ...state.hostData, ...questionView(state) };
}

function changeQuestion(state: GameState, askedId: string) {
  const g = state.gameData;
  const wrong: Question = g.questions[g.questions.length - 1];
  const before: Question | undefined = g.questions[g.questions.length - 2];
  if (askedId === wrong.to || !askable(state, wrong.from, before?.to === wrong.from ? before.from : undefined).includes(askedId)) return;
  bumpStat(state, 'asked', wrong.to, -1);
  g.questions.pop();
  g.askerId = wrong.from;
  ask(state, askedId);
}

/** The round's questions so far (a room saved before there was a trail has none). */
const questionsOf = (state: GameState): Question[] => (state.gameData.questions ||= []);

/** Who takes over when the asker leaves: someone not asked yet, if there is anyone. */
function nextUnasked(state: GameState): string {
  const here = inGame(state);
  const asked = new Set(questionsOf(state).map((q) => q.to));
  return here.find((pid) => !asked.has(pid)) || here[0] || '';
}

/**
 * The trail as everyone sees it. All of it is public (it happens out loud), and none of it
 * depends on who the Spy is.
 */
function questionView(state: GameState) {
  const g = state.gameData;
  const questions = questionsOf(state);
  const asked = new Set(questions.map((q) => q.to));
  const last = questions[questions.length - 1];
  return {
    askerId: g.askerId,
    /** Who the asker can tap. */
    askable: askable(state, g.askerId, askedBy(state)),
    trail: questions.slice(-TRAIL_SHOWN),
    questionCount: questions.length,
    notAsked: inGame(state).filter((pid) => !asked.has(pid)),
    /** Who the last asker can switch to, if they tapped the wrong name. */
    changeable: last && last.to === g.askerId
      ? askable(state, last.from, questions[questions.length - 2]?.to === last.from ? questions[questions.length - 2].from : undefined).filter((pid) => pid !== last.to)
      : [],
  };
}

function peg(state: GameState, pid: string) {
  const list: string[] = (state.gameData.pegged ||= []);
  if (!list.includes(pid)) list.push(pid);
}

/** Who picks the spy: someone who hasn't been the Spy this game, never the same Spy twice running if avoidable. */
function pickSpy(state: GameState, activeOrder: string[]): string {
  const reachable = waitingFor(state, activeOrder);
  const history: string[] = state.gameData.spyHistory || [];
  const previous = history[history.length - 1];
  const fresh = reachable.filter((pid) => !history.includes(pid));
  const notPrevious = reachable.filter((pid) => pid !== previous);
  const pool = fresh.length ? fresh : notPrevious.length ? notPrevious : reachable;
  return pool[Math.floor(Math.random() * pool.length)] || activeOrder[0];
}

function startSpyfallRound(state: GameState) {
  const g = state.gameData;
  g.round++;
  g.spyGuess = null;
  g.accusers = [];
  g.accusation = null;
  g.pegged = [];
  g.lastAccusation = null;
  g.questions = [] as Question[];

  const locations: SpyfallLocation[] = g.locations;
  const available = locations.filter((l) => !g.usedLocations.includes(l.name));
  // The secret place is one this party hasn't had yet, in this game or an earlier one, while any are left.
  const fresh = available.filter((l) => !seenBefore(state, SECRET_LIST, l));
  const pool = fresh.length ? fresh : available.length ? available : locations;
  const loc = pool[Math.floor(Math.random() * pool.length)];
  g.usedLocations.push(loc.name);
  markSeen(state, SECRET_LIST, [loc]);
  g.location = loc.name;
  g.locationEmoji = loc.emoji;

  const activeOrder = inGame(state);
  const spyId = pickSpy(state, activeOrder);
  g.spyId = spyId;
  (g.spyHistory ||= []).push(spyId);

  const shuffledRoles = [...loc.roles].sort(() => Math.random() - 0.5);
  const roles: Record<string, string> = {};
  let rIdx = 0;
  for (const pid of state.playerOrder) {
    if (pid === spyId) {
      roles[pid] = 'THE SPY';
    } else {
      roles[pid] = shuffledRoles[rIdx % shuffledRoles.length];
      rIdx++;
    }
  }
  g.roles = roles;

  const now = Date.now();
  g.roundStartedAt = now;
  g.accuseOpensAt = now + ACCUSE_LOCK_SECONDS * 1000;
  g.discussionEndsAt = now + DISCUSSION_TIME * 1000;
  g.firstAsker = activeOrder[Math.floor(Math.random() * activeOrder.length)];
  g.askerId = g.firstAsker;
  g.samplePrompt = SAMPLE_QUESTIONS[Math.floor(Math.random() * SAMPLE_QUESTIONS.length)];

  for (const pid of state.playerOrder) {
    const isSpy = pid === spyId;
    state.playerData[pid] = {
      phase: 'DISCUSSION',
      isSpy,
      location: isSpy ? null : loc.name,
      locationEmoji: isSpy ? null : loc.emoji,
      role: roles[pid],
      locations: placeList(state),
    };
  }
  showDiscussion(state);
}

/** The discussion screen, fresh or resumed after a failed accusation (the clock carries on where it stopped). */
function showDiscussion(state: GameState) {
  const g = state.gameData;
  state.phase = 'DISCUSSION';
  state.hostData = {
    round: g.round,
    totalRounds: g.totalRounds,
    message: 'Interrogate Each Other!',
    subMessage: 'Ask anyone a question about the place, out loud. Whoever answers asks the next one.',
    samplePrompt: g.samplePrompt,
    ...questionView(state),
    locations: placeList(state),
    accusers: g.accusers,
    accuseOpensAt: g.accuseOpensAt,
    lastAccusation: g.lastAccusation,
    // The bar and clock count to the round's end, wherever the discussion resumed.
    timerStart: g.discussionEndsAt - DISCUSSION_TIME * 1000,
    timerDuration: DISCUSSION_TIME,
    autoAdvanceAt: g.discussionEndsAt,
    autoAdvanceAction: 'DISCUSSION_TIME_UP',
  };
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], phase: 'DISCUSSION', hasVoted: false };
  }
}

/** The players who vote on an accusation: everyone still here except the accused. */
function accusationVoters(state: GameState, acc: Accusation): string[] {
  const others = inGame(state).filter((pid) => pid !== acc.accusedId);
  const present = others.filter((pid) => pid in acc.votes || isPresent(state.players[pid]));
  return present.length ? present : others;
}

/** Yes votes needed: everyone voting, or all but one from LENIENT_FROM_PLAYERS players. */
function yesNeeded(state: GameState, voters: number): number {
  return inGame(state).length >= LENIENT_FROM_PLAYERS ? Math.max(1, voters - 1) : voters;
}

function startAccusation(state: GameState, accuserId: string, accusedId: string, final: boolean) {
  const g = state.gameData;
  const acc: Accusation = { accuserId, accusedId, votes: { [accuserId]: true }, final };
  g.accusation = acc;
  if (accusedId === g.spyId && accuserId !== g.spyId) peg(state, accuserId);
  state.phase = 'ACCUSATION';
  const voters = accusationVoters(state, acc);
  state.hostData = {
    round: g.round,
    totalRounds: g.totalRounds,
    message: `☝️ ${state.players[accuserId]?.name} accuses ${state.players[accusedId]?.name}!`,
    subMessage: `Everyone except ${state.players[accusedId]?.name} votes on their phone. It passes only if ${yesNeeded(state, voters.length) === voters.length ? 'everyone agrees' : 'all but one agree'}.`,
    locations: placeList(state),
    accusers: g.accusers,
    accuserId,
    accusedId,
    final,
    required: yesNeeded(state, voters.length),
    votersCount: voters.length,
    discussionLeft: final ? 0 : Math.round(g.discussionLeftMs / 1000),
    timerStart: Date.now(),
    timerDuration: ACCUSATION_VOTE_TIME,
    autoAdvanceAt: Date.now() + ACCUSATION_VOTE_TIME * 1000,
    autoAdvanceAction: 'FORCE_ACCUSATION_RESULT',
  };
  openAudienceVote(state, {
    key: `spyfall-${g.round}-${accuserId}-${accusedId}-${final ? 'f' : 'd'}`,
    prompt: `Is ${state.players[accusedId]?.name} the Spy?`,
    choices: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  });
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], phase: 'ACCUSATION', hasVoted: pid === accuserId };
  }
}

/** Settle the vote once it can't change (or the timer ran out: anyone who didn't vote said no). */
function checkAccusation(state: GameState, timeUp: boolean) {
  const g = state.gameData;
  const acc: Accusation = g.accusation;
  const voters = accusationVoters(state, acc);
  const needed = yesNeeded(state, voters.length);
  const yes = voters.filter((pid) => acc.votes[pid] === true).length;
  const no = voters.filter((pid) => acc.votes[pid] === false).length;
  const missing = voters.length - yes - no;
  const passed = yes >= needed;
  const failed = timeUp ? !passed : voters.length - no < needed;
  if (!passed && !failed && missing > 0) return;

  const key = `spyfall-${g.round}-${acc.accuserId}-${acc.accusedId}-${acc.final ? 'f' : 'd'}`;
  const audience = closeAudienceVote(state, key);
  for (const [aid, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[aid];
    if (member && (choice === 'yes') === (acc.accusedId === g.spyId)) member.score++;
  }

  if (passed) {
    g.lastAccusation = summary(acc, true);
    if (acc.accusedId === g.spyId) startLastChance(state);
    else resolveSpyfallRound(state, 'WRONG_ACCUSED');
  } else {
    afterFailedAccusation(state, acc, false);
  }
}

function summary(acc: Accusation, passed: boolean) {
  return {
    accuserId: acc.accuserId,
    accusedId: acc.accusedId,
    yes: Object.keys(acc.votes).filter((pid) => acc.votes[pid]),
    no: Object.keys(acc.votes).filter((pid) => !acc.votes[pid]),
    passed,
  };
}

function afterFailedAccusation(state: GameState, acc: Accusation, cancelled: boolean) {
  const g = state.gameData;
  g.accusation = null;
  g.lastAccusation = cancelled ? null : summary(acc, false);
  if (acc.final) {
    nextAccuseTurn(state);
    return;
  }
  g.discussionEndsAt = Date.now() + (g.discussionLeftMs ?? 0);
  if ((g.discussionLeftMs ?? 0) <= 0) startFinalAccusations(state);
  else showDiscussion(state);
}

/** Time's up: everyone, in seat order from the first asker, gets one turn to accuse until one passes. */
function startFinalAccusations(state: GameState) {
  const g = state.gameData;
  const order = inGame(state);
  const start = Math.max(0, order.indexOf(g.firstAsker));
  g.finalQueue = [...order.slice(start), ...order.slice(0, start)];
  g.finalIndex = -1;
  nextAccuseTurn(state);
}

function nextAccuseTurn(state: GameState) {
  const g = state.gameData;
  g.accusation = null;
  do g.finalIndex++;
  while (g.finalIndex < g.finalQueue.length && !inGame(state).includes(g.finalQueue[g.finalIndex]));
  if (g.finalIndex >= g.finalQueue.length) {
    resolveSpyfallRound(state, 'TIME_UP');
    return;
  }
  const turnPlayerId = g.finalQueue[g.finalIndex];
  state.phase = 'ACCUSE_TURN';
  state.hostData = {
    round: g.round,
    totalRounds: g.totalRounds,
    message: '⏰ Time’s up! Final accusations',
    subMessage: `${state.players[turnPlayerId]?.name}, accuse someone on your phone. If nobody’s accusation passes, the Spy wins.`,
    locations: placeList(state),
    finalQueue: g.finalQueue,
    finalIndex: g.finalIndex,
    turnPlayerId,
    lastAccusation: g.lastAccusation,
    timerStart: Date.now(),
    timerDuration: ACCUSE_TURN_TIME,
    autoAdvanceAt: Date.now() + ACCUSE_TURN_TIME * 1000,
    autoAdvanceAction: 'SKIP_ACCUSE_TURN',
  };
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], phase: 'ACCUSE_TURN', hasVoted: false };
  }
}

/** The Spy was voted out; their guess at the place is locked until now. */
function startLastChance(state: GameState) {
  const g = state.gameData;
  g.accusation = null;
  state.phase = 'SPY_LAST_CHANCE';
  state.hostData = {
    round: g.round,
    totalRounds: g.totalRounds,
    message: `🎯 ${state.players[g.spyId]?.name} was the Spy!`,
    subMessage: `Last chance: ${LAST_CHANCE_TIME} seconds to name the place for partial points.`,
    locations: placeList(state),
    spyId: g.spyId,
    lastAccusation: g.lastAccusation,
    timerStart: Date.now(),
    timerDuration: LAST_CHANCE_TIME,
    autoAdvanceAt: Date.now() + LAST_CHANCE_TIME * 1000,
    autoAdvanceAction: 'FORCE_LAST_CHANCE',
  };
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], phase: 'SPY_LAST_CHANCE', hasVoted: false };
  }
}

type Outcome = 'SPY_CAUGHT' | 'CAUGHT_BUT_GUESSED' | 'SPY_GUESSED_RIGHT' | 'SPY_GUESSED_WRONG' | 'WRONG_ACCUSED' | 'TIME_UP' | 'SPY_FLED';

function resolveSpyfallRound(state: GameState, outcome: Outcome) {
  const g = state.gameData;
  state.phase = 'RESULTS';
  const spyId: string = g.spyId;
  const { location, locationEmoji } = g;
  const spyGuess: string | null = g.spyGuess || null;
  const accuserId: string | null = g.lastAccusation?.passed ? g.lastAccusation.accuserId : null;
  const detectives = inGame(state).filter((pid) => pid !== spyId);
  const points: Record<string, number> = {};
  const give = (pid: string, pts: number) => { points[pid] = (points[pid] || 0) + pts; };

  if (g.accusation) closeAudienceVote(state, `spyfall-${g.round}-${g.accusation.accuserId}-${g.accusation.accusedId}-${g.accusation.final ? 'f' : 'd'}`);
  g.accusation = null;

  if (outcome === 'SPY_CAUGHT' || outcome === 'SPY_GUESSED_WRONG' || outcome === 'CAUGHT_BUT_GUESSED') {
    const half = outcome === 'CAUGHT_BUT_GUESSED' ? 0.5 : 1;
    for (const pid of detectives) {
      give(pid, POINTS.detectiveWin * half);
      bumpStat(state, 'detective', pid);
    }
    if (accuserId && accuserId !== spyId && outcome !== 'SPY_GUESSED_WRONG') give(accuserId, POINTS.accuserBonus * half);
    if (outcome === 'CAUGHT_BUT_GUESSED') give(spyId, POINTS.spyLastChance);
  } else if (outcome !== 'SPY_FLED') {
    give(spyId, POINTS.spyWin);
    bumpStat(state, 'escapes', spyId);
    for (const pid of (g.pegged as string[]) || []) if (detectives.includes(pid)) give(pid, POINTS.consolation);
  }
  for (const [pid, pts] of Object.entries(points)) if (state.players[pid]) state.players[pid].score += pts;

  const spyName = state.players[spyId]?.name || 'The Spy';
  const wrongName = g.lastAccusation?.passed ? state.players[g.lastAccusation.accusedId]?.name : '';
  const headline = {
    SPY_CAUGHT: '🎯 Spy Caught!',
    CAUGHT_BUT_GUESSED: `🎯 Spy Caught — but ${spyName} named ${locationEmoji} ${location}!`,
    SPY_GUESSED_RIGHT: `🕵️ The Spy Pinpointed ${locationEmoji} ${location}!`,
    SPY_GUESSED_WRONG: `💥 The Spy Guessed "${spyGuess}" — Wrong!`,
    WRONG_ACCUSED: `😱 ${wrongName} was innocent — the Spy escaped!`,
    TIME_UP: '👻 Nobody was convicted — the Spy escaped!',
    SPY_FLED: '🏃 The Spy fled! No points this round.',
  }[outcome];
  const spyCaught = outcome === 'SPY_CAUGHT' || outcome === 'SPY_GUESSED_WRONG' || outcome === 'CAUGHT_BUT_GUESSED';

  state.hostData = {
    round: g.round,
    totalRounds: g.totalRounds,
    outcome,
    spyCaught,
    headline,
    spyId,
    spyGuess,
    location,
    locationEmoji,
    roles: g.roles,
    lastAccusation: g.lastAccusation,
    points,
    timerStart: Date.now(),
    timerDuration: RESULTS_TIME,
    autoAdvanceAt: Date.now() + RESULTS_TIME * 1000,
    autoAdvanceAction: 'NEXT_SPYFALL_ROUND',
  };

  for (const pid of state.playerOrder) {
    const pts = points[pid] || 0;
    state.playerData[pid] = {
      phase: 'RESULTS',
      outcome,
      spyCaught,
      headline,
      wasSpy: pid === spyId,
      spyName,
      location: `${locationEmoji} ${location}`,
      points: pts,
      message: outcome === 'SPY_FLED' ? 'Round void — no points.' : pts ? `+${pts.toLocaleString('en-US')} pts` : 'No points this round.',
    };
  }
}
