// The show around the games (Wave 2): the rules moment on Start, the vote for the next game,
// and player colours that stay apart for colour-blind players.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { useTempDataDir } from './party-helpers';
import { PLAYER_COLORS } from '../lib/party/avatars';
import { GAME_INFO } from '../lib/party/catalog';
import { RULE_CARDS } from '../lib/party/guides';
import { RULES_MS, RULE_CARD_MS, ruleCardIndex, suggestNextGames, nextGameVote } from '../lib/party/next-game';
import type { GameState, GameType } from '../lib/party/types';

let engine: typeof import('../lib/party/engine');
let stream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  engine = await import('../lib/party/engine');
  stream = await import('../lib/party/player-stream');
});

const key = (r: unknown) => (r as { playerId: string }).playerId;

async function room(game: GameType, names = ['Ann', 'Bo', 'Cy'], options?: { phonesOnly?: boolean }) {
  const { roomCode, hostId } = await engine.createRoom(game, options);
  const keys: string[] = [];
  for (const n of names) keys.push(key(await engine.joinRoom(roomCode, n, options?.phonesOnly && keys.length === 0 ? { hostId } : {})));
  return { roomCode, hostId, keys };
}
const read = async (code: string) => (await engine.getGameState(code))!;

// ─── Rules moment ──────────────────────────────────────────────────────────────

