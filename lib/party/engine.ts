import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { GameState, GameType, Reaction } from './types';
import { emitStateUpdate, partyEmitter } from './emitter';
import { writeJsonAtomic } from '@/lib/json-store';
import { fakerLogic } from './games/the-faker';
import { quipClashLogic } from './games/quip-clash';
import { triviaDeathLogic } from './games/trivia-death';
import { bracketBattlesLogic } from './games/bracket-battles';
import { readySetBetLogic } from './games/ready-set-bet';
import { spyfallLogic } from './games/spyfall';
import { herdMentalityLogic } from './games/herd-mentality';
import { wavelengthLogic } from './games/wavelength';
import { bluffClashLogic } from './games/bluff-clash';
import { emojiTelephoneLogic } from './games/emoji-telephone';
import { kartClashLogic } from './games/kart-clash';
import { addHeckle, debateDuelLogic } from './games/debate-duel';
import { clueCrewLogic } from './games/clue-crew';
import { getKartSimulation, revokeKartPlayer, setKartPaused, stopKartSimulation } from './kart-physics';
import { GAME_CATALOG, GAME_INFO, MODE_PICKER, ROUND_PICKER, gameMode } from './catalog';
import { MAX_AUDIENCE, activeAudienceVote, recordAudienceVote } from './audience';
import { computeAwards } from './awards';
import { AVATARS, PLAYER_COLORS, isAvatar, isReaction } from './avatars';
import { canPause, isKartRace, pauseGame, resumeGame } from './pause';
import { getPrompts, listPacks, loadHouseholdSeen, rememberHouseholdSeen } from './prompts';
import { DISCONNECT_GRACE_MS, claimVip, ensureVip, takeController } from './presence';
import { doneMap } from './progress';
import { buildResult, isCutShort } from './hall';
import { recordPlay } from './hall-store';
import { dropLiveDials, isLiveDialAction, liveDialAction, liveDialsOf } from './live-dials';
import { RULES_MS, nextGameVote, rulesMoment, suggestNextGames, wantsRules } from './next-game';

const DATA_DIR = path.join(process.cwd(), '.data', 'party');
const ROOM_CODE_RE = /^[A-Z]{4}$/;
/** Rooms untouched for this long are deleted when a new room is created. */
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_PLAYERS = 16;
const MAX_NAME_LENGTH = 16;
/** Free-text answers are capped so one player can't flood everyone's screen. */
const MAX_TEXT_LENGTH = 120;

export const GAME_TYPES: GameType[] = [
  'quip-clash',
  'the-faker',
  'trivia-death',
  'bracket-battles',
  'ready-set-bet',
  'spyfall',
  'herd-mentality',
  'wavelength',
  'bluff-clash',
  'emoji-telephone',
  'kart-clash',
  'debate-duel',
  'clue-crew',
];

type GameLogic = {
  onStart: (state: GameState, ...args: any[]) => Promise<void> | void;
  processAction: (state: GameState, playerId: string, action: any) => Promise<void> | void;
  /**
   * A player left or was kicked mid-game (they're already marked `left`). The game should drop
   * them from whatever it was waiting on and move on if everyone left is now done, or void the
   * round if the player was essential (the spy, the Faker, a debater, a clue giver).
   */
  onPlayerLeft?: (state: GameState, playerId: string) => Promise<void> | void;
};

const LOGIC: Record<GameType, GameLogic> = {
  'quip-clash': quipClashLogic,
  'the-faker': fakerLogic,
  'trivia-death': triviaDeathLogic,
  'bracket-battles': bracketBattlesLogic,
  'ready-set-bet': readySetBetLogic,
  'spyfall': spyfallLogic,
  'herd-mentality': herdMentalityLogic,
  'wavelength': wavelengthLogic,
  'bluff-clash': bluffClashLogic,
  'emoji-telephone': emojiTelephoneLogic,
  'kart-clash': kartClashLogic,
  'debate-duel': debateDuelLogic,
  'clue-crew': clueCrewLogic,
};

/** Minimum players needed to start each game. */
export const MIN_PLAYERS = Object.fromEntries(GAME_CATALOG.map((g) => [g.id, g.minPlayers])) as Record<GameType, number>;

export function normalizeRoomCode(roomCode: unknown): string | null {
  const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
  return ROOM_CODE_RE.test(code) ? code : null;
}

function roomPath(roomCode: string) {
  return path.join(DATA_DIR, `${roomCode}.json`);
}

// ─── Per-room lock ─────────────────────────────────────────────────────────────
// Every action is read → modify → write. Players tend to submit at the same
// moment (the timer runs out, everyone taps), and without serialization those
// concurrent writes silently drop each other's answers.

const roomLocks = new Map<string, Promise<unknown>>();

async function withRoomLock<R>(roomCode: string, fn: () => Promise<R>): Promise<R> {
  const previous = roomLocks.get(roomCode) || Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  roomLocks.set(roomCode, tail);
  try {
    return await run;
  } finally {
    if (roomLocks.get(roomCode) === tail) roomLocks.delete(roomCode);
  }
}

// ─── Process memory ────────────────────────────────────────────────────────────
// Timers, reactions and the "already recovered" list live in memory. They're kept on
// globalThis so a dev hot reload (or a second route chunk in production) shares them
// instead of starting over and treating every room as if the server had restarted.

type PartyMemory = {
  autoTimers: Map<string, ReturnType<typeof setTimeout>>;
  vipTimers: Map<string, ReturnType<typeof setTimeout>>;
  /** Rooms this process has read or written since it started (see recoverAfterRestart). */
  liveRooms: Set<string>;
  reactions: Map<string, Reaction[]>;
  /** The household memory of seen prompts as this process last saved it, per room. */
  seenSaved: Map<string, string>;
  lastReactionId: number;
};
const memory: PartyMemory = ((globalThis as unknown as { partyMemory?: PartyMemory }).partyMemory ||= {
  autoTimers: new Map(),
  vipTimers: new Map(),
  liveRooms: new Set(),
  reactions: new Map(),
  seenSaved: new Map(),
  lastReactionId: 0,
});

// ─── Storage ───────────────────────────────────────────────────────────────────

async function readRoom(code: string): Promise<GameState | null> {
  try {
    const data = await fs.readFile(roomPath(code), 'utf-8');
    return JSON.parse(data);
  } catch {
    return null;
  }
}

