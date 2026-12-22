import crypto from 'crypto';
import { GameState } from '../types';
import { isPresent, waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawFresh, getGameContent } from '../prompts';
import { DEFAULT_CLUE_CREW_WORDS } from '../default-game-content';
import { askAiForClue, type AiClue, type ClueBoard } from '../clue-ai';
import {
  BLANK_CARDS, BOARD_SIZE, FIRST_TEAM_CARDS, SECOND_TEAM_CARDS,
  cleanClue, clueProblem, countProblem, teamLabel, type CardOwner, type Team,
} from '../clue-words';

// Clue Crew: two teams, one board of 25 words. Each team's clue-giver sees which
// words are whose and gives a one-word clue with a number; their team taps the
// words they think it means. Find all your words first; touch the trap and lose.
// After each clue the room's AI (if it has one) works out the clue it would have
// given. It stays hidden during play (a free extra clue otherwise): the screens
// only say it has one ready, and every AI clue is revealed in the end-of-game
// "Humans vs Machine" table.
//
// Humans vs Machine, like with like: a clue scores the words its team found for it,
// up to its number (a bonus guess that lands on an older clue's word doesn't count);
// the AI's clue scores the team's words it meant (the words it named, all checked
// as the team's own). The humans take the turn when they score at least as many.
//
// Nobody only watches. While a clue is on its way, everyone who hasn't seen the key calls the
// number it will come with. While one team guesses, the other team's guessers privately "read"
// them: tap the word they'll turn over. A read stands until it comes true or the turn ends, and
// can't be set or changed while a guesser is pointing at a card (the TV shows where they point).
// Reads and calls are worth a little to the player who made them; a team that reads the other
// well gets one extra guess on its next turn, never more. Nobody who has seen the key can do
// either, and the TV shows only how many are in until the card (or the clue) lands.

const TEAMS_TIME = 30;
/** After the host moves someone, the board waits at least this long before starting on its own. */
const TEAMS_SETTLE_TIME = 20;
const CLUE_TIME = 90;
/** From the second turn on: both clue-givers have had the other team's turn to think ahead. */
const LATER_CLUE_TIME = 75;
const GUESS_TIME = 150;
const RESULT_TIME = 12;
const GAME_OVER_TIME = 25;

/** To every member of a team, for each of its own words it finds. */
export const CORRECT_POINTS = 100;
/** To every member of the winning team. */
export const WIN_POINTS = 500;
/** To one player, for calling the word the other team turned over next. */
export const READ_POINTS = 50;
/** To one player, for calling the number the clue came with. */
export const CALL_POINTS = 25;
/** The highest number you can call: it stands for this many or more. */
export const TOP_CALL = 4;
/** A pick that means "we'll stop here". */
export const PASS = -1;
/** The room remembers who has given clues, so the job goes round from game to game. */
const GIVER_MEMORY = 32;

interface Card { word: string; owner: CardOwner; revealed: boolean; by?: Team }
type AiState = { status: 'off' | 'pending' | 'done'; clue?: AiClue };
interface ClueTurn {
  turn: number;
  team: Team;
  giverId: string;
  clue: string | null;
  count: number;
  /** `readers`: who on the other team called it. */
  picks: { index: number; word: string; owner: CardOwner; readers?: string[] }[];
  correct: number;
  /** Who called the clue's number. */
  called?: string[];
  /** The other team read this turn well enough to earn an extra guess. */
  momentum?: boolean;
  outcome: string;
  ai: AiState;
}
interface Data {
  gameId: string;
  board: Card[];
  teams: [string[], string[]];
  givers: [string, string];
  startTeam: Team;
  turnTeam: Team;
  turn: number;
  guessesLeft: number;
  /** Guesser id -> the card they're pointing at (PASS to stop). */
  votes: Record<string, number>;
  /** The waiting team's guesser id -> the card they think comes next. Secret until it lands. */
  reads?: Record<string, number>;
  /** Player id -> the number they think the clue will come with. Secret until the clue. */
  calls?: Record<string, number>;
  /** Extra guesses each team has earned for its next turn (0 or 1). */
  momentum?: [number, number];
  history: ClueTurn[];
  winner: Team | null;
  reason: string;
  clueGivers: string[];
  /** Clue-givers who were replaced: they've seen the key, so they never guess again this game. */
  formerGivers: string[];
}

