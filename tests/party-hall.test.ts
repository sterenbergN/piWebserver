// The hall of fame: who is recorded, that each finished game is kept exactly once, and that no
// account id ever reaches the TV or a phone.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let engine: typeof import('../lib/party/engine');
let stream: typeof import('../lib/party/player-stream');
let store: typeof import('../lib/party/hall-store');
let hall: typeof import('../lib/party/hall');
let dir = '';

const ANA = 'acct-ana-secret';
const BEN = 'acct-ben-secret';

const writeUsers = (users: { id: string; username: string }[]) => fs.mkdir(path.join(dir, '.data', 'workouts'), { recursive: true })
  .then(() => fs.writeFile(path.join(dir, '.data', 'workouts', 'users.json'), JSON.stringify({ users })));

test.before(async () => {
  dir = await useTempDataDir();
  engine = await import('../lib/party/engine');
  stream = await import('../lib/party/player-stream');
  store = await import('../lib/party/hall-store');
  hall = await import('../lib/party/hall');
});
test.beforeEach(async () => {
  await fs.rm(store.hallFolder(), { recursive: true, force: true });
  await writeUsers([{ id: ANA, username: 'Ana' }, { id: BEN, username: 'Ben' }]);
});

const keyOf = (r: unknown) => {
  assert.ok(!('error' in (r as object)), JSON.stringify(r));
  return (r as { playerId: string }).playerId;
};
const read = async (code: string) => (await engine.getGameState(code))!;
const seat = (s: GameState, name: string) => Object.values(s.players).find((p) => p.name === name)!.id;

async function until(done: () => Promise<boolean>) {
  for (let i = 0; i < 300; i++) {
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('waited too long');
}
const recorded = (code: string) => until(async () => (await read(code)).play?.done === true);

/** A room of Ana and Ben (signed in) and Cy (a guest), in a game of Quip Clash. */
async function playing(options: Parameters<typeof engine.createRoom>[1] = {}) {
  const { roomCode, hostId } = await engine.createRoom('quip-clash', options);
  const keys = {
    ana: keyOf(await engine.joinRoom(roomCode, 'Annie', { who: { userId: ANA } })),
    ben: keyOf(await engine.joinRoom(roomCode, 'Benny', { who: { userId: BEN } })),
    cy: keyOf(await engine.joinRoom(roomCode, 'Cy')),
  };
  assert.deepEqual(await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true }), { success: true });
  return { roomCode, hostId, keys };
}

/** End the game with these points, the way a game does: it moves the room to FINAL_RESULTS and saves. */
const finish = (code: string, points: Record<string, number>) => engine.updateRoom(code, (s) => {
  for (const [name, n] of Object.entries(points)) s.players[seat(s, name)].score += n;
  s.phase = 'FINAL_RESULTS';
  s.hostData = {};
});

test('a finished game is kept: accounts by id, guests by name, places and points', async () => {
  const room = await playing();
  await finish(room.roomCode, { Annie: 300, Benny: 500, Cy: 300 });
  await recorded(room.roomCode);
  const [result, ...more] = await store.loadHall();
  assert.equal(more.length, 0);
  assert.equal(result.game, 'quip-clash');
  assert.deepEqual(result.players, [
    { id: BEN, points: 500, place: 1 }, { id: ANA, points: 300, place: 2 }, { guest: 'Cy', points: 300, place: 2 },
  ]);
  const { play } = await read(room.roomCode);
  assert.equal(play!.result, undefined, 'the room lets go of its copy');
});

