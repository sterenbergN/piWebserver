// Mind Meter's live needle: moves stay out of the room file and its lock, only the right players can
// make them, a flood is dropped, and locked spots bring it back after a restart.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import { useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let engine: typeof import('../lib/party/engine');
let live: typeof import('../lib/party/live-dials');
let emitter: typeof import('../lib/party/emitter');
let playerStream: typeof import('../lib/party/player-stream');
let sse: typeof import('../lib/party/sse');
let meter: typeof import('../components/party/games/liveMeter');
let dir = '';

test.before(async () => {
  dir = await useTempDataDir();
  engine = await import('../lib/party/engine');
  live = await import('../lib/party/live-dials');
  emitter = await import('../lib/party/emitter');
  playerStream = await import('../lib/party/player-stream');
  sse = await import('../lib/party/sse');
  meter = await import('../components/party/games/liveMeter');
});

const forget = (code: string) => live.dropLiveDials(code);
const move = (code: string, key: string, value: unknown, n?: number) => engine.processAction(code, key, { type: 'SUBMIT_DIAL_LIVE', value, n });

/** A room of `n` that's guessing at the first clue. */
async function room(n = 4) {
  const { roomCode, hostId } = await engine.createRoom('wavelength');
  const keys: string[] = [];
  for (let i = 0; i < n; i++) keys.push(((await engine.joinRoom(roomCode, `P${i}`)) as { playerId: string }).playerId);
  await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true });
  for (const k of keys) await engine.processAction(roomCode, k, { type: 'SUBMIT_CLUE', clue: 'tea' });
  const s = (await engine.getGameState(roomCode))!;
  assert.equal(s.phase, 'DIALING');
  const idOf = (k: string) => engine.resolvePlayerKey(s, k)!;
  const giver = keys.find((k) => idOf(k) === s.gameData.psychicId)!;
  return { roomCode, hostId, giver, guessers: keys.filter((k) => k !== giver), idOf };
}
const read = async (code: string): Promise<GameState> => (await engine.getGameState(code))!;

test('moves drive the needle without saving the room, and don\'t wait for its lock', async () => {
  const { roomCode, hostId, guessers, idOf } = await room();
  const file = path.join(dir, '.data', 'party', `${roomCode}.json`);
  const before = await fs.readFile(file, 'utf-8');
  let saves = 0;
  const onSave = () => { saves++; };
  emitter.partyEmitter.on(`update-${roomCode}`, onSave);
  // Something slow holds the room's lock meanwhile.
  let release = () => {};
  const held = engine.updateRoom(roomCode, (() => new Promise<void>((r) => { release = r; })) as any);
  await move(roomCode, guessers[0], 20);
  await move(roomCode, guessers[1], 60);
  assert.equal(await fs.readFile(file, 'utf-8'), before);
  assert.equal(saves, 0);
  release();
  await held;
  emitter.partyEmitter.off(`update-${roomCode}`, onSave);
  const seen = live.liveDialsOf(await read(roomCode))!;
  assert.deepEqual(seen.spots, { [idOf(guessers[0])]: 20, [idOf(guessers[1])]: 60 });
  assert.equal(seen.needle, 40, 'the third guesser never touched it');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
  assert.equal(live.liveDialsEvent(roomCode), null, 'forgotten with the room');
});

test('only guessers, only on the meter, only while guessing', async () => {
  const { roomCode, hostId, giver, guessers } = await room();
  await move(roomCode, giver, 10);
  assert.equal((await move(roomCode, 'nobody', 10)).success, false);
  assert.equal((await move(roomCode, hostId, 10)).success, false);
  for (const bad of [-1, 101, NaN, '50', null]) assert.equal((await move(roomCode, guessers[0], bad)).success, false, String(bad));
  assert.deepEqual(live.liveDialsOf(await read(roomCode))!.spots, {});
  await engine.processAction(roomCode, hostId, { type: 'FORCE_WAVELENGTH_RESULTS' });
  assert.equal((await move(roomCode, guessers[0], 30)).success, true, 'late, so dropped quietly');
  assert.equal(live.liveDialsOf(await read(roomCode)), null);
  assert.deepEqual((await read(roomCode)).hostData.results, {});
});