const data = (state: GameState) => state.gameData as Data;
const other = (team: Team): Team => (team === 0 ? 1 : 0);
const seated = (state: GameState, ids: string[]) => ids.filter((pid) => state.players[pid] && !state.players[pid].left);
const nameOf = (state: GameState, pid: string) => state.players[pid]?.name || '?';

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function teamOf(state: GameState, pid: string): Team | null {
  const { teams } = data(state);
  return teams[0].includes(pid) ? 0 : teams[1].includes(pid) ? 1 : null;
}

const remaining = (state: GameState): [number, number] => {
  const { board } = data(state);
  return [0, 1].map((t) => board.filter((c) => c.owner === t && !c.revealed).length) as [number, number];
};

/** Who guesses for a team: its members still here, minus anyone who has seen the key. */
const guessersOf = (state: GameState, team: Team) => {
  const d = data(state);
  return seated(state, d.teams[team]).filter((pid) => pid !== d.givers[team] && !(d.formerGivers || []).includes(pid));
};
/** Who guesses this turn. */
const activeGuessers = (state: GameState) => guessersOf(state, data(state).turnTeam);

/** Who can read the guessing team: the other team's guessers, so nobody who has seen the key. */
const readersOf = (state: GameState) => guessersOf(state, other(data(state).turnTeam));
/** Who can call the clue's number: everybody who hasn't seen the key. */
const callersOf = (state: GameState) => [...guessersOf(state, 0), ...guessersOf(state, 1)];

/**
 * Make sure a team's clue-giver is still in the game. Only a giver who has left is replaced
 * (a locked phone comes back); the new one is a teammate who hasn't seen the key, and the old
 * one never guesses again. Returns false when nobody can take over.
 */
function ensureGiver(state: GameState, team: Team): boolean {
  const d = data(state);
  const giver = d.givers[team];
  if (state.players[giver] && !state.players[giver].left) return true;
  const fresh = guessersOf(state, team).filter((pid) => pid !== giver);
  const stand = fresh.find((pid) => isPresent(state.players[pid])) ?? fresh[0];
  if (!stand) return false;
  d.formerGivers = [...new Set([...(d.formerGivers || []), giver])];
  d.givers[team] = stand;
  return true;
}

const currentTurn = (state: GameState): ClueTurn | undefined => data(state).history.find((t) => t.turn === data(state).turn);

/** 25 distinct words: unseen in this room first, topped up from the defaults if the packs run short. */
async function drawBoard(state: GameState): Promise<string[]> {
  const words: string[] = [];
  const have = new Set<string>();
  const add = (list: string[]) => {
    for (const w of list) {
      const key = w.trim().toUpperCase();
      if (!key || have.has(key) || words.length >= BOARD_SIZE) continue;
      have.add(key);
      words.push(w.trim());
    }
  };
  add(await getGameContent('clueCrewWords', BOARD_SIZE, state.settings?.packs, state));
  if (words.length < BOARD_SIZE) {
    add(drawFresh(state, 'clueCrewWords', DEFAULT_CLUE_CREW_WORDS.filter((w) => !have.has(w.toUpperCase())), BOARD_SIZE - words.length));
  }
  return words;
}

/** Balanced teams, and a clue-giver for each who hasn't had a turn at it lately. */
function pickTeams(state: GameState, memory: string[]): { teams: [string[], string[]]; givers: [string, string] } {
  const players = shuffled(seated(state, state.playerOrder));
  const teams: [string[], string[]] = [[], []];
  players.forEach((pid, i) => teams[i % 2].push(pid));
  const giverFor = (team: string[]) => {
    const fresh = team.find((pid) => !memory.includes(pid));
    if (fresh) return fresh;
    // Everyone's had a go: whoever gave clues longest ago.
    return [...team].sort((a, b) => memory.indexOf(a) - memory.indexOf(b))[0];
  };
  return { teams, givers: [giverFor(teams[0]), giverFor(teams[1])] };
}

