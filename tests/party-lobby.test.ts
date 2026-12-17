import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';

// The show-style TV lobby (fits 1-16 players on a 16:9 TV), the phone's lobby and controller
// bar, and the your-turn alert that stands in for vibration on iPhones.

let playerStream: typeof import('../lib/party/player-stream');
let lobby: typeof import('../components/party/TvLobby');
let phone: typeof import('../components/party/PhoneController');

test.before(async () => {
  await useTempDataDir();
  playerStream = await import('../lib/party/player-stream');
  lobby = await import('../components/party/TvLobby');
  phone = await import('../components/party/PhoneController');
});

// ─── The TV lobby ───────────────────────────────────────────────────────────

test('the avatar wall fits 1 to 16 players on a 16:9 TV without scrolling', () => {
  for (let n = 0; n <= 16; n++) {
    const { cols, rows, tile } = lobby.wallLayout(n, lobby.WALL_BOX.width, lobby.WALL_BOX.height);
    const seats = Math.max(n, 1);
    assert.ok(cols * rows >= seats, `${n}: every seat has a place`);
    assert.ok(cols * tile + (cols - 1) * lobby.WALL_GAP <= lobby.WALL_BOX.width + 1e-9, `${n}: fits across`);
    assert.ok(rows * tile * lobby.TILE_ASPECT + (rows - 1) * lobby.WALL_GAP <= lobby.WALL_BOX.height + 1e-9, `${n}: fits down`);
    assert.ok(tile >= 14, `${n}: tiles stay big enough to read from a couch (${tile.toFixed(1)}vh)`);
  }
  const few = lobby.wallLayout(2, lobby.WALL_BOX.width, lobby.WALL_BOX.height).tile;
  const many = lobby.wallLayout(16, lobby.WALL_BOX.width, lobby.WALL_BOX.height).tile;
  assert.ok(few > many, 'the wall shrinks tidily as people arrive');
});

function lobbyState(count: number, extra: Record<string, unknown> = {}) {
  const state = makeState('quip-clash', count) as any;
  return { ...state, audienceSize: 2, startBlocked: null, controlToken: 'abc', ...extra };
}

const show = { prefs: { music: true, sfx: true, voice: true }, setPrefs: () => {}, soundOn: false, enableSound: () => {}, unlockSoundQuietly: () => {} };

function renderLobby(state: any) {
  return renderToStaticMarkup(createElement(lobby.default, {
    state, sendAction: async () => true, show, onRequestQuit: () => {}, onShowRules: () => {},
  }));
}

test('the TV lobby: start bar, code, audience count, and the reason Start is blocked', () => {
  const ready = renderLobby(lobbyState(3));
  assert.match(ready, /Start the show 🔊/);
  assert.match(ready, /ABCD/);
  assert.match(ready, /2 in the audience/);
  assert.match(ready, /Quip Clash/);
  assert.match(ready, /3–8/);
  assert.ok(!/class="tv-start[^"]*"[^>]*disabled/.test(ready), 'enabled with enough players');

  const few = renderLobby(lobbyState(2));
  assert.match(few, /disabled/);
  assert.match(few, /Need at least 3 players/);

  const blocked = renderLobby(lobbyState(9, { startBlocked: 'Quip Clash takes up to 8 players and 9 are in.' }));
  assert.match(blocked, /takes up to 8 players/);

  const controlled = renderLobby(lobbyState(3, { vipId: 'p1' }));
  assert.match(controlled, /Player 1/);
  assert.match(controlled, /🎮/);
});

// ─── The phone lobby ────────────────────────────────────────────────────────

function phoneState(count: number, me: string, extra: Record<string, unknown> = {}) {
  const state = makeState('quip-clash', count);
  const payload = playerStream.buildPlayerPayload(state, me) as any;
  return { ...payload, ...extra, me: { ...payload.me, ...(extra.me as object || {}) } };
}

function renderPhone(state: any) {
  return renderToStaticMarkup(createElement(phone.default, {
    state, roomCode: 'ABCD', secondsLeft: null, pct: 100,
    sendAction: async () => true, sendHostAction: async () => true, onCloseRoom: () => {}, onShowRules: () => {},
  }));
}

test('the controller\'s phone says so and has a big Start; others wait for them by name', () => {
  const vip = renderPhone(phoneState(3, 'p0', { vipId: 'p0', me: { isVip: true } }));
  assert.match(vip, /You’re the controller/);
  assert.match(vip, /Start Quip Clash/);
  assert.match(vip, /Settings/);

  const other = renderPhone(phoneState(3, 'p1', { vipId: 'p0' }));
  assert.match(other, /Waiting for Player 0 to start/);
  assert.ok(!/You’re the controller/.test(other));
  assert.ok(!/Start Quip Clash/.test(other));
  assert.match(other, /How to play/i);

  const nobody = renderPhone(phoneState(3, 'p1'));
  assert.match(nobody, /Waiting for the host to start/);
});

test('in a game the controller gets a compact Pause / Skip / Lobby bar, nobody else does', () => {
  const playing = { phase: 'PROMPTING', pausable: true, autoAdvanceAction: 'FORCE_VOTING' };
  const vip = renderPhone(phoneState(3, 'p0', { ...playing, vipId: 'p0', me: { isVip: true } }));
  assert.match(vip, /Pause/);
  assert.match(vip, /Skip/);
  assert.match(vip, /Lobby/);
  const other = renderPhone(phoneState(3, 'p1', { ...playing, vipId: 'p0' }));
  assert.ok(!/Skip/.test(other) && !/Pause/.test(other));
});

// ─── Your-turn alerts (iPhones can't vibrate: flash + tick instead) ──────────

test('the your-turn alert fires once per new input screen, never on opening the page', async () => {
  const { nextTurnAlert } = await import('../components/party/PhoneExtras');
  let last: string | null = null;
  const step = (key: string | null, needsInput: boolean) => { const r = nextTurnAlert(last, key, needsInput); last = r.last; return r.alert; };
  assert.equal(step('LOBBY|', false), false, 'the first screen is just the page opening');
  assert.equal(step('PROMPTING|q1', true), true, 'a new screen that needs an answer');
  assert.equal(step('PROMPTING|q1', true), false, 'the same screen again (a stream update) stays quiet');
  assert.equal(step(null, true), false);
  assert.equal(step('RESULTS|', false), false, 'nothing to do on a results screen');
  assert.equal(step('VOTING|a', true), true);
  const fresh = nextTurnAlert(null, 'VOTING|a', true);
  assert.equal(fresh.alert, false, 'reloading mid-vote doesn\'t buzz');
});
