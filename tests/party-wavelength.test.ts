import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let logic: typeof import('../lib/party/games/wavelength').wavelengthLogic;
let playerStream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  ({ wavelengthLogic: logic } = await import('../lib/party/games/wavelength'));
  playerStream = await import('../lib/party/player-stream');
});

async function started(players: number, rounds?: number): Promise<GameState> {
  const state = makeState('wavelength', players);
  if (rounds) state.settings = { rounds };
  await logic.onStart(state);
  return state;
}

const clue = (s: GameState, text = 'Lukewarm tea') => logic.processAction(s, s.gameData.psychicId, { type: 'SUBMIT_CLUE', clue: text });
const next = (s: GameState) => logic.processAction(s, 'host', { type: 'NEXT_WAVELENGTH_ROUND' });

/** Play a whole game where everyone dials the target; returns the Psychics in order. */
async function playThrough(s: GameState): Promise<string[]> {
  const psychics: string[] = [];
  while (s.phase !== 'FINAL_RESULTS') {
    assert.equal(s.phase, 'CLUE_GIVING');
    psychics.push(s.gameData.psychicId);
    await clue(s);
    for (const p of s.playerOrder) if (p !== s.gameData.psychicId) await logic.processAction(s, p, { type: 'SUBMIT_DIAL', value: s.gameData.target });
    assert.equal(s.phase, 'ROUND_RESULTS');
    await next(s);
  }
  return psychics;
}

test('Wavelength: everyone is the Psychic once, however many play', async () => {
  for (const n of [3, 6, 8]) {
    const s = await started(n);
    assert.equal(s.gameData.totalRounds, n);
    const psychics = await playThrough(s);
    assert.deepEqual([...psychics].sort(), [...s.playerOrder].sort(), `${n} players`);
  }
});

test('Wavelength: the host\'s rounds setting sets how many times round, within a cap', async () => {
  assert.equal((await started(3, 2)).gameData.totalRounds, 6, 'each Psychic twice');
  assert.equal((await started(14)).gameData.totalRounds, 12, 'capped');
  assert.equal((await started(2)).gameData.totalRounds, 4, 'two players go round twice');
});

test('Wavelength: the Psychic scores 60% of the guessers\' average, not their sum', async () => {
  const s = await started(6);
  const psychic = s.gameData.psychicId;
  await clue(s);
  for (const p of s.playerOrder) if (p !== psychic) await logic.processAction(s, p, { type: 'SUBMIT_DIAL', value: s.gameData.target });
  assert.equal(s.hostData.psychicBonus, 480, 'five bullseyes average 800');
  assert.equal(s.players[psychic].score, 480);
});

test('Wavelength: the Psychic order is fixed at the start, so a dropout doesn\'t skip anyone', async () => {
  const s = await started(4);
  const order = [s.gameData.psychicId];
  await clue(s);
  await logic.processAction(s, 'host', { type: 'FORCE_WAVELENGTH_RESULTS' });
  await next(s);
  order.push(s.gameData.psychicId);
  assert.deepEqual(order, ['p0', 'p1']);
  // p0 has had their turn and leaves; p2 is still next, then p3.
  markLeft(s, 'p0');
  await clue(s);
  await logic.processAction(s, 'host', { type: 'FORCE_WAVELENGTH_RESULTS' });
  await next(s);
  assert.equal(s.gameData.psychicId, 'p2');
});

test('Wavelength: a Psychic who isn\'t there is skipped at the start of the round', async () => {
  const s = makeState('wavelength', 3);
  s.players.p0.connected = false;
  s.players.p0.disconnectedAt = Date.now() - 60_000;
  await logic.onStart(s);
  assert.equal(s.gameData.psychicId, 'p1');
});

test('Wavelength: no clue by the timer skips the round instead of everyone dialing blind', async () => {
  const s = await started(4);
  await logic.processAction(s, 'host', { type: 'FORCE_DIALING' });
  assert.equal(s.phase, 'ROUND_RESULTS');
  assert.equal(s.hostData.voided, true);
  assert.equal(playerStream.buildPlayerPayload(s, 'p1').publicData.voided, true);
  assert.ok(Object.values(s.players).every((p) => p.score === 0), 'nobody scores');
  await next(s);
  assert.equal(s.phase, 'CLUE_GIVING');
  assert.equal(s.gameData.round, 2);
});

test('Wavelength: the Psychic leaving voids the round; a guesser leaving stops the wait', async () => {
  let s = await started(4);
  const psychic = s.gameData.psychicId;
  markLeft(s, psychic);
  await logic.onPlayerLeft?.(s, psychic);
  assert.equal(s.phase, 'ROUND_RESULTS');
  assert.equal(s.hostData.voided, true);

  s = await started(4);
  await clue(s);
  await logic.processAction(s, 'p1', { type: 'SUBMIT_DIAL', value: 50 });
  await logic.processAction(s, 'p2', { type: 'SUBMIT_DIAL', value: 50 });
  assert.equal(s.phase, 'DIALING');
  markLeft(s, 'p3');
  await logic.onPlayerLeft?.(s, 'p3');
  assert.equal(s.phase, 'ROUND_RESULTS');
});

test('Wavelength: clues with numbers or % are refused with a friendly message', async () => {
  const s = await started(3);
  for (const bad of [String(s.gameData.target), 'about 70%', 'top ５ percent']) {
    await clue(s, bad);
    assert.equal(s.phase, 'CLUE_GIVING', `"${bad}" refused`);
    assert.match(s.playerData[s.gameData.psychicId].clueError, /numbers/);
  }
  await clue(s, 'seventy-ish vibes');
  assert.equal(s.phase, 'DIALING', 'number words are fine');
});