export const clueCrewLogic = {
  onStart: async (state: GameState) => {
    if (seated(state, state.playerOrder).length < 4) return;
    const memory: string[] = Array.isArray(state.gameData?.clueGivers) ? state.gameData.clueGivers : [];
    const words = await drawBoard(state);
    const startTeam: Team = crypto.randomInt(2) as Team;
    const owners: CardOwner[] = shuffled([
      ...Array<CardOwner>(FIRST_TEAM_CARDS).fill(startTeam),
      ...Array<CardOwner>(SECOND_TEAM_CARDS).fill(other(startTeam)),
      ...Array<CardOwner>(BLANK_CARDS).fill('blank'),
      'trap',
    ]);
    const { teams, givers } = pickTeams(state, memory);
    const d: Data = {
      gameId: crypto.randomBytes(6).toString('hex'),
      board: words.map((word, i) => ({ word, owner: owners[i], revealed: false })),
      teams,
      givers,
      startTeam,
      turnTeam: startTeam,
      turn: 0,
      guessesLeft: 0,
      votes: {},
      reads: {},
      calls: {},
      momentum: [0, 0],
      history: [],
      winner: null,
      reason: '',
      clueGivers: memory,
      formerGivers: [],
    };
    state.gameData = { ...state.gameData, ...d };
    showTeams(state, timer(TEAMS_TIME, 'BEGIN_CLUES'));
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    const d = data(state);
    switch (action.type) {
      // ── Teams (host only) ──
      case 'SWAP_TEAM': {
        if (state.phase !== 'TEAMS') return;
        const target = String(action.targetId || '');
        const from = teamOf(state, target);
        if (from === null) return;
        // Each team needs a clue-giver and at least one guesser.
        if (seated(state, d.teams[from]).length <= 2) return;
        d.teams[from] = d.teams[from].filter((pid) => pid !== target);
        d.teams[other(from)].push(target);
        if (d.givers[from] === target) d.givers[from] = seated(state, d.teams[from])[0];
        showTeams(state, settleTimer(state));
        break;
      }
      case 'SET_GIVER': {
        if (state.phase !== 'TEAMS') return;
        const target = String(action.targetId || '');
        const team = teamOf(state, target);
        if (team === null || !state.players[target] || state.players[target].left) return;
        d.givers[team] = target;
        showTeams(state, settleTimer(state));
        break;
      }
      case 'BEGIN_CLUES': {
        if (state.phase !== 'TEAMS') return;
        d.clueGivers = [...d.clueGivers.filter((pid) => !d.givers.includes(pid)), ...d.givers].slice(-GIVER_MEMORY);
        d.turn = 1;
        startTurn(state);
        break;
      }

      // ── Clue ──
      case 'SUBMIT_CLUE': {
        if (state.phase !== 'CLUE' || playerId !== d.givers[d.turnTeam]) return;
        const problem = clueProblem(action.clue, d.board.map((c) => c.word)) || countProblem(action.count, remaining(state)[d.turnTeam]);
        if (problem) {
          state.playerData[playerId] = { ...state.playerData[playerId], clueError: problem };
          return;
        }
        acceptClue(state, cleanClue(action.clue), Number(action.count));
        break;
      }
      // Everyone else calls the number while they wait. Calling it again takes it back.
      case 'SUBMIT_NUMBER_CALL': {
        const n = Number(action.count);
        if (state.phase !== 'CLUE' || !callersOf(state).includes(playerId) || !Number.isInteger(n) || n < 1 || n > TOP_CALL) return;
        const calls = (d.calls ||= {});
        if (calls[playerId] === n) delete calls[playerId];
        else calls[playerId] = n;
        showClue(state, keepTimer(state));
        break;
      }
      case 'CLUE_TIMEOUT': {
        if (state.phase !== 'CLUE') return;
        d.history.push(newTurn(state, null, 0));
        endTurn(state, 'No clue in time');
        break;
      }

      // ── Guessing ──
      case 'SUBMIT_PICK': {
        if (state.phase !== 'GUESSING' || !activeGuessers(state).includes(playerId)) return;
        const index = Number(action.index);
        const card = d.board[index];
        if (index !== PASS && (!Number.isInteger(index) || !card || card.revealed)) return;
        if (d.votes[playerId] === index) delete d.votes[playerId];
        else d.votes[playerId] = index;
        lockIfAgreed(state);
        break;
      }
      // The waiting team reads them. Not while anyone is pointing: the TV shows where, so it would be a free point.
      case 'SUBMIT_READ': {
        if (state.phase !== 'GUESSING' || Object.keys(d.votes).length || !readersOf(state).includes(playerId)) return;
        const index = Number(action.index);
        if (!Number.isInteger(index) || !d.board[index] || d.board[index].revealed) return;
        const reads = (d.reads ||= {});
        if (reads[playerId] === index) delete reads[playerId];
        else reads[playerId] = index;
        showGuessing(state, keepTimer(state));
        break;
      }
      case 'END_GUESSING': {
        if (state.phase !== 'GUESSING') return;
        endTurn(state, currentTurn(state)?.picks.length ? 'Time’s up' : 'Time’s up: no guesses');
        break;
      }

      // ── Between turns ──
      case 'NEXT_TURN': {
        if (state.phase !== 'TURN_RESULT') return;
        d.turnTeam = other(d.turnTeam);
        d.turn++;
        startTurn(state);
        break;
      }
      case 'SHOW_FINAL': {
        if (state.phase !== 'GAME_OVER') return;
        state.phase = 'FINAL_RESULTS';
        state.hostData = { message: d.winner === null ? 'Game over' : `${teamLabel(d.winner)} win!` };
        for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
        break;
      }
    }
  },

  /** A player left: their team carries on without them, or the turn (or game) moves on. */
  onPlayerLeft: (state: GameState, playerId: string) => {
    const d = data(state);
    if (!d?.teams) return;
    const team = teamOf(state, playerId);
    if (team === null) return;
    delete d.votes[playerId];
    delete d.reads?.[playerId];
    delete d.calls?.[playerId];
    if (state.phase === 'TEAMS') {
      // Nobody has seen the key yet: keep two people a side, and give a team that lost its giver another.
      if (seated(state, d.teams[team]).length < 2) {
        const mover = seated(state, d.teams[other(team)]).find((pid) => pid !== d.givers[other(team)]);
        if (mover && seated(state, d.teams[other(team)]).length > 2) {
          d.teams[other(team)] = d.teams[other(team)].filter((pid) => pid !== mover);
          d.teams[team].push(mover);
        }
      }
      if (d.givers[team] === playerId) d.givers[team] = seated(state, d.teams[team])[0] ?? playerId;
      showTeams(state, keepTimer(state));
      return;
    }
    if (!['CLUE', 'GUESSING', 'TURN_RESULT'].includes(state.phase)) return;
    if (!seated(state, d.teams[team]).length) return gameOver(state, other(team), `${teamLabel(team)} left the game`);
    if (state.phase === 'CLUE') return d.givers[d.turnTeam] === playerId ? startTurn(state) : showClue(state, keepTimer(state));
    if (team !== d.turnTeam) {
      // The next startTurn sorts out their giver; the count of reads is one shorter now.
      if (state.phase === 'GUESSING') showGuessing(state, keepTimer(state));
      return;
    }
    if (state.phase === 'GUESSING') {
      if (!activeGuessers(state).length) return endTurn(state, 'Nobody left to guess');
      lockIfAgreed(state);
    }
  },
};