test('Start shows the rules first: a RULES phase with three cards and no game timer', async () => {
  const { roomCode, hostId, keys } = await room('quip-clash');
  const before = Date.now();
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'START_GAME' })).success, true);
  const s = await read(roomCode);
  assert.equal(s.phase, 'RULES');
  assert.equal(s.hostData.autoAdvanceAction, 'BEGIN_GAME');
  assert.ok(s.hostData.autoAdvanceAt >= before + RULES_MS && s.hostData.autoAdvanceAt <= Date.now() + RULES_MS);
  assert.equal(s.hostData.rules.cards.length, 3);
  assert.equal(s.hostData.rules.name, 'Quip Clash');
  // Nothing of the game has started: no countdown, no prompts dealt, nobody waited on.
  assert.equal(s.hostData.timerStart, undefined);
  assert.equal(s.hostData.timerDuration, undefined);
  assert.equal(s.gameData?.slots, undefined);
  assert.deepEqual(s.playerData, {});
  const pid = engine.resolvePlayerKey(s, keys[0])!;
  const phone = stream.buildPlayerPayload(s, pid);
  assert.equal(phone.publicData.rules.goal, RULE_CARDS['quip-clash'][0].big);
  assert.equal(phone.timerStart, null);
  assert.deepEqual(phone.waitingOn, []);
  assert.equal(phone.autoAdvanceAction, null, 'only the VIP gets the skip action');
  // Players can't skip it; the host can.
  assert.equal((await engine.processAction(roomCode, keys[0], { type: 'BEGIN_GAME' })).success, false);
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' })).success, true);
  const begun = await read(roomCode);
  assert.equal(begun.phase, 'PROMPTING');
  assert.deepEqual(begun.settings?.playedGames, ['quip-clash']);
  assert.deepEqual(Object.keys(begun.gameData.baseScores).sort(), begun.playerOrder.slice().sort());
  assert.equal(typeof begun.hostData.timerStart, 'number', 'the game’s own timer starts only now');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('the rules moment’s own timer begins the game, a stale one doesn’t, and a second Skip is harmless', async () => {
  const { roomCode, hostId } = await room('bluff-clash');
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  const at = (await read(roomCode)).hostData.autoAdvanceAt;
  await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME', deadline: at - 1 });
  assert.equal((await read(roomCode)).phase, 'RULES', 'a deadline from something else is ignored');
  await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME', deadline: at });
  assert.equal((await read(roomCode)).phase, 'BLUFFING');
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' })).success, true);
  assert.equal((await read(roomCode)).phase, 'BLUFFING', 'a late Skip changes nothing');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('the VIP’s phone can skip the rules in a phones-only room', async () => {
  const { roomCode, keys } = await room('herd-mentality', ['Vip', 'Bo', 'Cy'], { phonesOnly: true });
  await engine.processAction(roomCode, keys[0], { type: 'START_GAME' });
  const s = await read(roomCode);
  assert.equal(s.phase, 'RULES');
  const vipId = engine.resolvePlayerKey(s, keys[0])!;
  assert.equal(stream.buildPlayerPayload(s, vipId).autoAdvanceAction, 'BEGIN_GAME', 'the phone’s Skip sends this');
  assert.equal((await engine.processAction(roomCode, keys[0], { type: 'BEGIN_GAME' })).success, true);
  assert.equal((await read(roomCode)).phase, 'PROMPTING');
  await engine.processAction(roomCode, keys[0], { type: 'CLOSE_ROOM' });
});

test('a game the room has already played starts straight away; a new one shows its rules', async () => {
  const { roomCode, hostId } = await room('wavelength');
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' });
  await engine.processAction(roomCode, hostId, { type: 'PLAY_AGAIN' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  assert.equal((await read(roomCode)).phase, 'CLUE_GIVING', 'played before: no rules');
  await engine.processAction(roomCode, hostId, { type: 'SWITCH_GAME', gameType: 'spyfall' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  assert.equal((await read(roomCode)).phase, 'RULES', 'a new game: rules');
  await engine.processAction(roomCode, hostId, { type: 'QUIT_GAME' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  assert.equal((await read(roomCode)).phase, 'RULES', 'quitting during the rules doesn’t count as having played it');
  await engine.processAction(roomCode, hostId, { type: 'SWITCH_GAME', gameType: 'wavelength' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  assert.equal((await read(roomCode)).phase, 'CLUE_GIVING', 'still remembered after switching games');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('Kart Clash skips the rules moment (it has its own setup on the TV)', async () => {
  const { roomCode, hostId } = await room('kart-clash', ['Ann']);
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  const s = await read(roomCode);
  assert.equal(s.phase, 'TRACK_VOTE');
  assert.deepEqual(s.settings?.playedGames, ['kart-clash']);
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('someone leaving during the rules just goes; too few left sends the room back to the lobby', async () => {
  const { roomCode, hostId, keys } = await room('the-faker', ['Ann', 'Bo', 'Cy', 'Di']);
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  await engine.processAction(roomCode, keys[3], { type: 'LEAVE_ROOM' });
  let s = await read(roomCode);
  assert.equal(s.phase, 'RULES');
  assert.equal(s.playerOrder.length, 3, 'purged, as in the lobby');
  await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' });
  s = await read(roomCode);
  assert.equal(s.phase, 'TASK_DELIVERY');
  await engine.processAction(roomCode, hostId, { type: 'QUIT_GAME' });

  await engine.processAction(roomCode, hostId, { type: 'SWITCH_GAME', gameType: 'spyfall' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  await engine.processAction(roomCode, keys[2], { type: 'LEAVE_ROOM' });
  await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' });
  s = await read(roomCode);
  assert.equal(s.phase, 'LOBBY', 'Spyfall needs 3');
  assert.ok(!s.settings?.playedGames?.includes('spyfall'));
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('a paused rules moment waits for Resume', async () => {
  const { roomCode, hostId } = await room('quip-clash');
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'PAUSE_GAME' })).success, true);
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'BEGIN_GAME' })).success, false);
  await engine.processAction(roomCode, hostId, { type: 'RESUME_GAME' });
  const s = await read(roomCode);
  assert.equal(s.phase, 'RULES');
  assert.equal(s.hostData.autoAdvanceAction, 'BEGIN_GAME');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('the rules card on screen follows the time left', () => {
  assert.equal(ruleCardIndex(RULES_MS), 0);
  assert.equal(ruleCardIndex(RULES_MS - RULE_CARD_MS + 1), 0);
  assert.equal(ruleCardIndex(RULES_MS - RULE_CARD_MS), 1);
  assert.equal(ruleCardIndex(RULE_CARD_MS - 1), 2);
  assert.equal(ruleCardIndex(0), 2);
  assert.equal(ruleCardIndex(RULES_MS + 5000), 0, 'a clock running behind never goes below the first card');
});

test('every game has three short rule cards', () => {
  for (const [game, cards] of Object.entries(RULE_CARDS)) {
    assert.equal(cards.length, 3, game);
    for (const c of cards) {
      assert.ok(c.big.length <= 50, `${game}: "${c.big}" is short enough to read in a beat`);
      assert.ok(!c.small || c.small.length <= 60, `${game}: "${c.small}"`);
    }
  }
});

// ─── Next game vote ────────────────────────────────────────────────────────────

/** A room on its final results screen (as a game leaves it), with everyone's scores. */
async function finished(game: GameType, names: string[], options?: { phonesOnly?: boolean }) {
  const r = await room(game, names, options);
  await engine.updateRoom(r.roomCode, (s) => {
    s.phase = 'FINAL_RESULTS';
    s.hostData = {};
    s.gameData = { baseScores: Object.fromEntries(s.playerOrder.map((p) => [p, 0])) };
  });
  return r;
}

test('the final results offer three games that fit the room, not the one just played', async () => {
  const { roomCode, hostId } = await finished('quip-clash', ['Ann', 'Bo']);
  const s = await read(roomCode);
  const options: GameType[] = s.gameData.nextGameOptions;
  assert.equal(options.length, 3);
  for (const g of options) {
    assert.notEqual(g, 'quip-clash');
    assert.ok(GAME_INFO[g].minPlayers <= 2 && GAME_INFO[g].maxPlayers >= 2, `${g} fits 2 players`);
  }
  const view = engine.hostView(s) as unknown as { nextGameVote: ReturnType<typeof nextGameVote> };
  assert.deepEqual(view.nextGameVote.options, [...options, 'quip-clash'], '“Same again” comes last');
  assert.equal(view.nextGameVote.total, 0);
  await engine.updateRoom(roomCode, (st) => { st.players[st.playerOrder[0]].score = 5; });
  assert.deepEqual((await read(roomCode)).gameData.nextGameOptions, options, 'the options stay put for the whole screen');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('phones-only rooms are never offered a TV-only game', () => {
  const state = {
    gameType: 'quip-clash' as GameType,
    players: { a: { id: 'a', name: 'A', score: 0, connected: true, avatarColor: '' } },
    playerOrder: ['a'],
    settings: { phonesOnly: true },
  };
  for (let i = 0; i < 20; i++) assert.ok(!suggestNextGames(state, Math.random).includes('kart-clash'));
  assert.ok(suggestNextGames({ ...state, settings: {} }, () => 0.5).includes('kart-clash'), 'a TV room can get it');
});

test('unplayed games are suggested first', () => {
  const players = Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, { id, name: id, score: 0, connected: true, avatarColor: '' }]));
  const played: GameType[] = ['bluff-clash', 'spyfall', 'the-faker', 'wavelength', 'herd-mentality', 'trivia-death', 'bracket-battles', 'emoji-telephone', 'debate-duel'];
  const picks = suggestNextGames({ gameType: 'quip-clash', players, playerOrder: Object.keys(players), settings: { playedGames: played } }, Math.random);
  // Unplayed and fitting 4: kart-clash, ready-set-bet, clue-crew.
  assert.deepEqual([...picks].sort(), ['clue-crew', 'kart-clash', 'ready-set-bet']);
});

test('phones vote for the next game; the TV sees tallies only; the host starts the winner', async () => {
  const { roomCode, hostId, keys } = await finished('quip-clash', ['Ann', 'Bo', 'Cy', 'Di']);
  // The suggestions are random (tested above); pinned here, because when Kart Clash won this vote it
  // went to its track vote, which skips the rules by design, and the test failed about 1 run in 10.
  await engine.updateRoom(roomCode, (r) => { r.gameData.nextGameOptions = ['herd-mentality', 'bluff-clash', 'emoji-telephone']; });
  let s = await read(roomCode);
  const [first, second] = s.gameData.nextGameOptions as GameType[];
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'START_NEXT_GAME' })).error, 'Nobody has voted yet');
  assert.equal((await engine.processAction(roomCode, keys[0], { type: 'VOTE_NEXT_GAME', gameType: 'not-a-game' })).success, false);
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'VOTE_NEXT_GAME', gameType: first })).success, false, 'the TV has no vote');
  await engine.processAction(roomCode, keys[0], { type: 'VOTE_NEXT_GAME', gameType: first });
  await engine.processAction(roomCode, keys[1], { type: 'VOTE_NEXT_GAME', gameType: second });
  await engine.processAction(roomCode, keys[2], { type: 'VOTE_NEXT_GAME', gameType: second });
  await engine.processAction(roomCode, keys[0], { type: 'VOTE_NEXT_GAME', gameType: second }); // changed their mind
  await engine.processAction(roomCode, keys[3], { type: 'VOTE_NEXT_GAME', gameType: 'quip-clash' }); // same again
  s = await read(roomCode);
  const view = (engine.hostView(s) as unknown as { nextGameVote: ReturnType<typeof nextGameVote> }).nextGameVote;
  assert.equal(view.tally[second], 3);
  assert.equal(view.tally[first], 0);
  assert.equal(view.tally['quip-clash'], 1);
  assert.equal(view.total, 4);
  assert.equal(view.leader, second);
  const tvJson = JSON.stringify(engine.hostView(s));
  for (const pid of s.playerOrder) assert.ok(!tvJson.includes(`"${pid}":"${second}"`), 'no voter identities on the TV');
  const annId = engine.resolvePlayerKey(s, keys[0])!;
  assert.equal(stream.buildPlayerPayload(s, annId).nextGameVote?.myVote, second);

  assert.equal((await engine.processAction(roomCode, keys[1], { type: 'START_NEXT_GAME' })).success, false, 'only the host or VIP');
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'START_NEXT_GAME' })).success, true);
  s = await read(roomCode);
  assert.equal(s.gameType, second);
  assert.equal(s.phase, 'RULES', 'a game new to the room starts with its rules');
  assert.equal(s.gameData.nextVotes, undefined, 'the vote is cleared');
  assert.equal((await engine.processAction(roomCode, keys[0], { type: 'VOTE_NEXT_GAME', gameType: first })).success, false, 'closed once the game moves on');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

test('“Same again” plays the same game straight away (its rules were already seen)', async () => {
  const { roomCode, hostId, keys } = await room('herd-mentality');
  await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true });
  await engine.updateRoom(roomCode, (s) => { s.phase = 'FINAL_RESULTS'; s.hostData = {}; });
  for (const k of keys) await engine.processAction(roomCode, k, { type: 'VOTE_NEXT_GAME', gameType: 'herd-mentality' });
  await engine.processAction(roomCode, hostId, { type: 'START_NEXT_GAME' });
  const s = await read(roomCode);
  assert.equal(s.gameType, 'herd-mentality');
  assert.equal(s.phase, 'PROMPTING');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── Player colours ────────────────────────────────────────────────────────────

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
const luminance = (hex: string) => { const [r, g, b] = rgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// Machado et al. (2009), full severity, applied in linear RGB.
const CVD: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
function lab(hex: string, kind: string) {
  const c = rgb(hex);
  const [r, g, b] = CVD[kind].map((row) => Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

test('player colours read on the dark background and stay apart for colour-blind players', () => {
  const bg = luminance('#1a0a2e');
  for (const c of PLAYER_COLORS) assert.ok((luminance(c) + 0.05) / (bg + 0.05) >= 4.5, `${c} contrast`);
  for (let i = 0; i < PLAYER_COLORS.length; i++) {
    for (let j = i + 1; j < PLAYER_COLORS.length; j++) {
      for (const kind of Object.keys(CVD)) {
        const [a, b] = [lab(PLAYER_COLORS[i], kind), lab(PLAYER_COLORS[j], kind)];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        assert.ok(d >= 10, `${PLAYER_COLORS[i]} vs ${PLAYER_COLORS[j]} under ${kind}: ΔE ${d.toFixed(1)}`);
      }
    }
  }
});

test('new players get the colour-blind-safe colours, first ones first', async () => {
  const { roomCode, hostId } = await room('quip-clash', ['Ann', 'Bo']);
  const s: GameState = await read(roomCode);
  assert.deepEqual(s.playerOrder.map((p) => s.players[p].avatarColor), [PLAYER_COLORS[0], PLAYER_COLORS[1]]);
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});