/**
 * A room file this process didn't write was left by an earlier run (a restart or an install).
 * Its timers died with that process and so did every live connection, so: mark everyone
 * disconnected as of now (their reconnecting streams set them back; anyone who doesn't come
 * back is skipped after the grace period, and can rejoin by name), and re-arm the phase timer
 * (it fires straight away if the deadline already passed; a paused room keeps its deadline out
 * of hostData, so it stays paused). Returns whether anything changed.
 */
export function recoverAfterRestart(state: GameState, now = Date.now()): boolean {
  let changed = false;
  for (const p of Object.values(state.players)) {
    if (!p.left && p.connected !== false) {
      p.connected = false;
      p.disconnectedAt = now;
      changed = true;
    }
  }
  for (const a of Object.values(state.audience || {})) {
    if (a.connected) { a.connected = false; changed = true; }
  }
  return changed;
}

/** Read a room while holding its lock, recovering it first if it's from an earlier run. */
async function loadLocked(code: string): Promise<GameState | null> {
  const state = await readRoom(code);
  if (!state || memory.liveRooms.has(code)) return state;
  memory.liveRooms.add(code);
  if (recoverAfterRestart(state)) {
    await writeState(state);
    emitStateUpdate(code);
  }
  scheduleAutoAdvance(state);
  if (state.settings?.phonesOnly) scheduleVipCheck(code);
  recordHall(state);
  return state;
}

export async function getGameState(roomCode: string): Promise<GameState | null> {
  const code = normalizeRoomCode(roomCode);
  if (!code) return null;
  if (memory.liveRooms.has(code)) return readRoom(code);
  return withRoomLock(code, () => loadLocked(code));
}

async function writeState(state: GameState) {
  // Atomic write: live streams read this file constantly and must never see
  // a half-written JSON document. writeJsonAtomic also retries the rename that
  // Windows refuses while a stream is reading the room.
  await writeJsonAtomic(roomPath(state.roomCode), state);
}

export async function saveGameState(state: GameState): Promise<void> {
  state.updatedAt = Date.now();
  prepareNextGameVote(state);
  prepareHallResult(state);
  memory.liveRooms.add(state.roomCode);
  await writeState(state);
  scheduleAutoAdvance(state);
  emitStateUpdate(state.roomCode);
  recordHall(state);
  await saveHouseholdSeen(state);
}

/**
 * On reaching the final results, note what the hall of fame will keep of this game. It's saved with
 * the room, so what happens next (someone leaving, scores reset, a restart) can't change or lose it.
 */
function prepareHallResult(state: GameState) {
  const { play } = state;
  if (!play || play.done || play.result) return;
  try {
    if (isCutShort(state)) play.cut = true;
    if (state.phase !== 'FINAL_RESULTS') return;
    const built = buildResult(state, Date.now());
    if (built) Object.assign(play, built);
    else play.done = true;
  } catch (error) {
    // The final show matters more than its record.
    console.error('Party: could not work out a result for the hall of fame', error);
    play.done = true;
  }
}

/** Send a waiting result to the hall of fame. Not awaited: the room's lock is held here. */
function recordHall(state: GameState) {
  const { play, roomCode } = state;
  if (!play?.result || play.done) return;
  void recordPlay(play, (beat) => updateRoom(roomCode, (room) => {
    if (room.play?.id !== play.id || room.play.done) return false;
    room.play = { id: play.id, done: true, ...(beat ? { beat } : {}) };
  }));
}

/** Keep the household's memory of seen prompts up to date when a room's changes. */
async function saveHouseholdSeen(state: GameState) {
  if (!state.seen) return;
  const json = JSON.stringify(state.seen);
  if (memory.seenSaved.get(state.roomCode) === json) return;
  memory.seenSaved.set(state.roomCode, json);
  await rememberHouseholdSeen(state.seen).catch((error) => console.error('Party: could not save the seen prompts', error));
}

/**
 * Change a room outside of an action, such as a background result arriving (Clue
 * Crew's AI clue), under the room's lock so it can't overwrite a move made meanwhile.
 * `change` returns false to leave the room as it was. Resolves whether it was saved.
 */
export async function updateRoom(roomCode: string, change: (state: GameState) => boolean | void): Promise<boolean> {
  const code = normalizeRoomCode(roomCode);
  if (!code) return false;
  return withRoomLock(code, async () => {
    const state = await loadLocked(code);
    if (!state || change(state) === false) return false;
    await saveGameState(state);
    return true;
  });
}

/** Room files are named by their 4-letter code; anything else in the folder isn't a room. */
const ROOM_FILE_RE = /^[A-Z]{4}\.json$/;
/** Leftovers of an atomic write cut short (a power cut mid-save); never read, safe to drop once old. */
const TEMP_FILE_RE = /\.tmp$/;
/** A temp file older than this can't belong to a save still in progress. */
const TEMP_TTL_MS = 10 * 60 * 1000;

async function pruneStaleRooms() {
  try {
    const now = Date.now();
    for (const file of await fs.readdir(DATA_DIR)) {
      const isRoom = ROOM_FILE_RE.test(file);
      if (!isRoom && !TEMP_FILE_RE.test(file)) continue;
      const full = path.join(DATA_DIR, file);
      const stat = await fs.stat(full).catch(() => null);
      if (stat && stat.mtimeMs < now - (isRoom ? ROOM_TTL_MS : TEMP_TTL_MS)) await fs.unlink(full).catch(() => {});
    }
  } catch {
    // Directory missing — nothing to prune.
  }
}

// ─── Server-side auto-advance ──────────────────────────────────────────────────
// Timed phases store `autoAdvanceAt` + `autoAdvanceAction`. The server fires
// them itself so a sleeping host tab can't stall the game; the host page's own
// timer is only a fallback. Either way the action carries the deadline it was
// scheduled for, and a stale one (from an earlier round) is ignored.

const autoTimers = memory.autoTimers;

function scheduleAutoAdvance(state: GameState) {
  const existing = autoTimers.get(state.roomCode);
  if (existing) clearTimeout(existing);
  autoTimers.delete(state.roomCode);

  const at = state.hostData?.autoAdvanceAt;
  const type = state.hostData?.autoAdvanceAction;
  if (typeof at !== 'number' || typeof type !== 'string') return;

  const timer = setTimeout(() => {
    autoTimers.delete(state.roomCode);
    processAction(state.roomCode, state.hostId, { type, deadline: at }).catch((error) =>
      console.error('Party auto-advance failed:', error)
    );
  }, Math.max(250, at - Date.now()));
  // Don't keep the process alive just for a party timer.
  (timer as { unref?: () => void }).unref?.();
  autoTimers.set(state.roomCode, timer);
}