// ── Timers ─────────────────────────────────────────────────────────────────────

type Timer = { timerStart?: number; timerDuration?: number; autoAdvanceAt?: number; autoAdvanceAction?: string };

function timer(seconds: number, action: string): Timer {
  const now = Date.now();
  return { timerStart: now, timerDuration: seconds, autoAdvanceAt: now + seconds * 1000, autoAdvanceAction: action };
}

/** While the host is still moving people, the board doesn't start on its own: the clock gets back to at least TEAMS_SETTLE_TIME. */
function settleTimer(state: GameState): Timer {
  const left = ((state.hostData?.autoAdvanceAt ?? 0) - Date.now()) / 1000;
  return left >= TEAMS_SETTLE_TIME ? keepTimer(state) : timer(TEAMS_SETTLE_TIME, 'BEGIN_CLUES');
}

/** The clock as it is, for a screen that changes mid-phase (a swap, a guess, the AI's clue arriving). */
function keepTimer(state: GameState): Timer {
  const { timerStart, timerDuration, autoAdvanceAt, autoAdvanceAction } = state.hostData || {};
  return { timerStart, timerDuration, autoAdvanceAt, autoAdvanceAction };
}

// ── What the screens see ───────────────────────────────────────────────────────

/** The board everyone sees: a card's owner only once it's turned over (or the game is over). */
const publicBoard = (state: GameState, all = false) =>
  data(state).board.map((c) => ({ word: c.word, owner: c.revealed || all ? c.owner : null, by: c.revealed ? c.by ?? null : null }));