test('a flood is dropped, a late move can\'t undo a newer one, and a locked spot doesn\'t move', async () => {
  const { roomCode, guessers, idOf } = await room();
  const [a, b] = guessers;
  const spot = async (k: string) => live.liveDialsOf(await read(roomCode))!.spots[idOf(k)];
  const began = Date.now();
  let landed = 0;
  let last: number | undefined;
  for (let i = 1; i <= 60; i++) {
    await move(roomCode, a, i, i);
    const now = live.liveDialsEvent(roomCode)!.spots[idOf(a)];
    if (now !== last) { landed++; last = now; }
  }
  // Whatever this machine's speed: the burst allowance, plus what refills while the loop runs.
  assert.ok(landed <= 6 + ((Date.now() - began) / 1000) * 8, `${landed} of 60 landed`);
  await move(roomCode, b, 70, 200);
  await move(roomCode, b, 10, 100);
  assert.equal(await spot(b), 70);
  await engine.processAction(roomCode, b, { type: 'SUBMIT_DIAL', value: 75 });
  await move(roomCode, b, 5, 300);
  assert.equal(await spot(b), 75);
  await engine.processAction(roomCode, b, { type: 'SUBMIT_DIAL_UNLOCK' });
  assert.equal(await spot(b), 75, 'stays put when unlocked');
  await move(roomCode, b, 5, 400);
  assert.equal(await spot(b), 5);
});

test('time runs out: whoever never locked counts from where they left it', async () => {
  const { roomCode, hostId, guessers, idOf } = await room();
  await move(roomCode, guessers[0], 30);
  await engine.processAction(roomCode, guessers[1], { type: 'SUBMIT_DIAL', value: 50 });
  await engine.processAction(roomCode, hostId, { type: 'FORCE_WAVELENGTH_RESULTS' });
  const s = await read(roomCode);
  assert.equal(s.hostData.needle, 40);
  assert.equal(s.hostData.results[idOf(guessers[0])].value, 30);
  assert.equal(s.hostData.results[idOf(guessers[2])], undefined);
});

test('after a restart the locked spots are back, and moves carry on', async () => {
  const { roomCode, guessers, idOf } = await room();
  await engine.processAction(roomCode, guessers[0], { type: 'SUBMIT_DIAL', value: 80 });
  await move(roomCode, guessers[1], 20);
  forget(roomCode);
  assert.deepEqual(live.liveDialsOf(await read(roomCode))!.spots, { [idOf(guessers[0])]: 80 });
  forget(roomCode);
  await move(roomCode, guessers[1], 40);
  assert.equal(live.liveDialsOf(await read(roomCode))!.needle, 60);
});

test('a paused room doesn\'t move', async () => {
  const { roomCode, hostId, guessers } = await room();
  await engine.processAction(roomCode, hostId, { type: 'PAUSE_GAME' });
  assert.ok((await read(roomCode)).paused);
  forget(roomCode);
  await move(roomCode, guessers[0], 40);
  assert.deepEqual(live.liveDialsEvent(roomCode)?.spots ?? {}, {});
});

test('many moves make few broadcasts', async () => {
  const { roomCode, guessers } = await room(8);
  await move(roomCode, guessers[0], 1);
  await new Promise((r) => setTimeout(r, live.PUSH_MS + 50));
  const began = Date.now();
  let events = 0;
  const on = () => { events++; };
  emitter.partyEmitter.on(`dials-${roomCode}`, on);
  for (const [i, k] of guessers.entries()) for (const v of [10, 20, 30]) await move(roomCode, k, v + i);
  await new Promise((r) => setTimeout(r, live.PUSH_MS + 100));
  emitter.partyEmitter.off(`dials-${roomCode}`, on);
  assert.ok(events >= 1 && events <= 1 + (Date.now() - began) / live.PUSH_MS, `${events} broadcasts for ${guessers.length * 3} moves`);
});