test('once per game: repeated results, reconnects, resets and leavers add nothing; a rematch does', async () => {
  const room = await playing();
  await finish(room.roomCode, { Annie: 300, Benny: 100 });
  await recorded(room.roomCode);
  await finish(room.roomCode, { Benny: 900 });
  await engine.setPlayerConnected(room.roomCode, seat(await read(room.roomCode), 'Benny'), false);
  await engine.processAction(room.roomCode, room.hostId, { type: 'RESET_SCORES' });
  await engine.processAction(room.roomCode, room.keys.cy, { type: 'LEAVE_ROOM' });
  keyOf(await engine.joinRoom(room.roomCode, 'Dee'));
  assert.equal((await store.loadHall()).length, 1);
  assert.equal((await store.loadHall())[0].players[0].id, ANA);

  await engine.processAction(room.roomCode, room.hostId, { type: 'PLAY_AGAIN' });
  assert.equal((await read(room.roomCode)).play, undefined);
  await engine.processAction(room.roomCode, room.hostId, { type: 'START_GAME', skipRules: true });
  await finish(room.roomCode, { Benny: 50 });
  await recorded(room.roomCode);
  assert.equal((await store.loadHall()).length, 2);
});

test('a restart between the results and the hall loses nothing and doubles nothing', async () => {
  const room = await playing();
  const live = (globalThis as unknown as { partyMemory: { liveRooms: Set<string> } }).partyMemory.liveRooms;
  // The room as the ending save left it: the result waiting in it, not yet in the hall.
  const state = await read(room.roomCode);
  state.players[seat(state, 'Annie')].score = 200;
  state.phase = 'FINAL_RESULTS';
  state.hostData = {};
  const built = hall.buildResult(state, Date.now())!;
  Object.assign(state.play!, built);
  const file = path.join(dir, '.data', 'party', `${room.roomCode}.json`);
  await fs.writeFile(file, JSON.stringify(state));
  live.delete(room.roomCode);
  await recorded(room.roomCode);
  assert.deepEqual((await store.loadHall()).map((r) => r.id), [state.play!.id]);

  // And when the crash came after it was in the hall but before the room knew.
  await fs.writeFile(file, JSON.stringify(state));
  live.delete(room.roomCode);
  await recorded(room.roomCode);
  assert.equal((await store.loadHall()).length, 1);
});

test('a hall that can’t be written doesn’t break the final show, and is tried again', async (t) => {
  const room = await playing();
  t.mock.method(console, 'error', () => {});
  await fs.writeFile(store.hallFolder(), 'a file where the folder goes');
  assert.equal(await finish(room.roomCode, { Annie: 300 }), true);
  assert.equal((await read(room.roomCode)).phase, 'FINAL_RESULTS');
  await new Promise((r) => setTimeout(r, 100));
  await fs.rm(store.hallFolder());
  assert.equal((await store.loadHall()).length, 0);
  await engine.setPlayerConnected(room.roomCode, seat(await read(room.roomCode), 'Cy'), false);
  await recorded(room.roomCode);
  assert.equal((await store.loadHall()).length, 1);
});

test('games that weren’t finished, or by nobody from the site, aren’t kept', () => {
  const final = (extra: Partial<GameState> = {}, points = [5, 3, 1]) => {
    const s = makeState('quip-clash', 3);
    points.forEach((n, i) => { s.players[`p${i}`].score = n; });
    return { ...s, phase: 'FINAL_RESULTS', people: { p0: { userId: ANA } }, play: { id: 'x' }, ...extra } as GameState;
  };
  assert.ok(hall.buildResult(final(), 1));
  assert.equal(hall.buildResult(final({}, [0, 0, 0]), 1), null, 'nobody scored');
  assert.equal(hall.buildResult(final({ play: { id: 'x', cut: true } }), 1), null, 'stopped early');
  assert.equal(hall.buildResult(final({ people: {} }), 1), null, 'a room of strangers');
  const alone = final();
  alone.players.p1.left = alone.players.p2.left = true;
  assert.equal(hall.buildResult(alone, 1), null, 'one person left');
  assert.equal(hall.isCutShort(final({ phase: 'TOO_FEW' })), true);
  assert.equal(hall.isCutShort(final({ gameType: 'kart-clash', gameData: { heats: [{ status: 'completed' }, { status: 'pending' }] } })), true);
  assert.equal(hall.isCutShort(final({ gameType: 'kart-clash', gameData: { heats: [{ status: 'completed' }] } })), false);
});