function common(state: GameState) {
  const d = data(state);
  return {
    teams: d.teams,
    givers: d.givers,
    startTeam: d.startTeam,
    turnTeam: d.turnTeam,
    turn: d.turn,
    momentum: d.momentum ?? [0, 0],
    remaining: remaining(state),
    board: publicBoard(state, state.phase === 'GAME_OVER'),
  };
}

/** The AI's clue as it may be shown now: during play only whether it has one; the clue itself at the end. */
function aiView(rec: ClueTurn, all = false) {
  if (rec.ai.status === 'pending') return { pending: true };
  if (rec.ai.status !== 'done' || !rec.ai.clue) return null;
  if (!all) return { ready: true };
  return { clue: rec.ai.clue.clue, count: rec.ai.clue.count, words: rec.ai.clue.words };
}

/** What a turn's human clue scored: words found for it, up to its number. */
export const humanScore = (rec: Pick<ClueTurn, 'correct' | 'count'>) => Math.min(rec.correct, rec.count);
/** What the AI's clue for the same board would have scored: the team's words it meant. */
export const aiScore = (rec: Pick<ClueTurn, 'ai'>) => (rec.ai.status === 'done' && rec.ai.clue ? rec.ai.clue.words.length : 0);
/** Who took a turn in Humans vs Machine (null when there was no clue or no AI clue). */
export function versus(rec: Pick<ClueTurn, 'clue' | 'correct' | 'count' | 'ai'>): 'human' | 'ai' | null {
  if (!rec.clue || rec.ai.status !== 'done' || !rec.ai.clue) return null;
  return humanScore(rec) > 0 && humanScore(rec) >= aiScore(rec) ? 'human' : 'ai';
}

function turnView(state: GameState, rec: ClueTurn, all = false) {
  return {
    turn: rec.turn,
    team: rec.team,
    giverId: rec.giverId,
    giverName: nameOf(state, rec.giverId),
    clue: rec.clue,
    count: rec.count,
    picks: rec.picks,
    correct: rec.correct,
    outcome: rec.outcome,
    momentum: Boolean(rec.momentum),
    ai: aiView(rec, all),
    ...(all ? { vs: versus(rec), humanScore: humanScore(rec), aiScore: aiScore(rec) } : {}),
  };
}