// ─── VIP hand-over (phones-only rooms) ─────────────────────────────────────────
// A VIP whose phone dropped is still the VIP for the grace period (see presence.ts).
// Once that runs out with nobody having reconnected them, the next connected player
// takes over. Nothing else would notice the time passing, so a timer checks.

function scheduleVipCheck(code: string, delay = DISCONNECT_GRACE_MS + 250) {
  const existing = memory.vipTimers.get(code);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    memory.vipTimers.delete(code);
    checkVip(code).catch((error) => console.error('Party VIP check failed:', error));
  }, delay);
  (timer as { unref?: () => void }).unref?.();
  memory.vipTimers.set(code, timer);
}

/** Hand the VIP role on if its holder has gone (exported for tests). Resolves whether it changed. */
export async function checkVip(roomCode: string): Promise<boolean> {
  return updateRoom(roomCode, (state) => ensureVip(state));
}

// ─── Rooms & players ───────────────────────────────────────────────────────────

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O, easier to read on a TV
  return Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
}

export async function createRoom(gameType: GameType, options?: { phonesOnly?: boolean; rounds?: number; aiOwner?: GameState['aiOwner'] }): Promise<{ roomCode: string; hostId: string }> {
  if (!GAME_TYPES.includes(gameType)) throw new Error('Unknown game type');
  if (options?.phonesOnly && GAME_INFO[gameType].tvOnly) throw new Error(`${GAME_INFO[gameType].name} needs a TV`);
  await pruneStaleRooms();

  let roomCode = generateRoomCode();
  for (let i = 0; i < 20 && (await getGameState(roomCode)); i++) roomCode = generateRoomCode();

  const hostId = `HOST_${crypto.randomBytes(8).toString('hex')}`;
  const settings: GameState['settings'] = {};
  if (options?.phonesOnly) settings.phonesOnly = true;
  if (typeof options?.rounds === 'number' && Number.isFinite(options.rounds)) {
    const r = Math.round(options.rounds);
    if (r >= 1 && r <= 5) settings.rounds = r;
  }
  const initialState: GameState = {
    roomCode,
    gameType,
    phase: 'LOBBY',
    players: {},
    playerOrder: [],
    hostId,
    hostData: {},
    playerData: {},
    settings: Object.keys(settings).length > 0 ? settings : undefined,
    // A TV room's "control from my phone" code (phones-only rooms have no TV to show it).
    ...(options?.phonesOnly ? {} : { controlToken: newControlToken() }),
    ...(options?.aiOwner ? { aiOwner: options.aiOwner } : {}),
    updatedAt: Date.now(),
  };
  // Start from what the household has already seen, so this party doesn't repeat the last one.
  const seen = await loadHouseholdSeen();
  if (Object.keys(seen).length) {
    initialState.seen = seen;
    memory.seenSaved.set(roomCode, JSON.stringify(seen));
  }

  await saveGameState(initialState);
  return { roomCode, hostId };
}

/** The secret in a TV room's "control from my phone" QR code (see takeController). */
function newControlToken() {
  return crypto.randomBytes(16).toString('hex');
}

