import { waitingFor } from './presence';
import { GameState } from './types';

/** Whether a player has done what the current phase asks of them (answered, voted…). */
export function isPlayerDone(state: GameState, pid: string): boolean {
  const pd = state.playerData?.[pid];
  switch (state.gameType) {
    case 'quip-clash': {
      // Two answers, or one in the Final Round.
      if (state.phase === 'PROMPTING') return Array.isArray(pd?.answers) && pd.answers.length > 0 && pd.answers.every(Boolean);
      if (state.phase === 'FINAL_VOTING') return Boolean(state.gameData?.finalVotes?.[pid]);
      if (state.phase === 'VOTING') {
        const idx = state.gameData?.currentPromptIndex ?? 0;
        const owners: string[] = state.gameData?.promptOwners?.[idx] || [];
        return owners.includes(pid) || Boolean(state.gameData?.votes?.[idx]?.[pid]);
      }
      return true;
    }
    case 'the-faker':
      if (state.phase === 'VOTING') {
        return !(state.gameData?.activePlayers || []).includes(pid) || Boolean(state.gameData?.votes?.[pid]);
      }
      return true;
    case 'trivia-death': {
      const gd = state.gameData || {};
      if (state.phase === 'QUESTION') return gd.playerStatuses?.[pid] === 'escaped' || gd.currentAnswers?.[pid] !== undefined;
      if (state.phase === 'KILLING_FLOOR') {
        if (!(gd.killingFloorPlayers || []).includes(pid)) return true;
        // The Wheel and Hot Coffin run on the clock, and the Séance asks nothing while it shows its symbols.
        const mg = gd.killingFloorMiniGame;
        if (mg === 'spin' || mg === 'hotpotato') return true;
        if (mg === 'memory' && gd.killingFloorData?.stage !== 'ask') return true;
        if (mg === 'auction') return gd.auctionBids?.[pid] !== undefined;
        return gd.killingFloorAnswers?.[pid] !== undefined;
      }
      if (state.phase === 'FINAL_ESCAPE') {
        return !(gd.escapeRacers || []).includes(pid) || Boolean(gd.escapeAnswers?.[pid]);
      }
      return true;
    }
    case 'bracket-battles':
      if (state.phase === 'PROMPTING') return Boolean(state.gameData?.answers?.[pid] || pd?.phase === 'WAITING');
      if (state.phase === 'PREDICTION') return Boolean(state.gameData?.predictions?.[pid] || pd?.phase === 'WAITING');
      if (state.phase === 'MATCHUP') return !pd?.answers?.length || Boolean(state.gameData?.votes?.[pid] || pd?.phase === 'WAITING');
      return true;
    case 'spyfall': {
      const acc = state.gameData?.accusation;
      if (state.phase === 'ACCUSATION') return !acc || pid === acc.accusedId || acc.votes?.[pid] !== undefined;
      if (state.phase === 'ACCUSE_TURN') return pid !== state.gameData?.finalQueue?.[state.gameData?.finalIndex];
      return true;
    }
    case 'herd-mentality':
      if (state.phase === 'PROMPTING') return Boolean(pd?.submitted);
      return true;
    case 'wavelength':
      if (state.phase === 'CLUE_GIVING') return pid !== state.gameData?.psychicId;
      if (state.phase === 'DIALING') return pid === state.gameData?.psychicId || Boolean(pd?.submitted || pd?.lockedDial !== null);
      return true;
    case 'bluff-clash':
      if (state.phase === 'BLUFFING') return Boolean(pd?.submitted);
      if (state.phase === 'VOTING') return Boolean(pd?.voted || state.gameData?.votes?.[pid]);
      return true;
    case 'emoji-telephone':
      if (['TRANSLATE', 'GUESS', 'CHAIN_DRAW', 'CHAIN_READ'].includes(state.phase)) return Boolean(pd?.submitted);
      if (state.phase === 'CHAIN_VOTE') return !pd?.canVote || Boolean(pd?.voted);
      return true;
    case 'debate-duel':
      if (state.phase === 'TOPIC') return Boolean(pd?.topic);
      if (state.phase === 'SWITCH') return Boolean(pd?.proposed);
      if (state.phase === 'SWITCH_VOTE') return !pd?.canVote || (pd?.voted !== null && pd?.voted !== undefined);
      if (state.phase === 'VERDICT') return !(pd?.canVote || pd?.canRate) || (pd?.chosen !== null && pd?.chosen !== undefined);
      return true;
    case 'clue-crew': {
      const team = state.gameData?.turnTeam;
      const giver = state.gameData?.givers?.[team];
      if (state.phase === 'CLUE') return pid !== giver;
      if (state.phase === 'GUESSING') return pd?.phase !== 'GUESSING' || pd?.myPick !== null;
      return true;
    }
    case 'kart-clash':
      if (state.phase === 'TRACK_VOTE') return !pd?.isRacing || Boolean(pd?.votedTrackId);
      return true;
    default:
      return true;
  }
}

/**
 * Who has finished the current phase, by player id. The TV shows this as ticks instead of
 * reading the players' own data, which holds their secret answers and roles.
 */
export function doneMap(state: GameState): Record<string, boolean> {
  return Object.fromEntries(state.playerOrder.map((pid) => [pid, isPlayerDone(state, pid)]));
}

/** Names of the present players the phase is still waiting on. */
export function computeWaitingOnNames(state: GameState): string[] {
  return waitingFor(state, state.playerOrder)
    .filter((pid) => !isPlayerDone(state, pid))
    .map((pid) => state.players[pid]?.name)
    .filter(Boolean);
}
