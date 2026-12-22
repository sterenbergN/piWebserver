import { partyEmitter } from './emitter';
import { teamNeedle, type LiveDials } from './mind-meter';
import type { GameState } from './types';

// Mind Meter's needle while thumbs are moving. A room of 15 phones sends about 70 moves a second,
// so they stay in memory (on globalThis, like reactions) and never take the room's lock or touch
// its file. Only locking in goes through the game (SUBMIT_DIAL). The TV and phones get a small
// `dials` event, at most every PUSH_MS however many phones are moving.
//
// The room file is the truth for who may move: it's read when a round is first seen and again
// every CHECK_MS, not per move. After a restart the memory is empty and is rebuilt from the locked
// spots; phones resend their own spot every few seconds, so the rest come back by themselves.

/** The TV and the phones hear about moves at most this often. */
export const PUSH_MS = 200;
/** How long a round's phase, players and pause are trusted before reading the room again. */
export const CHECK_MS = 2_000;
/** A phone sends every 220 ms or so (LIVE_SEND_MS); this allows a little bunching, and no flood. */
const BURST = 5;
const REFILL_PER_SEC = 8;
/** One squirm every so often, so it can't be tapped faster the warmer the room gets. */
const SQUIRM_GAP_MS = 2_500;
/** Rounds nobody has touched for this long belong to rooms that are gone. */
const STALE_MS = 60 * 60 * 1000;

interface Round {
  round: number;
  open: boolean;
  paused: boolean;
  giverId: string;
  guessers: Set<string>;
  /** Secret key → player id, so a move needn't read the room to know who sent it. */
  keys: Map<string, string>;
  spots: Map<string, number>;
  locked: Set<string>;
  /** Each phone's newest move, so one that arrives late can't undo it. */
  seen: Map<string, number>;
  buckets: Map<string, { tokens: number; at: number }>;
  squirms: number;
  squirmAt: number;
  checkedAt: number;
  pushedAt: number;
  pushTimer?: ReturnType<typeof setTimeout>;
}

const rounds: Map<string, Round> = ((globalThis as unknown as { partyLiveDials?: Map<string, Round> }).partyLiveDials ||= new Map());
const reads: Map<string, Promise<GameState | null>> = ((globalThis as unknown as { partyLiveDialReads?: Map<string, Promise<GameState | null>> }).partyLiveDialReads ||= new Map());

const isDialing = (state: GameState) => state.gameType === 'wavelength' && state.phase === 'DIALING';
const guessersOf = (state: GameState) =>
  state.playerOrder.filter((pid) => pid !== state.gameData?.psychicId && state.players[pid] && !state.players[pid].left);

/** Who's in, who's giving the clue, and whether the clock is stopped, as the room has it. */
function readSeats(r: Round, state: GameState, now: number) {
  r.checkedAt = now;
  r.paused = Boolean(state.paused);
  r.giverId = state.gameData.psychicId;
  r.guessers = new Set(guessersOf(state));
  r.keys = new Map(Object.entries(state.playerKeys || {}).filter(([, pid]) => state.players[pid] && !state.players[pid].left));
  for (const pid of [...r.spots.keys()]) if (!r.guessers.has(pid)) r.spots.delete(pid);
}

/** Who's locked. Only the game's own actions change this, so it's never taken from a re-read file (which could be a save behind). */
function readLocks(r: Round, state: GameState) {
  r.locked = new Set();
  for (const [pid, value] of Object.entries((state.gameData.dials || {}) as Record<string, number>)) {
    if (!r.guessers.has(pid)) continue;
    r.locked.add(pid);
    r.spots.set(pid, value);
  }
}

/** Start a round with an empty meter (or, after a restart, with the locked spots). */
export function openLiveDials(state: GameState, now = Date.now()) {
  dropLiveDials(state.roomCode);
  for (const [code, r] of rounds) if (now - r.checkedAt > STALE_MS) dropLiveDials(code);
  const r: Round = {
    round: state.gameData.round, open: true, paused: false, giverId: '', guessers: new Set(), keys: new Map(),
    spots: new Map(), locked: new Set(), seen: new Map(), buckets: new Map(), squirms: 0, squirmAt: 0, checkedAt: now, pushedAt: 0,
  };
  readSeats(r, state, now);
  readLocks(r, state);
  rounds.set(state.roomCode, r);
  return r;
}

/** This room's memory of the round it's on, made from the room if there's none. */
function current(state: GameState): Round {
  const r = rounds.get(state.roomCode);
  return r && r.round === state.gameData.round ? r : openLiveDials(state);
}

/** Someone locked, unlocked or left: bring the memory in line and tell the screens. */
export function syncLiveDials(state: GameState) {
  if (!isDialing(state)) return;
  const r = current(state);
  readSeats(r, state, Date.now());
  readLocks(r, state);
  push(state.roomCode, r);
}

