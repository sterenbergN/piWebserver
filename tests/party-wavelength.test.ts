// Mind Meter's rules (game id `wavelength`): everyone writes at once, one round a clue, one shared
// needle, and points that reward the team and whoever was right when the team wasn't.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let W: typeof import('../lib/party/games/wavelength');
let M: typeof import('../lib/party/mind-meter');
let playerStream: typeof import('../lib/party/player-stream');
let progress: typeof import('../lib/party/progress');

test.before(async () => {
  await useTempDataDir();
  W = await import('../lib/party/games/wavelength');
  M = await import('../lib/party/mind-meter');
  playerStream = await import('../lib/party/player-stream');
  progress = await import('../lib/party/progress');
});

const act = (s: GameState, pid: string, action: any) => W.wavelengthLogic.processAction(s, pid, action);
const giverOf = (s: GameState): string => s.gameData.psychicId;
const guessers = (s: GameState) => s.playerOrder.filter((p) => p !== giverOf(s) && !s.players[p].left);
const next = (s: GameState) => act(s, 'host', { type: 'NEXT_WAVELENGTH_ROUND' });

async function writing(players: number, rounds?: number): Promise<GameState> {
  const s = makeState('wavelength', players);
  if (rounds) s.settings = { rounds };
  await W.wavelengthLogic.onStart(s);
  return s;
}
async function writeAll(s: GameState) {
  for (const p of s.playerOrder) if (!s.players[p].left && s.phase === 'CLUE_GIVING') await act(s, p, { type: 'SUBMIT_CLUE', clue: 'Lukewarm tea' });
}
async function started(players: number, rounds?: number): Promise<GameState> {
  const s = await writing(players, rounds);
  await writeAll(s);
  assert.equal(s.phase, 'DIALING');
  return s;
}
/** Everyone locks the same distance from the target. */
async function dialAll(s: GameState, off = 0) {
  for (const p of guessers(s)) await act(s, p, { type: 'SUBMIT_DIAL', value: s.gameData.target + off });
}

test('everyone writes a clue at once, then each clue gets one round, also with 16 players', async () => {
  for (const n of [2, 3, 8, 16]) {
    const s = await started(n);
    const givers: string[] = [];
    while (s.phase !== 'FINAL_RESULTS') {
      if (s.phase === 'CLUE_GIVING') { await writeAll(s); continue; }
      givers.push(giverOf(s));
      await dialAll(s);
      assert.equal(s.phase, 'ROUND_RESULTS');
      await next(s);
    }
    const each = n === 2 ? 2 : 1;
    for (const p of s.playerOrder) assert.equal(givers.filter((g) => g === p).length, each, `${p} of ${n}`);
  }
});

test('the rounds setting is laps for everyone, never more rounds than a full room once', () => {
  assert.equal(W.wavelengthRounds(3, 2), 6);
  assert.equal(W.wavelengthRounds(16), 16);
  assert.equal(W.wavelengthRounds(12, 3), 12, 'a second lap would not fit, so nobody gets an extra turn');
  assert.equal(W.wavelengthRounds(2), 4);
});

test('a full room is over in under 15 minutes even if every clock runs out', async () => {
  const s = await writing(16);
  let seconds = 0;
  while (s.phase !== 'FINAL_RESULTS') {
    seconds += s.hostData.timerDuration;
    if (s.phase === 'CLUE_GIVING') await writeAll(s);
    else await act(s, 'host', { type: s.hostData.autoAdvanceAction });
  }
  assert.ok(seconds < 15 * 60, `${seconds}s`);
});

test('every timed phase says when it ends and what happens then', async () => {
  const s = await writing(3);
  assert.equal(s.hostData.autoAdvanceAction, 'FORCE_DIALING');
  await writeAll(s);
  assert.equal(s.hostData.autoAdvanceAction, 'FORCE_WAVELENGTH_RESULTS');
  await act(s, 'host', { type: 'FORCE_WAVELENGTH_RESULTS' });
  assert.equal(s.hostData.autoAdvanceAction, 'NEXT_WAVELENGTH_ROUND');
  assert.ok(s.hostData.autoAdvanceAt > Date.now());
});