/** Whether `given` is this room's control code. Compared in constant time; never matches a room without one. */
export function isControlToken(state: GameState, given: unknown): boolean {
  if (typeof given !== 'string' || !state.controlToken) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(state.controlToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const COLORS: readonly string[] = PLAYER_COLORS;

export function sanitizePlayerName(name: unknown): string {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';
}

/** Who's joining, as the server knows them: the account their session is signed in to, if any. */
export type Joiner = { userId?: string | null; /** They'd rather not be kept in the hall of fame. */ asGuest?: boolean };

/** Tie a seat to whoever just took it. A rejoin counts afresh: anyone can type the name of a player who dropped. */
function seatPerson(state: GameState, playerId: string, who: Joiner = {}) {
  const people = { ...(state.people ?? {}) };
  delete people[playerId];
  if (who.asGuest) people[playerId] = { unnamed: true };
  else if (who.userId) {
    // One seat per account: a second phone plays as a guest, unless it's replacing one that's gone.
    const other = Object.keys(people).find((pid) => people[pid].userId === who.userId);
    const held = other && state.players[other]?.connected && !state.players[other].left;
    if (!held) {
      if (other) delete people[other];
      people[playerId] = { userId: who.userId };
    }
  }
  state.people = people;
}

export type JoinResult =
  | { playerId: string; rejoined?: boolean; audience?: boolean }
  | { error: string; audienceAvailable?: boolean };

/** Players can join in the lobby and on the final results (for the next game); not mid-game. */
const JOINABLE_PHASES = new Set(['LOBBY', 'FINAL_RESULTS']);

/** Players in their seats (not left). */
const seatedCount = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left).length;

export async function joinRoom(
  roomCode: string,
  playerName: string,
  options: { asAudience?: boolean; avatar?: unknown; hostId?: string; fromAudience?: string; who?: Joiner } = {},
): Promise<JoinResult> {
  const code = normalizeRoomCode(roomCode);
  if (!code) return { error: 'Room codes are 4 letters' };

  return withRoomLock(code, async () => {
    const state = await loadLocked(code);
    if (!state) return { error: 'Room not found' };
    // Rooms made before the phone controller get a control code (saved with the join).
    if (!state.settings?.phonesOnly && !state.controlToken) state.controlToken = newControlToken();

    // An audience member stepping up to play keeps their name and gives up their audience seat.
    const fromAudienceId = options.fromAudience ? resolveAudienceKey(state, options.fromAudience) : null;
    if (options.fromAudience && !fromAudienceId) return { error: 'You are no longer in this audience' };
    const name = fromAudienceId ? state.audience![fromAudienceId].name : sanitizePlayerName(playerName);
    if (!name) return { error: 'Enter a nickname' };
    const holdsHostToken = Boolean(options.hostId && options.hostId === state.hostId);

    const existing = Object.values(state.players).find((p) => !p.left && p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      // Let a player who lost their tab get back in (same name, not currently connected).
      if (!existing.connected && !fromAudienceId) {
        existing.connected = true;
        delete existing.disconnectedAt;
        seatPerson(state, existing.id, options.who);
        // The room's creator takes the VIP controls back (phones-only rooms).
        if (holdsHostToken) claimVip(state, existing.id);
        const key = Object.keys(state.playerKeys || {}).find((k) => state.playerKeys![k] === existing.id) || newPlayerKey(state, existing.id);
        await saveGameState(state);
        return { playerId: key, rejoined: true };
      }
      return { error: 'Name already taken' };
    }

    if (options.asAudience && !fromAudienceId) return joinAudience(state, name);
    if (!JOINABLE_PHASES.has(state.phase)) return { error: 'This game has already started', audienceAvailable: true };
    if (seatedCount(state) >= MAX_PLAYERS) return { error: `Room is full (${MAX_PLAYERS} players)`, audienceAvailable: true };
    if (Object.values(state.audience || {}).some((a) => a.id !== fromAudienceId && a.name.toLowerCase() === name.toLowerCase())) {
      return { error: 'Name already taken' };
    }
    if (fromAudienceId) removeAudienceMember(state, fromAudienceId);

    const playerId = `P_${crypto.randomBytes(6).toString('hex')}`;
    const usedColors = new Set(Object.values(state.players).filter((p) => !p.left).map((p) => p.avatarColor));
    const color = COLORS.find((c) => !usedColors.has(c)) || COLORS[state.playerOrder.length % COLORS.length];

    // Characters are unique per room: take the one asked for if it's free.
    const usedAvatars = new Set(Object.values(state.players).filter((p) => !p.left).map((p) => p.avatar));
    const avatar = isAvatar(options.avatar) && !usedAvatars.has(options.avatar)
      ? options.avatar
      : AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS[state.playerOrder.length % AVATARS.length];
    state.players[playerId] = { id: playerId, name, score: 0, connected: true, avatarColor: color, avatar };
    state.playerOrder.push(playerId);
    seatPerson(state, playerId, options.who);
    if (holdsHostToken) claimVip(state, playerId);
    // A phones-only room whose VIP has gone gets one as soon as someone is here.
    else ensureVip(state);
    const key = newPlayerKey(state, playerId);
    await saveGameState(state);
    return { playerId: key };
  });
}

function removeAudienceMember(state: GameState, audienceId: string) {
  delete state.audience?.[audienceId];
  if (state.audienceKeys) {
    for (const [k, aid] of Object.entries(state.audienceKeys)) if (aid === audienceId) delete state.audienceKeys[k];
  }
  if (state.audienceVote?.votes) delete state.audienceVote.votes[audienceId];
}

async function joinAudience(state: GameState, name: string): Promise<JoinResult> {
  const audience = (state.audience ||= {});
  const existing = Object.values(audience).find((a) => a.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (existing.connected) return { error: 'Name already taken' };
    existing.connected = true;
    const key = Object.keys(state.audienceKeys || {}).find((k) => state.audienceKeys![k] === existing.id) || newAudienceKey(state, existing.id);
    await saveGameState(state);
    return { playerId: key, rejoined: true, audience: true };
  }
  if (Object.keys(audience).length >= MAX_AUDIENCE) return { error: 'The audience is full' };
  const id = `A_${crypto.randomBytes(6).toString('hex')}`;
  audience[id] = { id, name, connected: true, score: 0 };
  const key = newAudienceKey(state, id);
  await saveGameState(state);
  return { playerId: key, audience: true };
}

function newAudienceKey(state: GameState, audienceId: string) {
  const key = `AK_${crypto.randomBytes(12).toString('hex')}`;
  state.audienceKeys = { ...(state.audienceKeys || {}), [key]: audienceId };
  return key;
}

export function resolveAudienceKey(state: GameState, key: string | null | undefined): string | null {
  if (!key || !state.audienceKeys) return null;
  const id = state.audienceKeys[key];
  return id && state.audience?.[id] ? id : null;
}

/** Check whether a saved player/audience key or host token is still valid in an active room. */
export async function checkRoomSeat(
  roomCode: unknown,
  opts: { playerKey?: string | null; audience?: boolean; hostId?: string | null },
): Promise<{ valid: boolean }> {
  const code = normalizeRoomCode(roomCode);
  if (!code) return { valid: false };
  const state = await getGameState(code);
  if (!state) return { valid: false };
  if (opts.hostId) return { valid: state.hostId === opts.hostId };
  if (opts.playerKey) {
    if (opts.audience) return { valid: !!resolveAudienceKey(state, opts.playerKey) };
    const pid = resolvePlayerKey(state, opts.playerKey);
    return { valid: !!(pid && state.players[pid] && !state.players[pid].left) };
  }
  return { valid: true };
}

/** What an audience member's phone shows: the open poll (if any) and their own vote. */
export function audienceView(state: GameState, audienceId: string) {
  const poll = activeAudienceVote(state);
  const me = state.audience![audienceId];
  const members = Object.values(state.audience || {});
  return {
    roomCode: state.roomCode,
    gameType: state.gameType,
    phase: state.phase,
    me,
    paused: !!state.paused,
    players: Object.values(state.players).map(({ id, name, score, avatarColor }) => ({ id, name, score, avatarColor })),
    audienceSize: members.length,
    audienceLeaders: members.filter((m) => m.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(({ name, score }) => ({ name, score })),
    poll: poll ? { key: poll.key, prompt: poll.prompt, choices: poll.choices, myChoice: poll.votes[audienceId] ?? null } : null,
    /** Between games there's a seat for them: they can play the next one (see joinRoom's fromAudience). */
    canJoinGame: JOINABLE_PHASES.has(state.phase) && seatedCount(state) < MAX_PLAYERS
      && !Object.values(state.players).some((p) => !p.left && p.name.toLowerCase() === me.name.toLowerCase()),
    /** Debate Duel: someone is mid-pitch and can be heckled. */
    heckle: state.gameType === 'debate-duel' && state.phase === 'PITCH'
      ? { speaker: state.players[state.hostData?.speakerId]?.name || 'The speaker', proposition: (state.hostData?.words || []).join(' ') }
      : null,
    updatedAt: state.updatedAt,
  };
}

export async function setAudienceConnected(roomCode: string, audienceId: string, connected: boolean) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  await withRoomLock(code, async () => {
    const state = await loadLocked(code);
    const member = state?.audience?.[audienceId];
    if (!state || !member || member.connected === connected) return;
    member.connected = connected;
    await saveGameState(state);
  });
}

function newPlayerKey(state: GameState, playerId: string) {
  const key = `K_${crypto.randomBytes(12).toString('hex')}`;
  state.playerKeys = { ...(state.playerKeys || {}), [key]: playerId };
  return key;
}

/** The player id a secret key belongs to (rooms from before keys existed used the id itself). */
export function resolvePlayerKey(state: GameState, key: string | null | undefined): string | null {
  if (!key) return null;
  if (state.playerKeys) return state.playerKeys[key] ?? null;
  return state.players[key] ? key : null;
}

/** Room settings kept in gameData that the TV lobby shows; everything else there is the game's secrets. */
const TV_GAME_DATA_KEYS = ['targetRounds', 'format', 'totalRaces', 'heatSize', 'aiBots', 'speedClass', 'itemsMode', 'laps', 'botLevel', 'baseScores'] as const;

/**
 * State as sent to the host screen: everything except credentials, accounts, who voted for what, and
 * the game's own data. `gameData` and `playerData` hold answers, roles, the spy's place and
 * the Clue Crew key, so the TV gets only the lobby settings and a `done` tick per player.
 */
export function hostView(state: GameState) {
  const { playerKeys: _keys, audienceKeys: _audienceKeys, audienceVote: _poll, audience, studyDeck: _deck, seen: _seen, aiOwner: _aiOwner, people: _people, play, gameData, playerData: _playerData, ...rest } = state;
  const poll = activeAudienceVote(state);
  const tvGameData: Record<string, unknown> = {};
  for (const k of TV_GAME_DATA_KEYS) if (gameData?.[k] !== undefined) tvGameData[k] = gameData[k];
  return {
    ...rest,
    gameData: tvGameData,
    reactions: recentReactions(state.roomCode),
    ...(state.gameType === 'wavelength' ? { liveDials: liveDialsOf(state) } : {}),
    pausable: canPause(state),
    startBlocked: state.phase === 'LOBBY' ? startBlockedBy(state) : null,
    done: state.phase === 'LOBBY' ? {} : doneMap(state),
    audienceSize: Object.keys(audience || {}).length,
    audienceVote: poll ? { prompt: poll.prompt, voteCount: Object.keys(poll.votes).length } : null,
    audienceLeaders: Object.values(audience || {}).filter((m) => m.score > 0).sort((a, b) => b.score - a.score).slice(0, 3),
    awards: state.phase === 'FINAL_RESULTS' ? computeAwards(state) : null,
    /** A new season leader or a record, for after the podium. Public player ids only. */
    hallBeat: (state.phase === 'FINAL_RESULTS' && play?.beat) || null,
    /** The phones' vote for the next game: tallies only, never who voted for what. */
    nextGameVote: state.phase === 'FINAL_RESULTS' ? nextGameVote(state) : null,
  };
}

/**
 * On reaching the final results, pick the games the phones can vote for next (kept for the whole
 * results screen, so a vote never points at an option that changed). Called on every save, since
 * each game moves itself to FINAL_RESULTS.
 */
function prepareNextGameVote(state: GameState) {
  if (state.phase !== 'FINAL_RESULTS' || Array.isArray(state.gameData?.nextGameOptions)) return;
  state.gameData = { ...(state.gameData || {}), nextGameOptions: suggestNextGames(state), nextVotes: {} };
}

/** Put a host's own study questions in a new room (under the room's lock, so a join landing meanwhile isn't lost). */
export async function setStudyDeck(roomCode: string, deck: NonNullable<GameState['studyDeck']>, study: { count: number; seconds: number }) {
  const code = normalizeRoomCode(roomCode);
  if (!code) throw new Error('Room not found');
  const saved = await updateRoom(code, (state) => {
    state.studyDeck = deck;
    state.settings = { ...(state.settings || {}), study };
  });
  if (!saved) throw new Error('Room not found');
}

/** Mark a player's live connection state (called by the player stream). */
export async function setPlayerConnected(roomCode: string, playerId: string, connected: boolean) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  await withRoomLock(code, async () => {
    const state = await loadLocked(code);
    const player = state?.players[playerId];
    if (!state || !player || player.connected === connected) return;
    player.connected = connected;
    // Games keep waiting on a dropped phone for a short grace period (see presence.ts).
    if (connected) delete player.disconnectedAt;
    else player.disconnectedAt = Date.now();
    // Phones-only rooms: the creator coming back takes VIP back; a VIP who drops gets the
    // grace period, then a check hands the role on if they haven't come back.
    ensureVip(state);
    if (!connected && state.vipId === playerId && state.settings?.phonesOnly) scheduleVipCheck(code);
    await saveGameState(state);
  });
}

