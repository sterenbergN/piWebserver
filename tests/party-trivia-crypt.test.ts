// Trivia Death's Crypt: everyone plays (calls, candles, the last one breathing), every mini-game
// is a skill or a choice, and every screen of it renders for whoever is looking.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';
import type { Door, MiniGame } from '../lib/party/games/trivia-crypt';

let T: typeof import('../lib/party/games/trivia-death');
let C: typeof import('../lib/party/games/trivia-crypt');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/TriviaDeathViews');
let timelines: typeof import('../lib/party/reveal-timelines');
let pause: typeof import('../lib/party/pause');

test.before(async () => {
  await useTempDataDir();
  T = await import('../lib/party/games/trivia-death');
  C = await import('../lib/party/games/trivia-crypt');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/TriviaDeathViews');
  timelines = await import('../lib/party/reveal-timelines');
  pause = await import('../lib/party/pause');
});

const act = (s: GameState, pid: string, action: any) => T.triviaDeathLogic.processAction(s, pid, action);
const answer = (s: GameState, pid: string, value?: unknown) => act(s, pid, { type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: value });
const call = (s: GameState, pid: string, target: unknown, lives: unknown) => act(s, pid, { type: 'SUBMIT_FATE_CALL', target, lives });
/** The timer running out (a person's Skip carries no deadline). */
const tick = (s: GameState) => act(s, 'host', { type: s.hostData.autoAdvanceAction, deadline: s.hostData.autoAdvanceAt });

/** Everyone has finished: let the hold on the finished game run out. */
const settled = async (s: GameState) => {
  assert.equal(s.hostData.closing, true, 'the room gets a moment first');
  await tick(s);
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
};

async function crypt(mg: MiniGame, floor: string[], players = 4, ghosts: string[] = []) {
  const s = makeState('trivia-death', players);
  await T.triviaDeathLogic.onStart(s);
  for (const pid of ghosts) s.gameData.playerStatuses[pid] = 'ghost';
  s.gameData.killingFloorPlayers = [...floor];
  T.startKillingFloor(s, mg);
  return s;
}

/** Every roll comes out as `value` while `run` runs. */
async function rolling(value: number, run: () => Promise<unknown>) {
  const real = Math.random;
  Math.random = () => value;
  try { await run(); } finally { Math.random = real; }
}
const NEVER = 0.999;

/** A repeatable random source. */
function seeded(seed: number) {
  let a = seed;
  return () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; };
}

const tvHtml = (s: GameState) => renderToStaticMarkup(createElement(views.TriviaDeathHost, { state: { ...s, done: {} }, secondsLeft: 8, pct: 60 }));
const phoneHtml = (s: GameState, pid: string) => {
  const p = playerStream.buildPlayerPayload(s, pid);
  return renderToStaticMarkup(createElement(views.TriviaDeathPhone, { state: p, pd: p.data, hd: p.publicData, paused: false, sendAction: async () => true }));
};

// ─── Calls ──────────────────────────────────────────────────────────────────

test('the Crypt: the safe call a fate each; a right call pays more for a death than for an escape', async () => {
  const s = await crypt('password', ['p0', 'p1'], 5);
  await call(s, 'p2', 'p0', true);
  await call(s, 'p3', 'p1', false);
  await call(s, 'p4', 'p1', true);
  assert.deepEqual(playerStream.buildPlayerPayload(s, 'p0').publicData.calls.p3, { target: 'p1', lives: false }, 'calls are public');
  const { exit } = s.gameData.killingFloorData;
  await answer(s, 'p0', exit);
  await answer(s, 'p1', (exit % 5) + 1);
  await settled(s);
  assert.deepEqual(['p2', 'p3', 'p4'].map((p) => s.gameData.money[p] - 500), [150, 300, 0]);
  assert.equal(s.hostData.callResults.p3.right, true);
  assert.equal(s.hostData.callResults.p4.right, false);
});

