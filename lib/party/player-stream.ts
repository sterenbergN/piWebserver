import { computeAwards } from './awards';
import { isVipPlayer, startBlockedBy } from './engine';
import { canPause } from './pause';
import { computeWaitingOnNames } from './progress';
import { nextGameVote } from './next-game';
import { liveDialsOf } from './live-dials';
import { GameState } from './types';

/**
 * Extract only strictly non-secret / already-revealed UI fields for phone screens.
 * Raw `hostData` is never forwarded to players so secret answers, authors, roles,
 * death outcomes, or study decks cannot leak via the player SSE stream.
 */
export function sanitizePublicData(state: GameState, playerId: string): Record<string, any> {
  const hd = state.hostData || {};
  const phase = state.phase;
  const out: Record<string, any> = {};

  if (typeof hd.round === 'number') out.round = hd.round;
  if (typeof hd.totalRounds === 'number') out.totalRounds = hd.totalRounds;
  // The rules moment on Start: the game's name, goal and cards (all public).
  if (phase === 'RULES' && hd.rules) out.rules = hd.rules;

  switch (state.gameType) {
    case 'quip-clash':
      out.finalRound = Boolean(hd.finalRound);
      out.multiplier = typeof hd.multiplier === 'number' ? hd.multiplier : 1;
      if (phase === 'FINAL_VOTING') {
        // Answers by opaque id only: authors stay hidden until the reveal.
        out.prompt = hd.prompt;
        out.votesEach = hd.votesEach;
        out.voteValue = hd.voteValue;
        out.answers = Array.isArray(hd.answers) ? hd.answers.map((a: any) => ({ id: a.id, answer: a.answer })) : undefined;
      } else if (phase === 'FINAL_ROUND_RESULTS') {
        out.prompt = hd.prompt;
        out.results = hd.results;
        out.winners = hd.winners;
        out.revealTimeline = hd.revealTimeline;
      } else if (phase === 'VOTING') {
        out.prompt = hd.prompt;
        out.promptNumber = hd.promptNumber;
        out.totalPrompts = hd.totalPrompts;
        out.answers = Array.isArray(hd.answers) ? hd.answers.map((a: any) => ({ answer: a.answer })) : undefined;
      } else if (phase === 'ROUND_RESULTS') {
        out.prompt = hd.prompt;
        out.promptNumber = hd.promptNumber;
        out.totalPrompts = hd.totalPrompts;
        out.tally = hd.tally;
        out.answers = hd.answers;
        out.quipLash = hd.quipLash;
        out.forfeit = hd.forfeit ?? null;
        out.points = hd.points;
        out.voters = hd.voters;
        out.revealTimeline = hd.revealTimeline;
      }
      break;
    case 'the-faker':
      // The category is public (the Faker sees it too); the task text only once it's been done.
      for (const k of ['taskNumber', 'tasksPerRound', 'category', 'categoryEmoji']) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      if (phase === 'ACTION') {
        out.goAt = hd.goAt;
        out.freezeUntil = hd.freezeUntil;
      } else if (phase === 'DISCUSSION' || phase === 'VOTING') {
        out.task = hd.task;
        out.tasksSoFar = hd.tasksSoFar;
      } else if (phase === 'RESULTS') {
        for (const k of ['fakerCaught', 'voided', 'fakerId', 'task', 'tasks', 'votesOnFaker', 'eligibleCount', 'isGameOver', 'revealMs']) {
          if (hd[k] !== undefined) out[k] = hd[k];
        }
      } else if (phase === 'FINAL_RESULTS') {
        out.roundHistory = hd.roundHistory;
      }
      break;
    case 'trivia-death':
      if (phase === 'QUESTION_RESULTS') {
        out.question = hd.question;
        out.choices = hd.choices;
        out.correctAnswer = hd.correctAnswer;
        out.killingFloorPlayers = hd.killingFloorPlayers;
        out.stake = hd.stake;
        out.revealMs = hd.revealMs;
      } else if (phase === 'KILLING_FLOOR') {
        out.miniGame = hd.miniGame;
        out.miniGameName = hd.miniGameName;
        out.killingFloorPlayers = hd.killingFloorPlayers;
        out.solo = hd.solo;
        // The calls are public (the TV shows them), and so is everything a mini-game puts on the TV.
        for (const k of ['closing', 'calls', 'settled', 'callsCloseAt', 'tickAt', 'tickMs', 'grave', 'coffin', 'hotPotatoHolder', 'lock', 'doorRow', 'clues', 'scrambled', 'batBefore', 'fareCap']) {
          if (hd[k] !== undefined) out[k] = hd[k];
        }
        // The Falling Gate: when WAIT turns to DROP. It lives here, not in each phone's data,
        // because a pause shifts it here (hostData.shiftOnResume).
        if (typeof hd.revealAt === 'number') out.revealAt = hd.revealAt;
        if (hd.seanceStage) out.seanceStage = hd.seanceStage;
        // The Séance's symbols exist only while they're showing (they're removed on the hide).
        if (Array.isArray(hd.killingFloorPlayers) && hd.killingFloorPlayers.includes(playerId) && Array.isArray(hd.grid)) {
          out.grid = hd.grid;
        }
      } else if (phase === 'KILLING_FLOOR_RESULTS') {
        out.miniGame = hd.miniGame;
        out.miniGameName = hd.miniGameName;
        out.killingFloorPlayers = hd.killingFloorPlayers;
        out.dead = hd.dead;
        out.answer = hd.answer;
        out.why = hd.why;
        out.reserve = hd.reserve;
        out.lastBreathing = hd.lastBreathing;
        out.nobodyBreathing = hd.nobodyBreathing;
        out.revealMs = hd.revealMs;
      } else if (phase === 'FINAL_ESCAPE' || phase === 'ESCAPE_RESULTS') {
        for (const k of ['escapeRacers', 'escapeProgress', 'escapeStepsNeeded', 'escapeNumber']) {
          if (hd[k] !== undefined) out[k] = hd[k];
        }
        if (phase === 'ESCAPE_RESULTS') {
          for (const k of ['question', 'choices', 'correctAnswer', 'escapeMoves', 'winnerId', 'winnerName', 'winBonus']) {
            if (hd[k] !== undefined) out[k] = hd[k];
          }
        }
      } else if (phase === 'FINAL_RESULTS') {
        if (hd.winnerId !== undefined) out.winnerId = hd.winnerId;
      }
      break;
    case 'bracket-battles':
      // Who plays whom is public; whose answer is whose only once the match is decided.
      if (phase === 'BRACKET') {
        for (const k of ['message', 'stage', 'roundName', 'bracketSize', 'bracket']) out[k] = hd[k];
      } else if (phase === 'MATCH_RESULT') {
        for (const k of [
          'winner', 'loser', 'winnerAuthor', 'loserAuthor', 'votes', 'isFinal', 'matchOver', 'wins', 'players',
          'decidedBy', 'prompt', 'revealTimeline',
        ]) {
          if (hd[k] !== undefined) out[k] = hd[k];
        }
      } else if (phase === 'ROBBED') {
        for (const k of ['prompt', 'answer', 'author', 'points', 'votes', 'totalVotes', 'revealTimeline']) out[k] = hd[k];
      } else if (phase === 'CHAMPION') {
        for (const k of ['championAuthor', 'road', 'crownPoints', 'topPickers', 'topPicks', 'revealTimeline']) out[k] = hd[k];
      }
      break;
    case 'ready-set-bet':
      if (phase === 'RACING' || phase === 'RACE_RESULTS') {
        for (const k of [
          'positions', 'trackLength', 'redLine', 'lastRoll', 'lastRollHorse', 'bonus', 'commentary', 'finishers',
          'bettingClosed', 'odds', 'priceStep', 'stepName', 'nextStepAt', 'raceNumber', 'totalRaces', 'propResult',
          'rollId', 'stake', 'stakes',
        ]) {
          if (hd[k] !== undefined) out[k] = hd[k];
        }
      }
      break;
    case 'spyfall':
      // Everything here is public by the time the TV shows it; the place stays out until RESULTS.
      for (const k of [
        'locations', 'message', 'subMessage', 'askerId', 'askable', 'trail', 'questionCount', 'notAsked', 'changeable', 'samplePrompt', 'accusers', 'accuseOpensAt', 'lastAccusation',
        'accuserId', 'accusedId', 'final', 'required', 'votersCount', 'discussionLeft', 'finalQueue', 'finalIndex', 'turnPlayerId',
      ]) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      if (phase === 'SPY_LAST_CHANCE' || phase === 'RESULTS') out.spyId = hd.spyId;
      if (phase === 'RESULTS') {
        for (const k of ['headline', 'outcome', 'spyCaught', 'location', 'locationEmoji', 'roles', 'points', 'spyGuess']) out[k] = hd[k];
      }
      break;
    case 'herd-mentality':
      if (hd.pinkCowHolder !== undefined) out.pinkCowHolder = hd.pinkCowHolder;
      if (phase === 'HERD_CHECK') {
        out.prompt = hd.prompt;
        out.groups = hd.groups;
      } else if (phase === 'ROUND_RESULTS') {
        for (const k of ['prompt', 'groups', 'loneWolves', 'noAnswer', 'splitHerd', 'newPinkCowId', 'revealMs']) out[k] = hd[k];
      } else if (phase === 'FINAL_RESULTS') {
        out.pinkCowPenalty = hd.pinkCowPenalty;
      }
      break;
    case 'wavelength':
      if (hd.psychicId) out.psychicId = hd.psychicId;
      if (typeof hd.multiplier === 'number') out.multiplier = hd.multiplier;
      // Everyone's spot so far (the TV shows them too), for the faint team needle on each phone.
      if (phase === 'DIALING') out.live = liveDialsOf(state);
      if (phase === 'ROUND_RESULTS') {
        for (const k of ['results', 'revealMs', 'needle', 'teamZone', 'teamPoints', 'heroes']) out[k] = hd[k];
        if (hd.voided) {
          out.voided = true;
          out.voidReason = hd.voidReason;
        }
      }
      break;
    case 'bluff-clash':
      out.finalFib = Boolean(hd.finalFib);
      out.multiplier = typeof hd.multiplier === 'number' ? hd.multiplier : 1;
      if (phase === 'ROUND_RESULTS') {
        out.prompt = hd.prompt;
        out.revealed = hd.revealed;
        out.revealOrder = hd.revealOrder;
        out.revealTimeline = hd.revealTimeline;
      }
      break;
    case 'emoji-telephone':
      if (phase === 'GUESS') out.emojis = hd.emojis;
      // Chain mode: a chain's words are only in hostData once it's being played back.
      for (const k of ['step', 'steps', 'chain', 'quick', 'votes', 'audiencePick', 'funniest', 'stepPoints', 'survivalPoints']) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      if (phase.startsWith('CHAIN_')) out.revealTimeline = hd.revealTimeline;
      if (phase === 'REVEAL') {
        out.reveal = hd.reveal;
        out.revealTimeline = hd.revealTimeline;
      }
      break;
    case 'debate-duel':
      for (const k of [
        'words', 'switch', 'matchNumber', 'totalMatches', 'debateRound',
        'speakerSide', 'speakerId', 'heckles', 'typed', 'winnerSide',
        'mode', 'tally', 'micDrop', 'points', 'debaters', 'crowd', 'voters',
        'house', 'halved', 'choices', 'switchVoteCount', 'options', 'converts', 'crowdBonus',
        'lastDebate', 'left',
      ]) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      break;
    case 'clue-crew':
      // The board here only shows owners of turned-over cards; the key goes to clue-givers in their own data.
      for (const k of [
        'teams', 'givers', 'startTeam', 'turnTeam', 'turn', 'remaining', 'board', 'giverId', 'giverName',
        'clue', 'count', 'guessesLeft', 'picks', 'proposals', 'needed', 'result', 'winner', 'reason', 'history',
        'guessers', 'versus', 'reads', 'calls', 'called', 'momentum',
      ]) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      break;
    case 'kart-clash':
      for (const k of [
        'raceId', 'trackId', 'heatName', 'format', 'speedClass', 'itemsMode',
        'heatSize', 'aiBots', 'laps', 'botLevel', 'tracks', 'nextHeatId',
        'isFinalHeat', 'heats', 'canBuildFinals', 'winnerName', 'winnerIsBot',
      ]) {
        if (hd[k] !== undefined) out[k] = hd[k];
      }
      break;
  }
  // How long phones leave the result to the TV. With no TV, they'd be sent to watch nothing.
  if (state.settings?.phonesOnly) delete out.revealMs;
  return out;
}