test('the clue-giver can squirm, not steer: no direction, one at a time, and no hot-or-cold reactions', async () => {
  const { roomCode, giver, guessers } = await room();
  const now = async () => live.liveDialsOf(await read(roomCode))!;
  await engine.processAction(roomCode, guessers[0], { type: 'SUBMIT_SQUIRM' });
  assert.equal((await now()).squirms, 0);
  await engine.processAction(roomCode, giver, { type: 'SUBMIT_SQUIRM', value: 90 });
  await engine.processAction(roomCode, giver, { type: 'SUBMIT_SQUIRM' });
  assert.equal((await now()).squirms, 1);
  assert.equal((await now()).needle, null);
  await engine.processAction(roomCode, giver, { type: 'SUBMIT_REACTION', emoji: '🔥' });
  await engine.processAction(roomCode, guessers[0], { type: 'SUBMIT_REACTION', emoji: '🔥' });
  assert.equal(engine.recentReactions(roomCode).length, 1, 'only the guesser\'s shows');
});

test('screens that load mid-round get the meter as it stands, with no secret in it', async () => {
  const { roomCode, guessers, idOf } = await room();
  await move(roomCode, guessers[0], 33);
  const s = await read(roomCode);
  const tv = engine.hostView(s) as any;
  assert.equal(tv.liveDials.spots[idOf(guessers[0])], 33);
  assert.equal(tv.hostData.target, undefined);
  const phone = playerStream.buildPlayerPayload(s, idOf(guessers[1])).publicData.live;
  assert.equal(phone.needle, 33);
  assert.deepEqual(Object.keys(phone).sort(), ['at', 'needle', 'round', 'spots', 'squirms']);
});

test('a backed-up connection gets the newest needle, not a queue of old ones', async () => {
  const abort = new AbortController();
  let value = 0;
  const res = sse.roomEventStream(new Request('http://x/', { signal: abort.signal }), 'LIVE', async () => ({ payload: { ok: true } }), { live: { dials: () => value } });
  await new Promise((r) => setTimeout(r, 20));
  for (value = 1; value <= 50; value++) emitter.partyEmitter.emit('dials-LIVE');
  value = 99;
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const end = Date.now() + 2000;
  while (!text.includes('event: dials') && Date.now() < end) text += decoder.decode((await reader.read()).value);
  abort.abort();
  await reader.cancel();
  assert.deepEqual(text.match(/event: dials\ndata: \d+/g), ['event: dials\ndata: 99']);
});

test('the phone sends a few times a second at most, always the last spot, one at a time', async () => {
  let now = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let ids = 0;
  const clock = {
    now: () => now,
    later: (fn: () => void, ms: number) => { timers.push({ at: now + ms, fn, id: ++ids }); return ids; },
    cancel: (id: unknown) => { timers = timers.filter((t) => t.id !== id); },
  };
  const run = async (until: number) => {
    for (;;) {
      await new Promise((r) => setImmediate(r));
      const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  const sent: number[] = [];
  const sender = meter.createLiveSender(async (v) => { sent.push(v); }, clock);
  for (let i = 1; i <= 100; i++) { sender.move(i); await run(i * 10); }
  assert.ok(sent.length >= 4 && sent.length <= 6, `${sent.length} sends in a second`);
  await run(1500);
  assert.equal(sent.at(-1), 100);
  const before = sent.length;
  await run(1500 + meter.REPEAT_MS);
  assert.equal(sent.length, before + 1, 'says it again now and then');
  sender.stop();
  sender.move(5);
  await run(20_000);
  assert.equal(sent.length, before + 1, 'nothing once locked');
});

test('a page shows whichever is newer, and never another round\'s needle', () => {
  const at = (round: number, t: number) => ({ round, at: t, needle: t, spots: {}, squirms: 0 });
  assert.equal(meter.newestDials(at(2, 5), at(2, 9), 2)!.at, 9);
  assert.equal(meter.newestDials(at(2, 9), at(2, 5), 2)!.at, 9);
  assert.equal(meter.newestDials(at(1, 9), null, 2), null);
});