test('the Crypt: who may call, and what counts as a call', async () => {
  const s = await crypt('math', ['p0', 'p1']);
  await call(s, 'p0', 'p1', false);
  await call(s, 'p2', 'p3', true);
  await call(s, 'p2', 'p0', 'yes');
  await call(s, 'nobody', 'p0', true);
  assert.deepEqual(s.hostData.calls, {}, 'not from the floor, not about someone safe, not without a side');
  await call(s, 'p2', 'p0', true);
  await call(s, 'p2', 'p1', false);
  assert.deepEqual(s.hostData.calls, { p2: { target: 'p1', lives: false } }, 'one call each; it can be changed');
  s.hostData.callsCloseAt = Date.now() - 5000;
  await call(s, 'p2', 'p0', true);
  await call(s, 'p3', 'p0', true);
  assert.deepEqual(s.hostData.calls, { p2: { target: 'p1', lives: false } }, 'closed');
});

test('the Crypt: someone already safe can’t be called, nor a call on them moved', async () => {
  const s = await crypt('scramble', ['p0', 'p1']);
  await call(s, 'p2', 'p0', false);
  await answer(s, 'p0', s.gameData.killingFloorData.word);
  assert.equal(s.phase, 'KILLING_FLOOR');
  await call(s, 'p3', 'p0', true);
  assert.equal(s.hostData.calls.p3, undefined, 'free money');
  await call(s, 'p2', 'p1', false);
  assert.equal(s.hostData.calls.p2.target, 'p0', 'no running from a lost call');
});

test('the Crypt: a leaver’s call goes with them, and so do the calls about them', async () => {
  const s = await crypt('math', ['p0', 'p1'], 5);
  await call(s, 'p2', 'p0', false);
  await call(s, 'p3', 'p1', false);
  await call(s, 'p4', 'p1', false);
  for (const pid of ['p4', 'p0']) {
    markLeft(s, pid);
    await T.triviaDeathLogic.onPlayerLeft(s, pid);
  }
  assert.deepEqual(s.hostData.calls, { p3: { target: 'p1', lives: false } });
  await call(s, 'p2', 'p1', false);
  await tick(s);
  assert.deepEqual(Object.keys(s.hostData.callResults).sort(), ['p2', 'p3']);
  assert.ok(!('p4' in s.hostData.callResults));
});

// ─── Ghosts ─────────────────────────────────────────────────────────────────

test('ghosts: three candles, from right answers and right calls, bring one back; a wrong answer snuffs one', async () => {
  const s = makeState('trivia-death', 3);
  await T.triviaDeathLogic.onStart(s);
  s.gameData.playerStatuses.p2 = 'ghost';
  s.gameData.ghostStreaks.p2 = 1;
  const q = s.gameData.questions[0];
  for (const p of ['p0', 'p2']) await act(s, p, { type: 'SUBMIT_TRIVIA_ANSWER', answer: q.answer });
  await act(s, 'p1', { type: 'SUBMIT_TRIVIA_ANSWER', answer: (q.answer + 1) % 4 });
  assert.equal(s.gameData.ghostStreaks.p2, 2);
  assert.equal(s.gameData.money.p2, 700);
  assert.ok(s.gameData.money.p0 > s.gameData.money.p2, 'staying alive pays better');

  T.startKillingFloor(s, 'math');
  await call(s, 'p2', 'p1', false);
  await tick(s);
  assert.equal(s.gameData.playerStatuses.p2, 'alive');
  assert.equal(s.gameData.ghostStreaks.p2, 0);
  assert.equal(s.hostData.callResults.p2.revived, true);
  assert.equal(s.gameData.money.p2, 700 + 300 + 500);
  const phone = playerStream.buildPlayerPayload(s, 'p2');
  assert.equal(phone.data.status, 'ghost', 'the header waits for the TV to tell it');

  // A wrong answer costs one candle, not all of them.
  const g = makeState('trivia-death', 3);
  await T.triviaDeathLogic.onStart(g);
  g.gameData.playerStatuses.p2 = 'ghost';
  g.gameData.ghostStreaks.p2 = 2;
  await act(g, 'host', { type: 'FORCE_TRIVIA_REVEAL' });
  assert.equal(g.gameData.ghostStreaks.p2, 1);
});