// ─── Actions ───────────────────────────────────────────────────────────────────

/** Actions a player may send. Everything else (timers, next, force) is host-only. */
function isPlayerAction(type: string) {
  return (
    type.startsWith('SUBMIT_') ||
    type === 'VOTE_TRACK' ||
    type === 'PLACE_BET' ||
    type === 'LEAVE_ROOM' ||
    type === 'UPDATE_PROFILE' ||
    type === 'CALL_VOTE' ||
    type === 'SPY_GUESS_LOCATION' ||
    type === 'KART_INPUT' ||
    type === 'SET_KART_CUSTOMIZATION' ||
    type === 'VOTE_NEXT_GAME'
  );
}

/** Trim free-text fields in an action so they stay within display limits. */
function sanitizeAction(action: Record<string, any>) {
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(action)) {
    clean[key] = typeof value === 'string' ? value.slice(0, MAX_TEXT_LENGTH) : value;
  }
  return clean;
}

const REACTION_GAP_MS = 600;
const MAX_REACTIONS = 30;

/** The room's recent reactions for the TV to animate (newest last). In memory only. */
export function recentReactions(roomCode: string): Reaction[] {
  return memory.reactions.get(roomCode) || [];
}

/**
 * The last few seconds of reactions for a phone, in a room with no TV to float them on (undefined
 * in a room with one). Their age is judged here: a phone's own clock can be minutes out.
 */
export function phoneReactions(state: GameState | null): Reaction[] | undefined {
  if (!state?.settings?.phonesOnly) return undefined;
  return recentReactions(state.roomCode).filter((r) => Date.now() - r.at < 5000);
}

function addReaction(roomCode: string, from: string, emoji: unknown): boolean {
  if (!isReaction(emoji)) return false;
  const list = memory.reactions.get(roomCode) || [];
  const now = Date.now();
  const last = [...list].reverse().find((r) => r.from === from);
  if (last && now - last.at < REACTION_GAP_MS) return false;
  // Ids keep rising across restarts (a TV skips ids it has already shown).
  memory.lastReactionId = Math.max(memory.lastReactionId + 1, now);
  memory.reactions.set(roomCode, [...list, { id: memory.lastReactionId, from, emoji, at: now }].slice(-MAX_REACTIONS));
  return true;
}

/**
 * A phone threw an emoji at the TV. Reading the room only to check who's asking, it never takes
 * the room's lock or writes the room: the TV's stream gets a small `reactions` event instead.
 */