test('scoring: the needle pays everyone the same; a guesser who was closer gets a bonus', () => {
  // Two on the target, one far off: the needle is 20 out, so the team gets nothing.
  const r = W.scoreMeter({ a: 30, b: 30, c: 90 }, 30, 1);
  assert.equal(r.needle, 50);
  assert.equal(r.teamPoints, 0);
  assert.equal(r.results.a.bonus, 200, '20 steps better than the team');
  assert.equal(r.results.c.bonus, 0);
  // Everyone on it: nobody beat the team, so everyone scores the same.
  const all = W.scoreMeter({ a: 60, b: 61, c: 59 }, 60, 1);
  assert.equal(all.teamPoints, M.ZONES[0].points);
  assert.ok(Object.values(all.results).every((x) => x.bonus === 0 && x.points === M.ZONES[0].points));
  assert.equal(W.scoreMeter({ a: 60, b: 61 }, 60, 2).teamPoints, M.ZONES[0].points * 2);
  assert.equal(W.scoreMeter({}, 60, 1).needle, null);
  assert.equal(M.heroBonus(0, 80), M.HERO_BONUS.max);
  assert.equal(M.heroBonus(9, 11), M.HERO_BONUS.min);
});

test('the clue-giver scores what the team scores, never more, at any size', async () => {
  for (const n of [2, 3, 16]) {
    const s = await started(n);
    const giver = giverOf(s);
    await dialAll(s, 7);
    assert.equal(s.players[giver].score, M.ZONES[1].points);
    for (const p of guessers(s)) assert.ok(s.players[p].score >= s.players[giver].score, `${n} players`);
  }
});

test('two players: a bullseye earns the only guesser a little extra, so games don\'t all end level', async () => {
  const s = await started(2);
  const [g] = guessers(s);
  await dialAll(s);
  assert.equal(s.players[g].score - s.players[giverOf(s)].score, M.SOLO_BONUS);
});

test('the last round is worth double, also when missed turns made the game shorter', async () => {
  const s = await writing(4);
  for (const p of ['p0', 'p1', 'p2']) await act(s, p, { type: 'SUBMIT_CLUE', clue: 'tea' });
  await act(s, 'host', { type: 'FORCE_DIALING' });
  assert.equal(s.phase, 'DIALING');
  assert.deepEqual(s.hostData.noClue, ['Player 3']);
  const seen: number[] = [];
  while (s.phase === 'DIALING') {
    seen.push(s.hostData.multiplier);
    assert.equal(s.hostData.totalRounds, 3);
    await dialAll(s);
    await next(s);
  }
  assert.deepEqual(seen, [1, 1, 2]);
  assert.equal(s.phase, 'FINAL_RESULTS');
  assert.equal(W.roundMultiplier(1, 1), 1, 'a one-round game isn\'t all double');
});

test('you can unlock and move while there\'s time, but not once everyone is locked', async () => {
  const s = await started(4);
  const [a, b, c] = guessers(s);
  await act(s, a, { type: 'SUBMIT_DIAL', value: 20 });
  assert.equal(progress.doneMap(s)[a], true);
  await act(s, a, { type: 'SUBMIT_DIAL_UNLOCK' });
  assert.ok(!progress.doneMap(s)[a]);
  assert.equal(s.playerData[a].lockedDial, null);
  for (const p of [a, b, c]) await act(s, p, { type: 'SUBMIT_DIAL', value: 80 });
  assert.equal(s.phase, 'ROUND_RESULTS');
  assert.equal(s.hostData.results[a].value, 80);
  await act(s, a, { type: 'SUBMIT_DIAL_UNLOCK' });
  assert.equal(s.phase, 'ROUND_RESULTS');
  assert.equal(s.hostData.needle, 80);
});

test('someone who never touched it doesn\'t pull the needle', async () => {
  const s = await started(4);
  const [a, b] = guessers(s);
  await act(s, a, { type: 'SUBMIT_DIAL', value: 90 });
  await act(s, b, { type: 'SUBMIT_DIAL', value: 80 });
  await act(s, 'host', { type: 'FORCE_WAVELENGTH_RESULTS' });
  assert.equal(s.hostData.needle, 85, 'the third guesser isn\'t counted as the middle');
  assert.equal(Object.keys(s.hostData.results).length, 2);
});