test('the last one breathing is named, and paid, once the others are gone', async () => {
  const s = await crypt('math', ['p1', 'p2'], 3);
  await tick(s);
  assert.equal(s.hostData.lastBreathing, 'p0');
  assert.equal(s.gameData.money.p0, 750);
  assert.equal(s.hostData.revealExtras.last, true);
  const r = timelines.killingFloorReveal(0, 2, s.hostData.revealExtras);
  assert.equal(s.hostData.revealMs, r.timeline[r.timeline.length - 1], 'phones wait for that too');

  const all = await crypt('math', ['p0', 'p1', 'p2'], 3);
  await tick(all);
  assert.equal(all.hostData.lastBreathing, null);
  assert.equal(all.hostData.nobodyBreathing, true);
  await act(all, 'host', { type: 'NEXT_TRIVIA_ROUND' });
  assert.equal(all.phase, 'QUESTION', 'ghosts carry on');
});

// ─── Grave Robbers ──────────────────────────────────────────────────────────

test('Grave Robbers: climb out with the gold, or be there when the dead wake', async () => {
  const s = await crypt('spin', ['p0', 'p1']);
  await answer(s, 'p0');
  assert.deepEqual(s.hostData.grave.out, {}, 'no way out before the second scoop');
  await rolling(NEVER, () => tick(s));
  assert.equal(s.hostData.grave.scoop, 2);
  assert.ok(s.hostData.autoAdvanceAt > Date.now(), 'the next scoop is booked');
  await answer(s, 'p0');
  await rolling(0, () => tick(s));
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  assert.deepEqual(s.hostData.dead, ['p1']);
  assert.equal(s.gameData.money.p0, 500 + C.GRAVE_GOLD[2]);
  assert.equal(s.gameData.money.p1, 500, 'the dead keep their gold');
});

test('Grave Robbers: it always ends, digging to the bottom pays most, and Skip lets everyone out', async () => {
  const s = await crypt('spin', ['p0']);
  let ticks = 0;
  await rolling(NEVER, async () => { while (s.phase === 'KILLING_FLOOR') { await tick(s); ticks++; } });
  assert.equal(ticks, C.GRAVE_SCOOPS - 1);
  assert.deepEqual(s.hostData.survived, ['p0']);
  assert.equal(s.gameData.money.p0, 500 + C.GRAVE_GOLD[C.GRAVE_SCOOPS]);
  assert.ok(ticks * C.GRAVE_SCOOP_MS < 20000);
  for (let i = 3; i < C.GRAVE_GOLD.length; i++) assert.ok(C.GRAVE_GOLD[i] > C.GRAVE_GOLD[i - 1] && C.GRAVE_RISK[i] > C.GRAVE_RISK[i - 1]);

  const skipped = await crypt('spin', ['p0', 'p1']);
  await act(skipped, 'host', { type: 'GRAVE_DIG' });
  assert.deepEqual(skipped.hostData.dead, []);
  // The last digger leaving ends it for those already out.
  const left = await crypt('spin', ['p0', 'p1']);
  await rolling(NEVER, () => tick(left));
  await answer(left, 'p0');
  markLeft(left, 'p1');
  await T.triviaDeathLogic.onPlayerLeft(left, 'p1');
  await settled(left);
});

// ─── The Knocking Coffin ────────────────────────────────────────────────────