async function submitReaction(code: string, actorKey: string, emoji: unknown): Promise<{ success: boolean; error?: string }> {
  const state = await getGameState(code);
  if (!state) return { success: false, error: 'Room not found' };
  let from: string | null = null;
  if (actorKey === state.hostId) from = state.hostId;
  else {
    const pid = resolvePlayerKey(state, actorKey);
    if (pid && state.players[pid] && !state.players[pid].left) from = pid;
    else from = resolveAudienceKey(state, actorKey);
  }
  if (!from) return { success: false, error: 'You are not in this room' };
  // Mind Meter: a 🔥 or 💀 from the clue-giver would say hot or cold. They have their own (SUBMIT_SQUIRM).
  if (state.gameType === 'wavelength' && state.phase === 'DIALING' && from === state.gameData?.psychicId) return { success: true };
  // Rate-limited; a dropped reaction isn't an error worth showing.
  if (addReaction(code, from, emoji)) partyEmitter.emit(`reactions-${code}`);
  return { success: true };
}

/**
 * Why the current game can't start with this many players (too many for it), or null. The
 * message says what to do, since the host sees it as is.
 */
export function startBlockedBy(state: Pick<GameState, 'gameType' | 'playerOrder' | 'players'>): string | null {
  const info = GAME_INFO[state.gameType];
  const count = state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left).length;
  if (!info || count <= info.maxPlayers) return null;
  const extra = count - info.maxPlayers;
  return `${info.name} takes up to ${info.maxPlayers} players and ${count} are in. Remove ${extra} (they can join the audience) or pick another game.`;
}

/** Whether `playerId` is the active VIP host for this room. */
export function isVipPlayer(state: GameState, playerId: string | null | undefined): boolean {
  if (!playerId) return false;
  const p = state.players[playerId];
  if (!p || p.left) return false;
  return (Boolean(state.vipId) && p.id === state.vipId) || p.isVip === true;
}

function purgePlayer(state: GameState, target: string) {
  revokeKartPlayer(state.roomCode, target);
  delete state.players[target];
  delete state.playerData[target];
  delete state.people?.[target];
  if (state.playerKeys) {
    for (const [k, pid] of Object.entries(state.playerKeys)) if (pid === target) delete state.playerKeys[k];
  }
  if (state.vipId === target) delete state.vipId;
  state.playerOrder = state.playerOrder.filter((pid) => pid !== target);
}

function removePlayerFromRoom(state: GameState, target: string) {
  if (!state.players[target]) return;
  revokeKartPlayer(state.roomCode, target);
  // The rules moment comes before the game begins, so a leaver then just goes, as in the lobby.
  if (state.phase === 'LOBBY' || state.phase === 'FINAL_RESULTS' || state.phase === 'RULES') {
    purgePlayer(state, target);
  } else {
    state.players[target].connected = false;
    state.players[target].left = true;
    state.players[target].isVip = false;
    if (state.playerKeys) {
      for (const [k, pid] of Object.entries(state.playerKeys)) if (pid === target) delete state.playerKeys[k];
    }
  }
}

/** Let the running game react to a player leaving (see GameLogic.onPlayerLeft). */
async function afterPlayerLeft(state: GameState, playerId: string) {
  if (state.phase === 'LOBBY' || state.phase === 'FINAL_RESULTS' || state.phase === 'RULES' || !state.players[playerId]?.left) return;
  await LOGIC[state.gameType].onPlayerLeft?.(state, playerId);
}

function updateProfile(
  state: GameState,
  actor: { playerId?: string; audienceId?: string },
  action: Record<string, any>,
): { success: boolean; error?: string } {
  const hasName = action.name !== undefined;
  const hasAvatar = action.avatar !== undefined;
  if (!hasName && !hasAvatar) return { success: false, error: 'Nothing to update' };

  let nextName: string | undefined;
  if (hasName) {
    nextName = sanitizePlayerName(action.name);
    if (!nextName) return { success: false, error: 'Enter a nickname' };
    const lower = nextName.toLowerCase();
    const playerConflict = Object.values(state.players).some(
      (p) => !p.left && p.id !== actor.playerId && p.name.toLowerCase() === lower,
    );
    const audienceConflict = Object.values(state.audience || {}).some(
      (a) => a.id !== actor.audienceId && a.name.toLowerCase() === lower,
    );
    if (playerConflict || audienceConflict) return { success: false, error: 'Name already taken' };
  }

  if (actor.playerId && state.players[actor.playerId]) {
    if (hasAvatar) {
      if (!isAvatar(action.avatar)) return { success: false, error: 'Invalid character' };
      const avatarTaken = Object.values(state.players).some(
        (p) => !p.left && p.id !== actor.playerId && p.avatar === action.avatar,
      );
      if (avatarTaken) return { success: false, error: 'Character already taken' };
      state.players[actor.playerId].avatar = action.avatar;
    }
    if (nextName) {
      const oldName = state.players[actor.playerId].name;
      state.players[actor.playerId].name = nextName;
      // Only a poll of players shows names; in an answer poll the choice id is the author's,
      // and its label is their answer, which a rename must leave alone.
      if (state.audienceVote?.choicesArePlayers) {
        for (const c of state.audienceVote.choices) {
          if (c.id !== actor.playerId) continue;
          c.label = c.label === oldName ? nextName : c.label.replace(oldName, nextName);
        }
      }
    }
    return { success: true };
  }

  if (actor.audienceId && state.audience?.[actor.audienceId]) {
    if (nextName) state.audience[actor.audienceId].name = nextName;
    return { success: true };
  }

  return { success: false, error: 'Not in this room' };
}

function resetToLobby(state: GameState) {
  stopKartSimulation(state.roomCode);
  for (const pid of [...state.playerOrder]) {
    if (state.players[pid]?.left) purgePlayer(state, pid);
  }
  state.phase = 'LOBBY';
  delete state.paused;
  state.hostData = {};
  state.playerData = {};
  state.gameData = {
    targetRounds: state.gameData?.targetRounds,
    format: state.gameData?.format,
    totalRaces: state.gameData?.totalRaces,
    heatSize: state.gameData?.heatSize,
    aiBots: state.gameData?.aiBots,
    speedClass: state.gameData?.speedClass,
    itemsMode: state.gameData?.itemsMode,
    laps: state.gameData?.laps,
    botLevel: state.gameData?.botLevel,
    customizations: state.gameData?.customizations,
    clueGivers: state.gameData?.clueGivers,
  };
  state.audienceVote = null;
  delete state.play;
}

