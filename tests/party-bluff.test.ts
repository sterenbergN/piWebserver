import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let bluff: typeof import('../lib/party/games/bluff-clash');
let prompts: typeof import('../lib/party/prompts');

const FACT = { prompt: 'In 1932, the Australian army lost a war against _____.', truth: 'emus', decoys: ['kangaroos', 'drop bears', 'pelicans'] };

test.before(async () => {
  await useTempDataDir();
  bluff = await import('../lib/party/games/bluff-clash');
  prompts = await import('../lib/party/prompts');
  await prompts.savePrompts(prompts.normalizePrompts({ bluffFacts: [FACT] }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bluff.bluffClashLogic.processAction(state, pid, action);

async function start(count = 3, rounds?: number) {
  const state = makeState('bluff-clash', count);
  if (rounds !== undefined) state.settings = { rounds };
  await bluff.bluffClashLogic.onStart(state);
  return state;
}

// "emu" for the truth "emus" was accepted as a lie and scored as fooling people.
test('lies too close to the truth are sent back without giving the truth away', async () => {
  const close: [string, string][] = [
    ['emu', 'emus'], ['The EMUS!', 'emus'], ['a murder of crows', 'murder'], ['house kat', 'house cat'],
    ['flamboyanse', 'flamboyance'], ['guinea pigs', 'guinea pig'], ['churches', 'church'],
  ];
  for (const [lie, truth] of close) assert.equal(bluff.tooCloseToTruth(lie, truth), true, `${lie} ~ ${truth}`);
  const fair: [string, string][] = [['deer', 'beer'], ['bat', 'cat'], ['kangaroos', 'emus'], ['of', 'murder of crows'], ['vinegar', 'urine']];
  for (const [lie, truth] of fair) assert.equal(bluff.tooCloseToTruth(lie, truth), false, `${lie} is a fair lie for ${truth}`);

  const state = await start();
  await act(state, 'p0', { type: 'SUBMIT_BLUFF', bluff: 'emu' });
  assert.equal(state.gameData.bluffs.p0, undefined);
  assert.ok(state.playerData.p0.truthWarning.startsWith(bluff.TOO_CLOSE_MESSAGE));
  assert.ok(!state.playerData.p0.truthWarning.toLowerCase().includes('emus'), 'the warning never names the truth');
});

// Typing guesses until "That's the actual truth!" appeared confirmed the answer for a free +750.
test('hitting the truth while writing costs the truth bonus that round', async () => {
  const state = await start();
  await act(state, 'p0', { type: 'SUBMIT_BLUFF', bluff: 'emus' });
  await act(state, 'p0', { type: 'SUBMIT_BLUFF', bluff: 'wombats' });
  await act(state, 'p1', { type: 'SUBMIT_BLUFF', bluff: 'rabbits' });
  await act(state, 'p2', { type: 'SUBMIT_BLUFF', bluff: 'cane toads' });
  assert.equal(state.phase, 'VOTING');
  const truthId = state.gameData.choices.find((c: any) => c.isTruth).id;
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_VOTE', choiceId: truthId });
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.players.p0.score, 0, 'the prober found the truth but scores nothing for it');
  assert.equal(state.players.p1.score, 750);
  assert.match(state.playerData.p0.message, /no bonus/);
});

// TOTAL_ROUNDS was fixed at 4 whatever the room picked.
test('the room’s rounds setting decides the game length (4 by default)', async () => {
  assert.equal((await start(3, 2)).gameData.totalRounds, 2);
  assert.equal((await start(3, 5)).gameData.totalRounds, 5);
  assert.equal((await start(3)).gameData.totalRounds, bluff.DEFAULT_ROUNDS);
  assert.equal(bluff.DEFAULT_ROUNDS, 4);
});

// The safety bluff filled in a generic joke, useless for a fact.
test('each phone’s safety bluff is a house lie written for this fact', async () => {
  const state = await start(3);
  const offered = state.playerOrder.map((pid) => state.playerData[pid].safetyBluff);
  for (const s of offered) assert.ok(FACT.decoys.includes(s), `${s} is one of this fact's decoys`);
  assert.equal(new Set(offered).size, 3, 'spread across players while there are enough');
  assert.ok(!JSON.stringify(state.playerData).includes('"emus"'), 'the truth never reaches a phone');
});

test('a player leaving stops the round waiting on them', async () => {
  const state = await start(4);
  for (const [pid, lie] of [['p0', 'wombats'], ['p1', 'rabbits'], ['p2', 'cane toads']]) await act(state, pid, { type: 'SUBMIT_BLUFF', bluff: lie });
  assert.equal(state.phase, 'BLUFFING');
  markLeft(state, 'p3');
  await bluff.bluffClashLogic.onPlayerLeft?.(state);
  assert.equal(state.phase, 'VOTING');

  for (const pid of ['p0', 'p1']) {
    const pick = state.playerData[pid].choices[0].id;
    await act(state, pid, { type: 'SUBMIT_VOTE', choiceId: pick });
  }
  markLeft(state, 'p2');
  await bluff.bluffClashLogic.onPlayerLeft?.(state);
  assert.equal(state.phase, 'ROUND_RESULTS');
});