test('the Knocking Coffin: keep it for cash, or shove it at someone who then can’t shove it back', async () => {
  const s = await crypt('hotpotato', ['p0', 'p1', 'p2']);
  const holder = s.gameData.hotPotatoHolder as string;
  const [a, b] = ['p0', 'p1', 'p2'].filter((p) => p !== holder);
  await rolling(NEVER, () => tick(s));
  assert.equal(s.gameData.money[holder], 500 + C.COFFIN_CASH[0], 'held their nerve');
  await answer(s, a, b);
  await answer(s, holder, 'p3');
  assert.equal(s.gameData.hotPotatoHolder, holder, 'only the holder shoves, and only at someone down there');
  await answer(s, holder, a);
  await answer(s, a, b);
  assert.equal(s.gameData.hotPotatoHolder, a, 'stuck with it until the knock');
  await rolling(NEVER, () => tick(s));
  await answer(s, a, b);
  assert.equal(s.gameData.hotPotatoHolder, b, 'after the knock it can move again');
  await act(s, 'host', { type: 'COFFIN_KNOCK' });
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS', 'Skip knocks until it opens');
  assert.deepEqual(s.hostData.dead, [b]);
  assert.ok(C.COFFIN_RISK.length * C.COFFIN_KNOCK_MS < 20000);
  assert.equal(C.COFFIN_RISK[C.COFFIN_RISK.length - 1], 1, 'it always opens in the end');
});

// ─── The Falling Gate ───────────────────────────────────────────────────────

test('the Falling Gate: the phone’s own reaction time decides, not the Wi-Fi; a made-up time doesn’t', async () => {
  const s = await crypt('reaction', ['p0', 'p1']);
  s.hostData.revealAt = Date.now() - 900;
  await act(s, 'p0', { type: 'SUBMIT_KILLING_FLOOR_ANSWER', ms: 400 });
  await act(s, 'p1', { type: 'SUBMIT_KILLING_FLOOR_ANSWER', ms: 250 });
  await settled(s);
  assert.deepEqual(s.hostData.dead, ['p0'], 'p1 was quicker, though it arrived later');

  const cheat = await crypt('reaction', ['p0']);
  cheat.hostData.revealAt = Date.now() + 4000;
  await act(cheat, 'p0', { type: 'SUBMIT_KILLING_FLOOR_ANSWER', ms: 1 });
  await settled(cheat);
  assert.deepEqual(cheat.hostData.dead, ['p0'], 'before the drop is early whatever the phone says');
});

test('the Falling Gate: a bat never comes near the drop or before the clock', async () => {
  for (let i = 0; i < 100; i++) {
    const { hostData: h } = await crypt('reaction', ['p0', 'p1']);
    if (h.batBefore === undefined) continue;
    assert.ok(h.batBefore >= 1100, 'gone well before the drop');
    assert.ok(h.revealAt - h.batBefore >= h.timerStart + 1000);
  }
});

// ─── The puzzles ────────────────────────────────────────────────────────────

/** What each clue on the paper says, read the way a player would. */
function reads(clue: string, doors: Door[]): (d: Door) => boolean {
  const other = doors.find((d) => clue.includes(d.sign));
  if (clue === 'It has a torch') return (d) => d.torch;
  if (clue === 'It has no torch') return (d) => !d.torch;
  if (clue === 'Its number is odd') return (d) => d.n % 2 === 1;
  if (clue === 'Its number is even') return (d) => d.n % 2 === 0;
  assert.ok(other, clue);
  if (clue.includes('left of')) return (d) => d.n < other.n;
  if (clue.includes('right of')) return (d) => d.n > other.n;
  if (clue.includes('not next to')) return (d) => Math.abs(d.n - other.n) !== 1;
  if (clue.includes('next to')) return (d) => Math.abs(d.n - other.n) === 1;
  throw new Error(`unknown clue: ${clue}`);
}