/** Someone let go of their lock: their spot stays where it was, and moves again. */
export function releaseLiveDial(state: GameState, pid: string, value: number) {
  const r = current(state);
  r.spots.set(pid, value);
  syncLiveDials(state);
}

/** Everyone's spot as the round ends: what they locked, else where they had it. No more moves after this. */
export function settleLiveDials(state: GameState): Record<string, number> {
  const r = current(state);
  readSeats(r, state, Date.now());
  readLocks(r, state);
  r.open = false;
  clearTimeout(r.pushTimer);
  r.pushTimer = undefined;
  return Object.fromEntries(r.spots);
}

/** Forget a room (it closed). */
export function dropLiveDials(code: string) {
  clearTimeout(rounds.get(code)?.pushTimer);
  rounds.delete(code);
}

function view(r: Round): LiveDials {
  return { round: r.round, at: Date.now(), needle: teamNeedle([...r.spots.values()]), spots: Object.fromEntries(r.spots), squirms: r.squirms };
}

/** The meter as it stands, for a screen that has just loaded or reconnected. Null outside the guessing. */
export function liveDialsOf(state: GameState): LiveDials | null {
  return isDialing(state) ? view(current(state)) : null;
}

/** The `dials` event's payload. */
export function liveDialsEvent(code: string): LiveDials | null {
  const r = rounds.get(code);
  return r?.open ? view(r) : null;
}

function push(code: string, r: Round) {
  if (r.pushTimer) return;
  const fire = () => {
    r.pushTimer = undefined;
    r.pushedAt = Date.now();
    partyEmitter.emit(`dials-${code}`);
  };
  const wait = r.pushedAt + PUSH_MS - Date.now();
  if (wait <= 0) { fire(); return; }
  r.pushTimer = setTimeout(fire, wait);
  (r.pushTimer as { unref?: () => void }).unref?.();
}

function allowed(r: Round, pid: string, now: number): boolean {
  const b = r.buckets.get(pid) || { tokens: BURST, at: now };
  b.tokens = Math.min(BURST, b.tokens + ((now - b.at) / 1000) * REFILL_PER_SEC);
  b.at = now;
  r.buckets.set(pid, b);
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

export const isLiveDialAction = (type: string) => type === 'SUBMIT_DIAL_LIVE' || type === 'SUBMIT_SQUIRM';

/** How this reaches the room without importing the engine (which imports the game). */
export interface RoomAccess {
  read: (code: string) => Promise<GameState | null>;
  resolveKey: (state: GameState, key: string) => string | null;
}

/**
 * A thumb moved (SUBMIT_DIAL_LIVE { value, n }), or the clue-giver squirmed (SUBMIT_SQUIRM). `n`
 * rises with each move a phone sends. A move that's too late, too fast or from the wrong player is
 * dropped without an error: the phone's next one, or its lock, puts it right.
 */
export async function liveDialAction(code: string, key: string, action: Record<string, unknown>, room: RoomAccess): Promise<{ success: boolean; error?: string }> {
  let r = rounds.get(code);
  let pid = r?.keys.get(key);
  if (!r || !pid || Date.now() - r.checkedAt > CHECK_MS || r.paused) {
    // Phones arriving together share one read.
    let read = reads.get(code);
    if (!read) {
      read = room.read(code).finally(() => reads.delete(code));
      reads.set(code, read);
    }
    const state = await read;
    if (!state) return { success: false, error: 'Room not found' };
    const who = room.resolveKey(state, key);
    if (!who || !state.players[who] || state.players[who].left) return { success: false, error: 'You are not in this room' };
    if (!isDialing(state)) return { success: true };
    r = rounds.get(code);
    // The memory can be ahead of a read that started before the last save: never go back a round.
    if (r && r.round > state.gameData.round) return { success: true };
    if (!r || r.round < state.gameData.round) r = openLiveDials(state);
    else readSeats(r, state, Date.now());
    r.keys.set(key, who);
    pid = who;
  }
  if (!r.open || r.paused) return { success: true };
  const now = Date.now();

  if (action.type === 'SUBMIT_SQUIRM') {
    if (pid !== r.giverId || now - r.squirmAt < SQUIRM_GAP_MS) return { success: true };
    r.squirmAt = now;
    r.squirms++;
    push(code, r);
    return { success: true };
  }

  const { value, n } = action;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) return { success: false, error: 'Not on the meter' };
  if (!r.guessers.has(pid) || r.locked.has(pid)) return { success: true };
  const order = typeof n === 'number' && Number.isFinite(n) ? n : now;
  if (order < (r.seen.get(pid) ?? 0) || !allowed(r, pid, now)) return { success: true };
  r.seen.set(pid, order);
  const spot = Math.round(value);
  if (r.spots.get(pid) === spot) return { success: true };
  r.spots.set(pid, spot);
  push(code, r);
  return { success: true };
}