test('teams, awards and Trivia Death’s escaper are kept', () => {
  const clue = makeState('clue-crew', 4);
  Object.assign(clue, { phase: 'FINAL_RESULTS', people: { p1: { userId: ANA } }, play: { id: 'c' }, gameData: { teams: [['p0', 'p1'], ['p2', 'p3']], winner: 0, stats: { cracked: { p1: 3 } } } });
  clue.players.p1.score = 9;
  clue.players.p0.score = 5;
  const { result } = hall.buildResult(clue, 1)!;
  assert.deepEqual(result.teams!.map((t) => [t.players, t.won]), [[[1, 0], true], [[2, 3], false]]);
  assert.deepEqual(result.awards.map((a) => [a.title, a.players]), [['Word Detective', [0]]]);

  const trivia = makeState('trivia-death', 3);
  Object.assign(trivia, { phase: 'FINAL_RESULTS', people: { p2: { userId: ANA } }, play: { id: 't' }, hostData: { winnerId: 'p2' } });
  trivia.players.p0.score = 900;
  assert.deepEqual(hall.buildResult(trivia, 1)!.result.players[0], { id: ANA, points: 0, place: 1 });
});

test('a seat belongs to whoever is signed in on the phone that took it', async () => {
  const { roomCode } = await engine.createRoom('quip-clash');
  await engine.joinRoom(roomCode, 'Annie', { who: { userId: ANA } });
  await engine.joinRoom(roomCode, 'Shy', { who: { userId: BEN, asGuest: true } });
  let s = await read(roomCode);
  const annie = seat(s, 'Annie');
  assert.deepEqual(s.people, { [annie]: { userId: ANA }, [seat(s, 'Shy')]: { unnamed: true } });

  // A second phone on the same account is a guest while the first is still here.
  await engine.joinRoom(roomCode, 'Annie 2', { who: { userId: ANA } });
  s = await read(roomCode);
  assert.equal(s.people![seat(s, 'Annie 2')], undefined);

  // Someone signed out types the name of a player who dropped: they get the seat, not the account.
  await engine.setPlayerConnected(roomCode, annie, false);
  assert.ok((await engine.joinRoom(roomCode, 'annie') as { rejoined?: boolean }).rejoined);
  assert.equal((await read(roomCode)).people![annie], undefined);

  // Back under another name after dropping: the account moves to the new seat.
  await engine.setPlayerConnected(roomCode, annie, false);
  await engine.joinRoom(roomCode, 'Ann', { who: { userId: ANA } });
  s = await read(roomCode);
  assert.deepEqual(Object.values(s.people!).filter((p) => p.userId === ANA).length, 1);
  assert.equal(s.people![seat(s, 'Ann')].userId, ANA);
});

test('someone who plays as a guest is kept without their name', () => {
  const s = makeState('quip-clash', 2);
  Object.assign(s, { phase: 'FINAL_RESULTS', people: { p0: { userId: ANA }, p1: { unnamed: true } }, play: { id: 'x' } });
  s.players.p1.score = 4;
  assert.deepEqual(hall.buildResult(s, 1)!.result.players[0], { points: 4, place: 1 });
});