test('the Crypt’s puzzles always have exactly the answer they should', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const rng = seeded(seed);
    const { doors, clues, exit } = C.fiveDoors(rng);
    assert.ok(clues.length >= 2 && clues.length <= 3);
    assert.deepEqual(doors.filter((d) => clues.every((c) => reads(c, doors)(d))).map((d) => d.n), [exit], clues.join(' / '));

    const { numbers, target } = C.skullLock(rng);
    assert.equal(new Set(numbers).size, C.LOCK_SKULLS);
    assert.ok(!numbers.includes(target), 'never a single skull');
    let opens = 0;
    for (let mask = 1; mask < 64; mask++) if (C.opensLock(numbers, target, numbers.map((_, i) => i).filter((i) => mask & (1 << i)))) opens++;
    assert.ok(opens >= 1);

    const { word, scrambled } = C.epitaph(rng);
    assert.notEqual(scrambled, word);
    assert.equal([...scrambled].sort().join(), [...word].sort().join());
  }
  assert.equal(C.opensLock([5, 6, 7], 10, [0, 0]), false, 'a skull counts once');
  assert.equal(C.opensLock([5, 6, 7], 11, ['0', 1]), false);
  // A stuck random source still ends, with a fair puzzle.
  const { doors, clues, exit } = C.fiveDoors(() => 0);
  assert.deepEqual(doors.filter((d) => clues.every((c) => reads(c, doors)(d))).map((d) => d.n), [exit]);
});

test('Five Doors and the lock: no answer is no way out, and the lock can be tried again', async () => {
  const doors = await crypt('password', ['p0', 'p1']);
  assert.equal(JSON.stringify(playerStream.buildPlayerPayload(doors, 'p0')).includes('"exit"'), false, 'the way out never reaches a phone');
  assert.equal('exit' in doors.hostData || 'answer' in doors.hostData, false, 'nor the TV');
  await answer(doors, 'p0', doors.gameData.killingFloorData.exit);
  await tick(doors);
  assert.deepEqual(doors.hostData.dead, ['p1']);

  const lock = await crypt('math', ['p0']);
  await answer(lock, 'p0', [0]);
  assert.equal(lock.phase, 'KILLING_FLOOR');
  assert.equal(lock.playerData.p0.misses, 1);
});

test('the Ferryman’s Fare: the richest can’t simply outbid the rest, and the broke get credit', async () => {
  assert.equal(C.fareCap([5000, 900, 2000]), 900);
  assert.equal(C.fareCap([5000, 0]), C.FERRY_CREDIT);
  const s = await crypt('auction', ['p0', 'p1']);
  s.gameData.money.p1 = 5000;
  s.gameData.killingFloorPlayers = ['p0', 'p1'];
  T.startKillingFloor(s, 'auction');
  await answer(s, 'p1', 5000);
  assert.equal(s.gameData.auctionBids.p1, 500);
});

test('a game plays every mini-game before it repeats one', () => {
  const rng = seeded(7);
  const played: MiniGame[] = [];
  for (let i = 0; i < C.MINI_GAMES.length; i++) played.push(C.pickMiniGame(3, played, rng));
  assert.equal(new Set(played).size, C.MINI_GAMES.length);
  for (let i = 0; i < 50; i++) assert.notEqual(C.pickMiniGame(1, [], rng), 'hotpotato');
});

test('pausing the Crypt moves the calls’ close, the gate’s drop and the next scoop', async () => {
  for (const mg of ['reaction', 'spin'] as const) {
    const s = await crypt(mg, ['p0', 'p1']);
    const key = mg === 'spin' ? 'tickAt' : 'revealAt';
    const [close, at] = [s.hostData.callsCloseAt, s.hostData[key]];
    pause.pauseGame(s, 1000);
    pause.resumeGame(s, 11000);
    assert.equal(s.hostData.callsCloseAt - close, 10000);
    assert.equal(s.hostData[key] - at, 10000);
  }
});

// ─── Time to follow it, and why each one lived or died ──────────────────────