/** Remove players who left, then say why the current game can't start now (or null if it can). */
function cannotStart(state: GameState): string | null {
  for (const pid of [...state.playerOrder]) {
    if (state.players[pid]?.left) purgePlayer(state, pid);
  }
  const min = MIN_PLAYERS[state.gameType];
  if (state.playerOrder.length < min) return `Need at least ${min} players`;
  return startBlockedBy(state);
}

/**
 * Start: the first time a room plays a game, the TV shows its rules for RULES_MS (the RULES
 * phase, which arms no game timer), then BEGIN_GAME starts the game. Games the room has played
 * before, Kart Clash (its own setup), and `skipRules` start straight away.
 */
async function startGame(state: GameState, { skipRules = false } = {}): Promise<string | null> {
  const blocked = cannotStart(state);
  if (blocked) return blocked;
  if (!skipRules && wantsRules(state)) {
    state.phase = 'RULES';
    state.playerData = {};
    state.hostData = { rules: rulesMoment(state.gameType, gameMode(state.gameType, state.settings?.mode, state.playerOrder.length)), autoAdvanceAt: Date.now() + RULES_MS, autoAdvanceAction: 'BEGIN_GAME' };
    return null;
  }
  return beginGame(state);
}

/** Run the game's own start, snapshotting everyone's score so the results show this game's points. */
async function beginGame(state: GameState): Promise<string | null> {
  const blocked = cannotStart(state);
  if (blocked) return blocked;
  const baseScores: Record<string, number> = {};
  for (const pid of state.playerOrder) baseScores[pid] = state.players[pid]?.score || 0;
  await LOGIC[state.gameType].onStart(state);
  state.gameData = { ...(state.gameData || {}), baseScores };
  // Room codes come round again, so the game's id has its own random part.
  state.play = { id: `${state.roomCode}-${crypto.randomBytes(8).toString('hex')}` };
  const played = state.settings?.playedGames || [];
  if (!played.includes(state.gameType)) state.settings = { ...(state.settings || {}), playedGames: [...played, state.gameType] };
  return null;
}

/** Point the room at another game, back in its lobby. */
function switchGame(state: GameState, gameType: GameType) {
  state.gameType = gameType;
  resetToLobby(state);
  // Rounds are picked per game: another game's pick would mean something else here.
  if (state.settings) {
    delete state.settings.rounds;
    delete state.settings.mode;
  }
  delete state.gameData.targetRounds;
}

