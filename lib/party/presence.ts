import type { GameState, Player } from './types';

/**
 * How long a dropped phone still counts as in the game. Phones close their
 * live connection whenever the screen locks, so a player who glances away for
 * a few seconds must not be skipped (and handed "Too slow!"). Past this, rounds
 * stop waiting on them; the phase timers cover anything in between.
 */
export const DISCONNECT_GRACE_MS = 20_000;

/** Whether a round should still wait for this player. */
export function isPresent(player: Player | undefined, now = Date.now()): boolean {
  if (!player || player.left) return false;
  if (player.connected !== false) return true;
  return typeof player.disconnectedAt === 'number' && now - player.disconnectedAt < DISCONNECT_GRACE_MS;
}

/**
 * The players a phase waits on before moving on early: everyone in `ids` who
 * is still present. If nobody is (everyone's phone dropped), wait on all of
 * them so the game doesn't race ahead on its own; the phase timer ends it.
 */
export function waitingFor(state: GameState, ids: string[], now = Date.now()): string[] {
  const present = ids.filter((pid) => isPresent(state.players[pid], now));
  if (present.length) return present;
  const seated = ids.filter((pid) => state.players[pid] && !state.players[pid].left);
  return seated.length ? seated : ids;
}

// ─── The VIP in phones-only rooms ──────────────────────────────────────────────
// With no TV, one phone holds the host controls (Start, Skip, Next). If that
// player leaves, or their phone is gone past the grace period, the room would
// have nobody to press Start, so the role passes to the next connected player in
// join order. The player who created the room takes it back when they return.

function giveVip(state: GameState, id: string, reason: 'left' | 'away' | 'back' | 'claimed', now: number) {
  for (const p of Object.values(state.players)) if (p.isVip) p.isVip = false;
  state.vipId = id;
  state.players[id].isVip = true;
  state.vipNotice = { id, name: state.players[id].name, reason, at: now };
}

const connectedNow = (p: Player | undefined) => !!p && !p.left && p.connected !== false;

/**
 * Hand the VIP role on if it needs to be (phones-only rooms only). Returns whether it changed,
 * so the caller knows to save.
 */
export function ensureVip(state: GameState, now = Date.now()): boolean {
  if (!state.settings?.phonesOnly) return false;
  const owner = state.vipOwnerId ? state.players[state.vipOwnerId] : undefined;
  if (owner && state.vipId !== owner.id && connectedNow(owner)) {
    giveVip(state, owner.id, 'back', now);
    return true;
  }
  const current = state.vipId ? state.players[state.vipId] : undefined;
  if (current && isPresent(current, now)) return false;
  const next = state.playerOrder.find((pid) => pid !== state.vipId && connectedNow(state.players[pid]));
  if (!next) return false;
  giveVip(state, next, current && !current.left ? 'away' : 'left', now);
  return true;
}

/** Make `id` the VIP because they hold the host token (they created the room). */
export function claimVip(state: GameState, id: string, now = Date.now()) {
  state.vipOwnerId = id;
  if (state.vipId === id && state.players[id]?.isVip) return;
  const hadOther = Boolean(state.vipId && state.vipId !== id && state.players[state.vipId]);
  giveVip(state, id, 'back', now);
  // The very first VIP needs no announcement.
  if (!hadOther) delete state.vipNotice;
}

// ─── The phone controller in TV rooms ──────────────────────────────────────────
// A TV room is run from the TV, but nobody wants to walk to it with a mouse. The TV
// shows a "control from my phone" QR code; whoever scans it becomes the VIP and gets
// Start, Skip, Pause and the settings on their phone. The TV keeps every control too.
// Unlike phones-only rooms the role never moves on by itself (the TV is always there):
// it changes only when someone else scans the code.

/** Make player `id` the controller of a TV room (they sent the TV's control code). */
export function takeController(state: GameState, id: string, now = Date.now()) {
  if (state.vipId === id && state.players[id]?.isVip) return;
  giveVip(state, id, 'claimed', now);
}