/** Build the sanitized player SSE payload (hostData is always omitted). */
export function buildPlayerPayload(state: GameState, playerId: string) {
  const isVip = isVipPlayer(state, playerId);
  return {
    roomCode: state.roomCode,
    gameType: state.gameType,
    phase: state.phase,
    players: state.players,
    playerOrder: state.playerOrder,
    settings: state.settings,
    vipId: state.vipId || null,
    /** The last VIP hand-over, for a short note (phones-only rooms). */
    vipNotice: state.vipNotice || null,
    audienceSize: Object.keys(state.audience || {}).length,
    paused: state.paused || null,
    baseScores: state.gameData?.baseScores || null,
    targetRounds: state.settings?.rounds ?? state.gameData?.targetRounds ?? null,
    timerStart: typeof state.hostData?.timerStart === 'number' ? state.hostData.timerStart : null,
    timerDuration: typeof state.hostData?.timerDuration === 'number' ? state.hostData.timerDuration : null,
    autoAdvanceAt: isVip ? (state.hostData?.autoAdvanceAt ?? null) : null,
    autoAdvanceAction: isVip ? (state.hostData?.autoAdvanceAction ?? null) : null,
    /** The VIP can stop the clock now (see pause.ts). */
    pausable: isVip ? canPause(state) : false,
    /** Why Start won't work with this many players, if it won't (VIP lobby). */
    startBlocked: isVip && state.phase === 'LOBBY' ? startBlockedBy(state) : null,
    publicData: sanitizePublicData(state, playerId),
    kartConfig: state.gameType === 'kart-clash' ? {
      format: state.gameData?.format || (state.playerOrder.length > 8 ? 'tournament' : 'grand-prix'),
      totalRaces: state.gameData?.totalRaces || 3,
      heatSize: state.gameData?.heatSize || 4,
      aiBots: state.gameData?.aiBots !== false,
      speedClass: state.gameData?.speedClass || '150cc',
      itemsMode: state.gameData?.itemsMode || 'normal',
      myCustomization: state.gameData?.customizations?.[playerId] || null,
    } : null,
    waitingOn: computeWaitingOnNames(state),
    me: { ...state.players[playerId], isVip },
    data: state.playerData[playerId] || null,
    awards: state.phase === 'FINAL_RESULTS' ? computeAwards(state) : null,
    /** With no TV to announce a new season leader or a record, the phones do. */
    hallBeat: (state.settings?.phonesOnly && state.phase === 'FINAL_RESULTS' && state.play?.beat) || null,
    /** The vote for the next game (tallies, and this phone's own vote). */
    nextGameVote: state.phase === 'FINAL_RESULTS'
      ? { ...nextGameVote(state), myVote: (state.gameData?.nextVotes?.[playerId] as string | undefined) ?? null }
      : null,
    updatedAt: state.updatedAt,
  };
}