/** Each phone: its team and job, and the key if it's a clue-giver (or the game is over). */
function phoneData(state: GameState, pid: string, phase: string, extra: Record<string, unknown> = {}) {
  const d = data(state);
  const team = teamOf(state, pid);
  const isGiver = team !== null && d.givers[team] === pid;
  // Not while crews are still being picked: a giver the host swaps out must not have seen it.
  const showKey = (isGiver && state.phase !== 'TEAMS') || state.phase === 'GAME_OVER';
  const sawKey = (d.formerGivers || []).includes(pid);
  return { phase, team, isGiver, sawKey, key: showKey ? d.board.map((c) => c.owner) : null, ...extra };
}

function showTeams(state: GameState, t: Timer) {
  state.phase = 'TEAMS';
  state.hostData = { ...common(state), message: 'Pick your crews', ...t };
  for (const pid of state.playerOrder) state.playerData[pid] = phoneData(state, pid, 'TEAMS');
}

function startTurn(state: GameState) {
  const d = data(state);
  const team = d.turnTeam;
  if (!seated(state, d.teams[team]).length) return gameOver(state, other(team), `${teamLabel(team)} left the game`);
  d.votes = {};
  // A team that can't play this turn (no giver, or nobody left to guess) passes at once rather than wait out the clocks.
  if (!ensureGiver(state, team) || !activeGuessers(state).length) {
    d.history.push(newTurn(state, null, 0));
    return endTurn(state, `${teamLabel(team)} have nobody left to guess`);
  }
  d.guessesLeft = 0;
  d.reads = {};
  d.calls = {};
  showClue(state, timer(d.turn > 1 ? LATER_CLUE_TIME : CLUE_TIME, 'CLUE_TIMEOUT'));
}

function showClue(state: GameState, t: Timer) {
  const d = data(state);
  const team = d.turnTeam;
  state.phase = 'CLUE';
  const callers = callersOf(state);
  const giverId = d.givers[team];
  state.hostData = { ...common(state), giverId, giverName: nameOf(state, giverId), message: `${teamLabel(team)}: ${nameOf(state, giverId)} is thinking of a clue`, calls: { in: callers.filter((pid) => d.calls?.[pid] !== undefined).length, of: callers.length }, ...t };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = phoneData(state, pid, pid === giverId ? 'CLUE' : 'WATCH', { canCall: callers.includes(pid), myCall: d.calls?.[pid] ?? null });
  }
}

function newTurn(state: GameState, clue: string | null, count: number): ClueTurn {
  const d = data(state);
  return { turn: d.turn, team: d.turnTeam, giverId: d.givers[d.turnTeam], clue, count, picks: [], correct: 0, outcome: '', ai: { status: 'off' } };
}

function acceptClue(state: GameState, clue: string, count: number) {
  const d = data(state);
  const rec = newTurn(state, clue, count);
  d.history.push(rec);
  // The extra guess a team earned by reading the other one well, spent on this clue.
  d.guessesLeft = count + 1 + (d.momentum?.[d.turnTeam] ?? 0);
  rec.called = callersOf(state).filter((pid) => d.calls?.[pid] === Math.min(count, TOP_CALL));
  for (const pid of rec.called) state.players[pid].score += CALL_POINTS;
  if (d.momentum) d.momentum[d.turnTeam] = 0;
  d.votes = {};
  d.reads = {};
  if (!activeGuessers(state).length) return endTurn(state, 'Nobody left to guess');
  if (state.aiOwner) {
    rec.ai = { status: 'pending' };
    // Not awaited: the turn goes on, and the AI's clue lands whenever it's ready.
    const { roomCode } = state;
    const { gameId, turn } = d;
    void askAiForClue(clueBoardFor(state, d.turnTeam), state.aiOwner)
      .then((ai) => applyAiClue(roomCode, gameId, turn, ai))
      .catch((error) => console.warn('Clue Crew AI clue was not saved:', error instanceof Error ? error.message : error));
  }
  showGuessing(state, timer(GUESS_TIME, 'END_GUESSING'));
}