test('the clue-giver and the TV can\'t lock a spot; junk values are refused', async () => {
  const s = await started(3);
  const [g] = guessers(s);
  await act(s, giverOf(s), { type: 'SUBMIT_DIAL', value: 50 });
  await act(s, 'host', { type: 'SUBMIT_DIAL', value: 50 });
  await act(s, g, { type: 'SUBMIT_DIAL', value: 'NaN' });
  await act(s, g, { type: 'SUBMIT_DIAL', value: Infinity });
  assert.deepEqual(s.gameData.dials, {});
  await act(s, g, { type: 'SUBMIT_DIAL', value: 400 });
  assert.equal(s.gameData.dials[g], 100);
});

test('clues with numbers or % are refused with a friendly message, and a clue can be changed', async () => {
  const s = await writing(3);
  for (const bad of ['42', 'about 70%', 'top ５ percent']) {
    await act(s, 'p0', { type: 'SUBMIT_CLUE', clue: bad });
    assert.match(s.playerData.p0.clueError, /numbers/, bad);
  }
  assert.ok(!progress.doneMap(s).p0);
  await act(s, 'p0', { type: 'SUBMIT_CLUE', clue: 'seventy-ish vibes' });
  assert.equal(progress.doneMap(s).p0, true, 'number words are fine');
  await act(s, 'p0', { type: 'SUBMIT_CLUE', clue: 'soup' });
  await act(s, 'p1', { type: 'SUBMIT_CLUE', clue: 'tea' });
  await act(s, 'p2', { type: 'SUBMIT_CLUE', clue: 'ice' });
  assert.equal(s.hostData.clue, 'soup');
});

test('nobody writes anything: say so and move on, never stuck', async () => {
  const s = await writing(3);
  await act(s, 'host', { type: 'FORCE_DIALING' });
  assert.equal(s.phase, 'ROUND_RESULTS');
  assert.equal(s.hostData.voided, true);
  assert.equal(playerStream.buildPlayerPayload(s, 'p1').publicData.voided, true);
  await next(s);
  assert.equal(s.phase, 'FINAL_RESULTS');
});

test('leavers: the room stops waiting, their unplayed clue goes too, and one that\'s up stays', async () => {
  const leave = async (s: GameState, p: string) => { markLeft(s, p); await W.wavelengthLogic.onPlayerLeft?.(s, p); };
  let s = await writing(4);
  for (const p of ['p0', 'p1', 'p2']) await act(s, p, { type: 'SUBMIT_CLUE', clue: 'tea' });
  await leave(s, 'p3');
  assert.equal(s.phase, 'DIALING');
  assert.equal(s.hostData.totalRounds, 3);
  // The clue-giver leaves mid-round: their clue is up, so it's played.
  await leave(s, giverOf(s));
  assert.equal(s.phase, 'DIALING');
  await dialAll(s);
  assert.equal(s.phase, 'ROUND_RESULTS');
  // One player left: the game ends.
  await leave(s, 'p2');
  await next(s);
  assert.equal(s.phase, 'FINAL_RESULTS');

  s = await started(4);
  const [a, b, c] = guessers(s);
  await act(s, a, { type: 'SUBMIT_DIAL', value: 50 });
  await act(s, b, { type: 'SUBMIT_DIAL', value: 50 });
  assert.equal(s.phase, 'DIALING');
  await leave(s, c);
  assert.equal(s.phase, 'ROUND_RESULTS');
});

test('nobody else is told a secret spot before its reveal', async () => {
  const s = await writing(3);
  assert.doesNotMatch(JSON.stringify(s.hostData), /target|spectrum/);
  await writeAll(s);
  assert.equal(s.hostData.target, undefined);
  for (const p of guessers(s)) assert.equal(playerStream.buildPlayerPayload(s, p).data.target, null);
  assert.equal(playerStream.buildPlayerPayload(s, giverOf(s)).data.target, s.gameData.target);
});

test('spots are said in words, never as a number', () => {
  const ends = ['Cold', 'Hot'];
  assert.equal(M.spotWords(50, ends), 'dead centre');
  assert.match(M.spotWords(2, ends), /Cold/);
  assert.match(M.spotWords(98, ends), /Hot/);
  for (let v = 0; v <= 100; v++) assert.doesNotMatch(M.spotWords(v, ends), /\d|%/);
});