test('the results don’t cut in on the last tap: the finished game stays up for a moment', async () => {
  const s = await crypt('password', ['p0']);
  const { exit } = s.gameData.killingFloorData;
  const before = Date.now();
  await answer(s, 'p0', exit);
  assert.equal(s.phase, 'KILLING_FLOOR', 'one quick player used to end it on the spot');
  assert.ok(s.hostData.autoAdvanceAt - before >= T.CRYPT_HOLD_MS);
  assert.match(tvHtml(s), /That’s everyone/);
  assert.doesNotMatch(phoneHtml(s, 'p1'), /Doomed/, 'nothing left to call');
  // It can be paused, and Skip ends it at once.
  assert.equal(pause.canPause(s), true);
  await act(s, 'host', { type: s.hostData.autoAdvanceAction });
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  const { timeline, beats } = timelines.killingFloorReveal(1, 0);
  assert.ok(timeline[beats.saved[0]] >= 2000, 'and the answer can be read before the first fate');

  // Out of the grave early: no more scoops for an empty one.
  const g = await crypt('spin', ['p0']);
  await rolling(NEVER, () => tick(g));
  await answer(g, 'p0');
  await act(g, 'host', { type: 'GRAVE_DIG', deadline: 1 });
  assert.equal(g.gameData.killingFloorData.scoop, 2);
  await rolling(0, () => settled(g));
  assert.deepEqual(g.hostData.survived, ['p0']);

  // Someone who jumped before the gate gets to see it drop.
  const r = await crypt('reaction', ['p0']);
  await answer(r, 'p0');
  assert.ok(r.hostData.autoAdvanceAt > r.hostData.revealAt);
});

test('the Crypt says why each of them lived or died, in every mini-game', async () => {
  const why = async (mg: MiniGame, floor: string[], play: (s: GameState, d: any) => Promise<unknown>) => {
    const s = await crypt(mg, floor, 5);
    await play(s, s.gameData.killingFloorData);
    for (let i = 0; s.phase === 'KILLING_FLOOR' && i < 10; i++) await tick(s);
    assert.deepEqual(Object.keys(s.hostData.why).sort(), [...floor].sort(), mg);
    for (const text of Object.values(s.hostData.why)) assert.ok(text && String(text).length <= 45, `${mg}: ${text}`);
    assert.deepEqual(playerStream.buildPlayerPayload(s, floor[0]).publicData.why, s.hostData.why);
    return s.hostData.why;
  };
  const tap = (s: GameState, pid: string, ms: number) => act(s, pid, { type: 'SUBMIT_KILLING_FLOOR_ANSWER', ms });
  const dropped = (s: GameState) => { s.hostData.revealAt = Date.now() - 900; };

  // The one nobody could follow: the slowest lives when somebody else broke the rules.
  assert.deepEqual(await why('reaction', ['p0', 'p1', 'p2'], async (s) => { dropped(s); await tap(s, 'p0', 300); await tap(s, 'p1', 620); }),
    { p0: '0.30 s', p1: '0.62 s: slowest, but someone else fell', p2: 'never jumped' });
  assert.deepEqual(await why('reaction', ['p0', 'p1'], async (s) => { dropped(s); await tap(s, 'p0', 300); await tap(s, 'p1', 620); }), { p0: '0.30 s', p1: '0.62 s: the slowest' });
  assert.deepEqual(await why('auction', ['p0', 'p1'], async (s) => { await answer(s, 'p0', 100); await answer(s, 'p1', 200); }), { p0: 'paid $100: the smallest fare', p1: 'paid $200' });
  assert.match((await why('auction', ['p0', 'p1'], async (s) => { await answer(s, 'p0', 0); await answer(s, 'p1', 0); })).p0, /^all paid \$0: (the ferryman picked|not picked)$/);
  const doors = await why('password', ['p0', 'p1', 'p2'], async (s, d) => { await answer(s, 'p0', d.exit); await answer(s, 'p1', (d.exit % 5) + 1); });
  assert.match(doors.p0, /^door \d: the way out$/);
  assert.match(doors.p1, /^door \d: a dead end$/);
  assert.equal(doors.p2, 'never picked a door');
  const math = await why('math', ['p0', 'p1'], async (s) => { await answer(s, 'p0', [0]); });
  assert.deepEqual(math, { p0: '1 wrong try, then out of time', p1: 'never opened the lock' });
  assert.equal((await why('scramble', ['p0'], async (s, d) => { await answer(s, 'p0', d.word); })).p0, 'spelled it right');
  const s2 = await why('memory', ['p0', 'p1'], async (s, d) => { await tick(s); await answer(s, 'p0', d.targetIndex); await answer(s, 'p1', (d.targetIndex + 1) % 6); });
  assert.match(s2.p0, /^found /);
  assert.match(s2.p1, /^picked .+, not /);
  const spin = await why('spin', ['p0', 'p1'], async (s) => { await rolling(NEVER, () => tick(s)); await answer(s, 'p0'); await rolling(0, () => tick(s)); });
  assert.deepEqual(spin, { p0: 'out with $200', p1: 'still digging when the dead woke' });
  assert.deepEqual(new Set(Object.values(await why('hotpotato', ['p0', 'p1'], async () => {}))), new Set(['had the coffin when it opened', 'didn’t have the coffin']));
});