/** The board as the AI sees it for one team. */
export function clueBoardFor(state: GameState, team: Team): ClueBoard {
  const live = data(state).board.filter((c) => !c.revealed);
  return {
    ours: live.filter((c) => c.owner === team).map((c) => c.word),
    theirs: live.filter((c) => c.owner === other(team)).map((c) => c.word),
    blanks: live.filter((c) => c.owner === 'blank').map((c) => c.word),
    trap: live.find((c) => c.owner === 'trap')?.word ?? null,
    used: data(state).board.filter((c) => c.revealed).map((c) => c.word),
  };
}

function showGuessing(state: GameState, t: Timer) {
  const d = data(state);
  state.phase = 'GUESSING';
  const guessers = activeGuessers(state);
  const proposals: Record<number, string[]> = {};
  for (const pid of guessers) {
    const v = d.votes[pid];
    if (v !== undefined) (proposals[v] ||= []).push(pid);
  }
  const rec = currentTurn(state)!;
  const readers = readersOf(state);
  state.hostData = {
    ...common(state),
    // How many reads are in, never what they are; `open` while nobody is pointing.
    reads: { in: readers.filter((pid) => d.reads?.[pid] !== undefined).length, of: readers.length, open: !Object.keys(d.votes).length },
    called: rec.called ?? [],
    giverId: rec.giverId,
    giverName: nameOf(state, rec.giverId),
    clue: rec.clue,
    count: rec.count,
    guessesLeft: d.guessesLeft,
    picks: rec.picks,
    proposals,
    guessers,
    needed: Math.floor(waitingFor(state, guessers).length / 2) + 1,
    message: `${teamLabel(d.turnTeam)}: ${rec.clue} ${rec.count}`,
    ...t,
  };
  for (const pid of state.playerOrder) {
    state.playerData[pid] = phoneData(state, pid, guessers.includes(pid) ? 'GUESSING' : 'WATCH', { myPick: d.votes[pid] ?? null, canRead: readers.includes(pid), myRead: d.reads?.[pid] ?? null });
  }
}

/** A card (or PASS) locks in once most of the team's guessers who are here point at it. */
function lockIfAgreed(state: GameState) {
  const d = data(state);
  const guessers = activeGuessers(state);
  const needed = Math.floor(waitingFor(state, guessers).length / 2) + 1;
  const tally = new Map<number, string[]>();
  for (const pid of guessers) {
    const v = d.votes[pid];
    if (v !== undefined) tally.set(v, [...(tally.get(v) || []), pid]);
  }
  const [choice, voters] = [...tally.entries()].sort((a, b) => b[1].length - a[1].length)[0] || [];
  if (choice === undefined || !voters || voters.length < needed) {
    showGuessing(state, keepTimer(state));
    return;
  }
  d.votes = {};
  if (choice === PASS) endTurn(state, currentTurn(state)?.picks.length ? 'Stopped while ahead' : 'Passed');
  else reveal(state, choice, voters);
}

function reveal(state: GameState, index: number, voters: string[]) {
  const d = data(state);
  const team = d.turnTeam;
  const card = d.board[index];
  const rec = currentTurn(state)!;
  card.revealed = true;
  card.by = team;
  // Whoever saw it coming.
  const readers = readersOf(state).filter((pid) => d.reads?.[pid] === index);
  for (const pid of readers) {
    delete d.reads![pid];
    state.players[pid].score += READ_POINTS;
    bumpStat(state, 'reads', pid);
  }
  rec.picks.push({ index, word: card.word, owner: card.owner, readers });
  const left = remaining(state);

  if (card.owner === team) {
    rec.correct++;
    d.guessesLeft--;
    for (const pid of seated(state, d.teams[team])) state.players[pid].score += CORRECT_POINTS;
    for (const pid of voters) bumpStat(state, 'cracked', pid);
    bumpStat(state, 'clueHits', rec.giverId);
    if (left[team] === 0) return gameOver(state, team, `${teamLabel(team)} found all their words!`);
    if (d.guessesLeft <= 0) return endTurn(state, 'Out of guesses');
    return showGuessing(state, keepTimer(state));
  }
  if (card.owner === 'trap') {
    for (const pid of voters) bumpStat(state, 'trap', pid);
    return gameOver(state, other(team), `${teamLabel(team)} hit the trap: ${card.word.toUpperCase()}!`);
  }
  if (card.owner === other(team)) {
    if (left[other(team)] === 0) return gameOver(state, other(team), `${teamLabel(team)} turned over ${teamLabel(other(team))}’ last word!`);
    return endTurn(state, `${card.word.toUpperCase()} belongs to ${teamLabel(other(team))}`);
  }
  return endTurn(state, `${card.word.toUpperCase()} is a blank`);
}

