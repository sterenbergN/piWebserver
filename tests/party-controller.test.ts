import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, useTempDataDir } from './party-helpers';

// The phone controller in TV rooms: whoever scans the TV's "control from my phone" code runs
// the TV from their phone (Start, Skip, Pause, Quit to lobby, game and settings). Only the
// room's own code works, it changes after each claim, and other players get no host controls.

let engine: typeof import('../lib/party/engine');
let playerStream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  engine = await import('../lib/party/engine');
  playerStream = await import('../lib/party/player-stream');
});

const key = (r: unknown) => (r as { playerId: string }).playerId;

async function tvRoom(gameType: Parameters<typeof engine.createRoom>[0] = 'quip-clash') {
  const { roomCode, hostId } = await engine.createRoom(gameType);
  const ann = key(await engine.joinRoom(roomCode, 'Ann'));
  const bo = key(await engine.joinRoom(roomCode, 'Bo'));
  const cy = key(await engine.joinRoom(roomCode, 'Cy'));
  const state = (await engine.getGameState(roomCode))!;
  const id = (k: string) => engine.resolvePlayerKey(state, k)!;
  return { roomCode, hostId, ann, bo, cy, annId: id(ann), boId: id(bo), cyId: id(cy) };
}

const tokenOf = async (roomCode: string) => ((await engine.getGameState(roomCode))!.controlToken)!;
const act = (roomCode: string, who: string, action: Record<string, unknown>) => engine.processAction(roomCode, who, action);

test('a TV room has a control code for the TV only: never in a phone\'s stream', async () => {
  const room = await tvRoom();
  const state = (await engine.getGameState(room.roomCode))!;
  assert.match(state.controlToken!, /^[0-9a-f]{32}$/);
  assert.equal(state.vipId, undefined, 'nobody holds the controls until they scan the code');
  assert.equal((engine.hostView(state) as Record<string, unknown>).controlToken, state.controlToken, 'the TV draws it as a QR code');
  const payload = JSON.stringify(playerStream.buildPlayerPayload(state, room.annId));
  assert.ok(!payload.includes(state.controlToken!), 'a phone never sees it');
  const audienceKey = key(await engine.joinRoom(room.roomCode, 'Viewer', { asAudience: true }));
  const after = (await engine.getGameState(room.roomCode))!;
  const audienceId = engine.resolveAudienceKey(after, audienceKey)!;
  assert.ok(!JSON.stringify(engine.audienceView(after, audienceId)).includes(after.controlToken!));

  const { roomCode: phonesRoom } = await engine.createRoom('quip-clash', { phonesOnly: true });
  assert.equal((await engine.getGameState(phonesRoom))!.controlToken, undefined, 'phones-only rooms have no TV to show one');
});

test('only the room\'s own code makes a player the controller, and it changes after each claim', async () => {
  const room = await tvRoom();
  const token = await tokenOf(room.roomCode);

  for (const guess of [undefined, '', 'x', token.slice(0, -1), `${token}0`, token.toUpperCase(), room.hostId, { token }]) {
    const res = await act(room.roomCode, room.bo, { type: 'CLAIM_CONTROLLER', token: guess });
    assert.equal(res.success, false, `guess ${JSON.stringify(guess)} is refused`);
  }
  const other = await engine.createRoom('quip-clash');
  assert.equal((await act(room.roomCode, room.bo, { type: 'CLAIM_CONTROLLER', token: await tokenOf(other.roomCode) })).success, false, 'another room\'s code doesn\'t work here');
  assert.equal((await engine.getGameState(room.roomCode))!.vipId, undefined);

  assert.equal((await act(room.roomCode, room.hostId, { type: 'CLAIM_CONTROLLER', token })).success, false, 'the TV isn\'t a player');
  assert.equal((await act(room.roomCode, 'K_nobody', { type: 'CLAIM_CONTROLLER', token })).success, false, 'not from outside the room');

  assert.deepEqual(await act(room.roomCode, room.bo, { type: 'CLAIM_CONTROLLER', token }), { success: true });
  let state = (await engine.getGameState(room.roomCode))!;
  assert.equal(state.vipId, room.boId);
  assert.equal(state.players[room.boId].isVip, true);
  assert.equal(state.vipNotice?.reason, 'claimed');
  assert.notEqual(state.controlToken, token, 'the TV shows a fresh code');
  assert.equal(playerStream.buildPlayerPayload(state, room.boId).me.isVip, true);

  // The old link (a photo of the TV, a phone's history) can't take the controls again.
  assert.equal((await act(room.roomCode, room.cy, { type: 'CLAIM_CONTROLLER', token })).success, false);
  assert.equal((await engine.getGameState(room.roomCode))!.vipId, room.boId);

  // Someone else scanning the new code takes over; Bo goes back to being a player.
  assert.equal((await act(room.roomCode, room.cy, { type: 'CLAIM_CONTROLLER', token: state.controlToken })).success, true);
  state = (await engine.getGameState(room.roomCode))!;
  assert.equal(state.vipId, room.cyId);
  assert.equal(state.players[room.boId].isVip, false);
  assert.equal((await act(room.roomCode, room.bo, { type: 'SET_QUIP_ROUNDS', rounds: 1 })).success, false);
});