// ─── Screens ────────────────────────────────────────────────────────────────

test('every mini-game renders on the TV and on every kind of phone, with 1 to 8 players', async () => {
  for (const mg of C.MINI_GAMES) {
    for (const [players, down] of [[3, 1], [8, 3], [8, 7]]) {
      if (mg === 'hotpotato' && down === 1) continue;
      const ids = Array.from({ length: down }, (_, i) => `p${i}`);
      const last = `p${players - 1}`;
      const s = await crypt(mg, ids, players, [last]);
      const tv = tvHtml(s);
      assert.ok(tv.includes(C.MINI_GAME_NAMES[mg]), mg);
      assert.ok(tv.includes(s.hostData.miniGameSubtitle.split(/[’'"]/)[0]), 'the TV says how it works');
      assert.ok(phoneHtml(s, 'p0').includes(C.MINI_GAME_NAMES[mg]));
      assert.match(phoneHtml(s, last), /Who will you haunt/);
      await call(s, last, 'p0', false);
      assert.match(phoneHtml(s, 'p0'), /Haunting you: Player/);
      assert.match(tvHtml(s), /cry-call dies/);
      if (mg === 'memory') { await tick(s); assert.match(tvHtml(s), /Where was/); }
      for (let i = 0; s.phase === 'KILLING_FLOOR' && i < 10; i++) await tick(s);
      assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
      const told = tvHtml(s);
      assert.match(told, /who lives\?/);
      assert.doesNotMatch(told, /SLAIN|SURVIVED|kf-dies/, 'nothing before its beat');
      for (const pid of s.playerOrder) assert.match(phoneHtml(s, pid), /Eyes on the TV/);
    }
  }
});

test('phones time the gate themselves: they get the drop, the bat and nothing about the others', async () => {
  const s = await crypt('reaction', ['p0', 'p1']);
  const { publicData } = playerStream.buildPlayerPayload(s, 'p0');
  assert.equal(publicData.revealAt, s.hostData.revealAt);
  assert.equal(publicData.batBefore, s.hostData.batBefore);
});

test('with 16 players the money strip drops the names, so the amounts fit', async () => {
  const strip = async (n: number) => /class="(trv-souls[^"]*)"/.exec(tvHtml(await crypt('password', ['p0', 'p1'], n)))?.[1];
  assert.equal(await strip(8), 'trv-souls');
  assert.equal(await strip(16), 'trv-souls crowd', 'they used to run into each other');
});