test('no account id reaches the TV, a phone or the audience, during a game or after it', async () => {
  const room = await playing({ phonesOnly: true });
  const watcher = keyOf(await engine.joinRoom(room.roomCode, 'Watcher', { asAudience: true, who: { userId: 'acct-watcher-secret' } }));
  const check = async (when: string) => {
    const s = await read(room.roomCode);
    assert.ok(JSON.stringify(s.people).includes(ANA), 'the room itself knows');
    const sent = [engine.hostView(s), engine.audienceView(s, engine.resolveAudienceKey(s, watcher)!), ...s.playerOrder.map((id) => stream.buildPlayerPayload(s, id))];
    for (const view of sent) {
      const json = JSON.stringify(view);
      assert.doesNotMatch(json, /acct-/, when);
      assert.ok(!json.includes(s.play!.id), when);
      assert.ok(!('people' in view) && !('play' in view), when);
    }
  };
  await check('playing');
  // The ending save, before the hall has it: the room holds the whole result.
  const s = await read(room.roomCode);
  s.phase = 'FINAL_RESULTS';
  s.players[seat(s, 'Annie')].score = 10;
  Object.assign(s.play!, hall.buildResult(s, 1));
  assert.doesNotMatch(JSON.stringify([engine.hostView(s), stream.buildPlayerPayload(s, s.playerOrder[0])]), /acct-/);
  await finish(room.roomCode, { Annie: 300 });
  await recorded(room.roomCode);
  await check('after');
});

test('the final show hears of a new season leader, by the room’s own player id', async () => {
  const room = await playing();
  await finish(room.roomCode, { Annie: 300 });
  await recorded(room.roomCode);
  const s = await read(room.roomCode);
  const beat = { kind: 'lead', playerIds: [seat(s, 'Annie')], value: 0 };
  assert.deepEqual(engine.hostView(s).hallBeat, beat);
  assert.equal(stream.buildPlayerPayload(s, s.playerOrder[0]).hallBeat, null, 'with a TV, the TV says it');
  assert.equal(hall.hallBeatLine(beat as never, 'quip-clash', (id) => s.players[id].name), 'Annie takes the season lead!');
  await engine.processAction(room.roomCode, room.hostId, { type: 'PLAY_AGAIN' });
  assert.equal(engine.hostView(await read(room.roomCode)).hallBeat, null);
});

test('a deleted account becomes a former player, in results and in a game still being saved', async () => {
  const room = await playing();
  await finish(room.roomCode, { Annie: 300 });
  await recorded(room.roomCode);
  await store.forgetHallPlayer(ANA);
  const raw = (await Promise.all((await fs.readdir(store.hallFolder())).map((f) => fs.readFile(path.join(store.hallFolder(), f), 'utf8')))).join('');
  assert.ok(!raw.includes(ANA) && raw.includes(BEN));
  await writeUsers([{ id: BEN, username: 'Ben' }]);
  const view = hall.hallView(await store.loadHall(), await store.accountNames(), BEN, Date.now());
  assert.deepEqual(view.recent[0].players.map((p) => p.name), ['A former player', 'Ben', 'Cy']);
  assert.equal(view.people[view.allTime.table[0].who].name, 'A former player');
  assert.doesNotMatch(JSON.stringify(view), /acct-|gone-/, 'the page gets no ids');

  await store.saveResult({ id: 'late', at: Date.now(), game: 'quip-clash', awards: [], players: [{ id: ANA, points: 2, place: 1 }, { id: BEN, points: 1, place: 2 }] });
  assert.deepEqual((await store.loadHall()).find((r) => r.id === 'late')!.players[0], { points: 2, place: 1, former: true });
});

test('an export has your own places and nobody else; backups keep the hall', async () => {
  const room = await playing();
  await finish(room.roomCode, { Annie: 300, Cy: 40 });
  await recorded(room.roomCode);
  const own = await store.ownHallResults(BEN);
  assert.deepEqual(own.map(({ game, place, players }) => ({ game, place, players })), [{ game: 'quip-clash', place: 3, players: 3 }]);
  assert.doesNotMatch(JSON.stringify(own), /acct-|Cy|Annie/);
  const { collectAccountItems } = await import('../lib/account-export');
  assert.ok((await collectAccountItems(BEN)).some((i) => i.entry === 'party-results.json'));
  const { collectBackupFiles } = await import('../lib/backup');
  const files = await collectBackupFiles(false);
  assert.ok(files.some((f) => f.startsWith('.data/party-hall/')));
  assert.ok(!files.some((f) => f.startsWith('.data/party/')));
});