test('the controller runs the TV room from their phone; other players can\'t', async () => {
  const room = await tvRoom();
  assert.equal((await act(room.roomCode, room.ann, { type: 'START_GAME' })).success, false, 'nobody but the TV before a claim');
  await act(room.roomCode, room.ann, { type: 'CLAIM_CONTROLLER', token: await tokenOf(room.roomCode) });

  // Lobby settings and game switching.
  assert.equal((await act(room.roomCode, room.bo, { type: 'SET_QUIP_ROUNDS', rounds: 1 })).success, false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'SET_QUIP_ROUNDS', rounds: 1 })).success, true);
  assert.equal((await act(room.roomCode, room.bo, { type: 'SWITCH_GAME', gameType: 'bluff-clash' })).success, false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'SWITCH_GAME', gameType: 'bluff-clash' })).success, true);
  assert.equal((await engine.getGameState(room.roomCode))!.gameType, 'bluff-clash');

  // Start, Pause, Skip, Quit to lobby.
  assert.equal((await act(room.roomCode, room.bo, { type: 'START_GAME' })).success, false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'START_GAME' })).success, true);
  let state = (await engine.getGameState(room.roomCode))!;
  assert.notEqual(state.phase, 'LOBBY');
  const skip = state.hostData.autoAdvanceAction as string;
  assert.ok(skip, 'the phase has a Skip');

  assert.equal((await act(room.roomCode, room.cy, { type: 'PAUSE_GAME' })).success, false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'PAUSE_GAME' })).success, true);
  assert.equal((await act(room.roomCode, room.ann, { type: 'RESUME_GAME' })).success, true);

  const before = state.phase;
  assert.equal((await act(room.roomCode, room.bo, { type: skip })).success, false, 'a player can\'t skip');
  assert.equal((await engine.getGameState(room.roomCode))!.phase, before);
  assert.equal((await act(room.roomCode, room.ann, { type: skip })).success, true);
  assert.notEqual((await engine.getGameState(room.roomCode))!.phase, before, 'the controller\'s Skip moves the game on');

  assert.equal((await act(room.roomCode, room.bo, { type: 'QUIT_GAME' })).success, false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'QUIT_GAME' })).success, true);
  state = (await engine.getGameState(room.roomCode))!;
  assert.equal(state.phase, 'LOBBY');
  assert.equal(state.vipId, room.annId, 'still the controller back in the lobby');

  // Only the TV shuts the room.
  assert.deepEqual(await act(room.roomCode, room.ann, { type: 'CLOSE_ROOM' }), { success: false, error: 'Only the TV can close the room' });
  assert.ok(await engine.getGameState(room.roomCode));
  // The TV keeps every control of its own.
  assert.equal((await act(room.roomCode, room.hostId, { type: 'SET_QUIP_ROUNDS', rounds: 2 })).success, true);
});

test('phones-only rooms keep their own VIP rules: no claiming, and the VIP can still close the room', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash', { phonesOnly: true });
  const vee = key(await engine.joinRoom(roomCode, 'Vee', { hostId }));
  const bob = key(await engine.joinRoom(roomCode, 'Bob'));
  const res = await act(roomCode, bob, { type: 'CLAIM_CONTROLLER', token: 'anything' });
  assert.equal(res.success, false);
  const state = (await engine.getGameState(roomCode))!;
  assert.equal(state.vipId, engine.resolvePlayerKey(state, vee));
  assert.equal((await act(roomCode, vee, { type: 'CLOSE_ROOM' })).success, true);
  assert.equal(await engine.getGameState(roomCode), null);
});

test('a TV controller who leaves gives the controls up; nobody is handed them without scanning', async () => {
  const room = await tvRoom();
  await act(room.roomCode, room.bo, { type: 'CLAIM_CONTROLLER', token: await tokenOf(room.roomCode) });
  await act(room.roomCode, room.bo, { type: 'LEAVE_ROOM' });
  const state = (await engine.getGameState(room.roomCode))!;
  assert.equal(engine.isVipPlayer(state, room.annId), false);
  assert.equal(engine.isVipPlayer(state, room.cyId), false);
  assert.equal((await act(room.roomCode, room.ann, { type: 'START_GAME' })).success, false);
});

test('rooms from before the controller get a control code when someone joins', async () => {
  const state = makeState('quip-clash', 2);
  assert.equal(state.controlToken, undefined);
  const { roomCode } = await engine.createRoom('quip-clash');
  // Strip the code, the way an older room file would have it.
  const fs = await import('fs/promises');
  const path = await import('path');
  const file = path.join(process.cwd(), '.data', 'party', `${roomCode}.json`);
  const raw = JSON.parse(await fs.readFile(file, 'utf-8'));
  delete raw.controlToken;
  await fs.writeFile(file, JSON.stringify(raw));
  await engine.joinRoom(roomCode, 'Late');
  assert.match((await engine.getGameState(roomCode))!.controlToken || '', /^[0-9a-f]{32}$/);
});