function endTurn(state: GameState, outcome: string) {
  const rec = currentTurn(state);
  if (rec) {
    rec.outcome = outcome;
    // As many right reads as they have readers (two at least): they've got the measure of the other team.
    const right = rec.picks.reduce((n, p) => n + (p.readers?.length ?? 0), 0);
    rec.momentum = right >= Math.max(2, readersOf(state).length);
    if (rec.momentum) (data(state).momentum ||= [0, 0])[other(rec.team)] = 1;
  }
  showTurnResult(state, timer(RESULT_TIME, 'NEXT_TURN'));
}

function showTurnResult(state: GameState, t: Timer) {
  const rec = currentTurn(state)!;
  state.phase = 'TURN_RESULT';
  const result = turnView(state, rec);
  state.hostData = { ...common(state), result, message: rec.outcome, ...t };
  for (const pid of state.playerOrder) state.playerData[pid] = phoneData(state, pid, 'TURN_RESULT');
}

/** A clue that scored at least as many as the AI's would have (see the rule at the top). */
const beatAi = (rec: ClueTurn) => versus(rec) === 'human';

function gameOver(state: GameState, winner: Team, reason: string) {
  const d = data(state);
  d.winner = winner;
  d.reason = reason;
  const rec = currentTurn(state);
  if (rec) rec.outcome = reason;
  for (const pid of seated(state, d.teams[winner])) state.players[pid].score += WIN_POINTS;
  for (const t of d.history) if (beatAi(t)) bumpStat(state, 'beatAi', t.giverId);
  showGameOver(state, timer(GAME_OVER_TIME, 'SHOW_FINAL'));
}

function showGameOver(state: GameState, t: Timer) {
  const d = data(state);
  state.phase = 'GAME_OVER';
  state.hostData = {
    ...common(state),
    winner: d.winner,
    reason: d.reason,
    history: d.history.map((rec) => turnView(state, rec, true)),
    versus: {
      humans: d.history.filter((rec) => versus(rec) === 'human').length,
      machine: d.history.filter((rec) => versus(rec) === 'ai').length,
    },
    message: d.reason,
    ...t,
  };
  for (const pid of state.playerOrder) state.playerData[pid] = phoneData(state, pid, 'GAME_OVER');
}

/** The AI's clue for one turn has come back (or come to nothing): put it on the room. */
async function applyAiClue(roomCode: string, gameId: string, turn: number, clue: AiClue | null) {
  const { updateRoom } = await import('../engine');
  await updateRoom(roomCode, (state) => {
    if (state.gameType !== 'clue-crew' || state.gameData?.gameId !== gameId) return false;
    const rec = data(state).history.find((t) => t.turn === turn);
    if (!rec || rec.ai.status !== 'pending') return false;
    rec.ai = clue ? { status: 'done', clue } : { status: 'off' };
    // Anything on screen that shows it is redrawn; the clock is left alone.
    if (state.phase === 'TURN_RESULT' && data(state).turn === turn) showTurnResult(state, keepTimer(state));
    if (state.phase === 'GAME_OVER') {
      if (beatAi(rec)) bumpStat(state, 'beatAi', rec.giverId);
      showGameOver(state, keepTimer(state));
    }
    return true;
  });
}