export async function processAction(roomCode: string, actorKey: string, rawAction: any): Promise<{ success: boolean; error?: string }> {
  const code = normalizeRoomCode(roomCode);
  if (!code) return { success: false, error: 'Invalid room code' };
  if (!rawAction || typeof rawAction !== 'object' || typeof rawAction.type !== 'string') {
    return { success: false, error: 'Invalid action' };
  }
  const action = sanitizeAction(rawAction);

  // Reactions are kept in memory and never touch the room file or its lock, so a burst of
  // taps can't hold up anyone's answer.
  if (action.type === 'SUBMIT_REACTION') return submitReaction(code, actorKey, action.emoji);
  // Nor do Mind Meter's thumbs, which send several moves a second each.
  if (isLiveDialAction(action.type)) return liveDialAction(code, actorKey, action, { read: getGameState, resolveKey: resolvePlayerKey });

  return withRoomLock(code, async () => {
    const state = await loadLocked(code);
    if (!state) return { success: false, error: 'Room not found' };

    const isHostToken = actorKey === state.hostId;
    const resolvedPlayerId = isHostToken ? null : resolvePlayerKey(state, actorKey);
    const isVip = Boolean(resolvedPlayerId && isVipPlayer(state, resolvedPlayerId));
    const isHost = isHostToken || isVip;
    const playerId = isHostToken ? state.hostId : resolvedPlayerId;
    if (!playerId) {
      const audienceId = resolveAudienceKey(state, actorKey);
      if (!audienceId) return { success: false, error: 'You are not in this room' };
      if (action.type === 'LEAVE_ROOM') {
        removeAudienceMember(state, audienceId);
        await saveGameState(state);
        return { success: true };
      }
      if (action.type === 'UPDATE_PROFILE') {
        const res = updateProfile(state, { audienceId }, action);
        if (res.success) await saveGameState(state);
        return res;
      }
      if (action.type === 'SUBMIT_HECKLE') {
        // Debate Duel: the audience heckles too. A dropped heckle (too soon) isn't an error.
        if (state.paused || !addHeckle(state, audienceId, state.audience![audienceId].name, action.text)) return { success: true };
        await saveGameState(state);
        return { success: true };
      }
      if (action.type !== 'AUDIENCE_VOTE') return { success: false, error: 'The audience can only vote' };
      if (state.paused) return { success: false, error: 'The game is paused' };
      if (!recordAudienceVote(state, audienceId, action.choice)) return { success: false, error: 'Voting is closed' };
      await saveGameState(state);
      return { success: true };
    }
    if (!isHostToken && (!state.players[playerId] || state.players[playerId].left)) return { success: false, error: 'Not in this room' };

    // A player scanned the TV's "control from my phone" code: they run the TV from their phone.
    if (action.type === 'CLAIM_CONTROLLER') {
      if (isHostToken) return { success: false, error: 'Join as a player to take the controls' };
      if (state.settings?.phonesOnly) return { success: false, error: 'This room is already run from a phone' };
      if (!isControlToken(state, action.token)) return { success: false, error: 'That control code is out of date. Scan the one on the TV again.' };
      takeController(state, playerId);
      // A fresh code for the TV: an old link (a photo of the TV, a phone's history) can't take it back.
      state.controlToken = newControlToken();
      await saveGameState(state);
      return { success: true };
    }

    if (!isHost && !isPlayerAction(action.type)) return { success: false, error: 'Only the host can do that' };
    // In a TV room the phone controller runs the games, but only the TV can shut the room.
    if (action.type === 'CLOSE_ROOM' && !isHostToken && !state.settings?.phonesOnly) {
      return { success: false, error: 'Only the TV can close the room' };
    }

    // Timer-driven actions carry the deadline they were scheduled for; ignore
    // them if the game has moved on since (e.g. everyone answered early).
    if (typeof action.deadline === 'number' && state.hostData?.autoAdvanceAt !== action.deadline) {
      return { success: true };
    }

    switch (action.type) {
      case 'LEAVE_ROOM':
        removePlayerFromRoom(state, playerId);
        await afterPlayerLeft(state, playerId);
        ensureVip(state);
        break;
      case 'UPDATE_PROFILE': {
        const res = updateProfile(state, { playerId }, action);
        if (!res.success) return res;
        break;
      }
      case 'CLOSE_ROOM': {
        stopKartSimulation(state.roomCode);
        for (const timers of [autoTimers, memory.vipTimers]) {
          const existingTimer = timers.get(state.roomCode);
          if (existingTimer) clearTimeout(existingTimer);
          timers.delete(state.roomCode);
        }
        memory.reactions.delete(state.roomCode);
        dropLiveDials(state.roomCode);
        memory.seenSaved.delete(state.roomCode);
        await fs.unlink(roomPath(state.roomCode)).catch(() => {});
        emitStateUpdate(state.roomCode);
        return { success: true };
      }
      case 'RESET_SCORES': {
        for (const p of Object.values(state.players)) p.score = 0;
        for (const a of Object.values(state.audience || {})) a.score = 0;
        if (state.gameData?.baseScores) {
          for (const pid of Object.keys(state.gameData.baseScores)) state.gameData.baseScores[pid] = 0;
        }
        break;
      }
      case 'START_GAME': {
        // A double-tapped Start must not reshuffle a game that's already running.
        if (state.phase !== 'LOBBY') return { success: false, error: 'The game has already started' };
        const blocked = await startGame(state, { skipRules: action.skipRules === true });
        if (blocked) return { success: false, error: blocked };
        break;
      }
      case 'BEGIN_GAME': {
        // The rules moment's timer, or Skip on the TV or the VIP's phone. A second tap is harmless.
        if (state.phase !== 'RULES') return { success: true };
        if (state.paused) return { success: false, error: 'The game is paused' };
        // Too few left after someone walked out during the rules: back to the lobby to sort it out.
        if (await beginGame(state)) resetToLobby(state);
        break;
      }
      case 'VOTE_NEXT_GAME': {
        if (state.phase !== 'FINAL_RESULTS') return { success: false, error: 'Voting for the next game is closed' };
        if (!state.players[playerId] || state.players[playerId].left) return { success: false, error: 'Only players vote for the next game' };
        if (!nextGameVote(state).options.includes(action.gameType)) return { success: false, error: 'That game isn’t on the list' };
        state.gameData = { ...(state.gameData || {}), nextVotes: { ...(state.gameData?.nextVotes || {}), [playerId]: action.gameType } };
        break;
      }
      case 'START_NEXT_GAME': {
        // The host or VIP starts the phones' pick with one tap.
        if (state.phase !== 'FINAL_RESULTS') return { success: false, error: 'The game isn’t over yet' };
        const pick = nextGameVote(state).leader;
        if (!pick) return { success: false, error: 'Nobody has voted yet' };
        if (pick === state.gameType) resetToLobby(state);
        else switchGame(state, pick);
        // If it can't start (too many players for it), the lobby says why.
        await startGame(state);
        break;
      }
      case 'PAUSE_GAME':
        // A double tap isn't a mistake worth showing.
        if (state.paused) return { success: true };
        if (!canPause(state)) return { success: false, error: 'This can’t be paused right now' };
        if (isKartRace(state) && !setKartPaused(state.roomCode, true)) return { success: false, error: 'The race is already over' };
        pauseGame(state);
        break;
      case 'RESUME_GAME':
        if (!state.paused) return { success: true };
        if (isKartRace(state)) setKartPaused(state.roomCode, false);
        resumeGame(state);
        break;
      case 'QUIT_GAME':
        resetToLobby(state);
        break;
      case 'PLAY_AGAIN':
        resetToLobby(state);
        break;
      case 'SWITCH_GAME': {
        if (!GAME_TYPES.includes(action.gameType)) return { success: false, error: 'Unknown game' };
        if (state.settings?.phonesOnly && GAME_INFO[action.gameType as GameType].tvOnly) return { success: false, error: 'That game needs a TV' };
        switchGame(state, action.gameType);
        break;
      }
      case 'SET_QUIP_ROUNDS': {
        const rounds = Math.round(Number(action.rounds));
        const most = Math.max(5, ...(ROUND_PICKER[state.gameType]?.options ?? []));
        if (!Number.isFinite(rounds) || rounds < 1 || rounds > most) return { success: false, error: `Rounds must be 1–${most}` };
        state.gameData = { ...(state.gameData || {}), targetRounds: rounds };
        state.settings = { ...(state.settings || {}), rounds };
        break;
      }
      case 'SET_GAME_MODE': {
        if (state.phase !== 'LOBBY') return { success: false, error: 'Pick that in the lobby' };
        if (!MODE_PICKER[state.gameType]?.some((m) => m.id === action.mode)) return { success: false, error: 'Unknown mode' };
        state.settings = { ...(state.settings || {}), mode: action.mode };
        break;
      }
      case 'SET_PACKS': {
        const known = new Set(listPacks(await getPrompts()).map((p) => p.id));
        const packs = Array.isArray(action.packs) ? [...new Set(action.packs.filter((id: unknown) => typeof id === 'string' && known.has(id)))] as string[] : [];
        if (packs.length === 0) return { success: false, error: 'Pick at least one pack' };
        state.settings = { ...(state.settings || {}), packs };
        break;
      }
      case 'CLEAR_STUDY_DECK': {
        delete state.studyDeck;
        if (state.settings) delete state.settings.study;
        break;
      }
      case 'KICK_PLAYER': {
        const target = String(action.targetId || '');
        if (!state.players[target]) return { success: false, error: 'Player not found' };
        removePlayerFromRoom(state, target);
        await afterPlayerLeft(state, target);
        ensureVip(state);
        break;
      }
      default: {
        // The server restarted during a paused race: it's rerun from the grid, which waits for everyone
        // anyway. Still paused, it would never come back: the TV has no race to show a Resume button on.
        if (state.paused && playerId === state.hostId && action.type === 'RECOVER_KART_RACE' && isKartRace(state) && !getKartSimulation(state.roomCode)) resumeGame(state);
        // Nothing moves while the clock is stopped, including answers and Skip.
        if (state.paused) return { success: false, error: 'The game is paused' };
        // Verified VIP players running host-level actions execute with state.hostId
        const effectiveActorId = !isPlayerAction(action.type) && isVip ? state.hostId : playerId;
        await LOGIC[state.gameType].processAction(state, effectiveActorId, action);
      }
    }

    await saveGameState(state);
    return { success: true };
  });
}
