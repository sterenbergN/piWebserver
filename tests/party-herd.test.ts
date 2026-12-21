import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let herd: typeof import('../lib/party/games/herd-mentality');
let prompts: typeof import('../lib/party/prompts');
let views: typeof import('../components/party/games/HerdMentalityViews');

test.before(async () => {
  await useTempDataDir();
  herd = await import('../lib/party/games/herd-mentality');
  prompts = await import('../lib/party/prompts');
  views = await import('../components/party/games/HerdMentalityViews');
  await prompts.savePrompts(prompts.normalizePrompts({ quipClash: ['a'], theFaker: ['x'], bracketBattles: ['y'], herdMentality: ['P1', 'P2', 'P3', 'P4', 'P5'] }));
});

const act = (state: GameState, pid: string, action: any) => herd.herdMentalityLogic.processAction(state, pid, action);

async function start(n: number, rounds?: number) {
  const state = makeState('herd-mentality', n);
  if (rounds) state.settings = { rounds };
  await herd.herdMentalityLogic.onStart(state);
  return state;
}

/** Everyone answers (in seat order) and the herd check is skipped straight to scoring. */
async function answerAll(state: GameState, answers: string[]) {
  for (const [i, a] of answers.entries()) await act(state, state.playerOrder[i], { type: 'SUBMIT_ANSWER', answer: a });
  if (state.phase === 'HERD_CHECK') await act(state, 'host', { type: 'SCORE_HERD' });
  assert.equal(state.phase, 'ROUND_RESULTS');
}

test('answers that mean the same thing match', () => {
  const same: [string, string][] = [
    ['fries', 'fry'], ['Cherries', 'cherry'], ['buses', 'bus'], ['Mac & Cheese', 'mac and cheese'],
    ['café', 'cafe'], ['honey-mustard', 'honey mustard'], ['Chick-fil-A', 'chick fil a'], ['chickfila', 'Chick-fil-A'],
    ['the pizza!', 'Pizza'], ['glasses', 'glass'], ['horses', 'horse'], ['boxes', 'box'], ['dishes', 'dish'],
    ['peaches', 'peach'], ['cookies', 'cookie'], ['apples', 'apple'], ['spagetti', 'spaghetti'], ['chocolate', 'chocolote'],
    ['Pizza', 'piza'], ['tomatoes', 'tomato'], ['Crème brûlée', 'creme brulee'],
  ];
  for (const [a, b] of same) assert.ok(herd.sameHerdAnswer(a, b), `${a} = ${b}`);
  assert.equal(herd.normalizeHerdAnswer('buses'), 'bus', 'not "bu"');
  assert.equal(herd.normalizeHerdAnswer('glass'), 'glass', 'never strip "ss"');
});

test('different answers stay apart', () => {
  const apart: [string, string][] = [
    ['cat', 'car'], ['mouse', 'moose'], ['horse', 'house'], ['bear', 'beer'], ['dog', 'dig'],
    ['lemon', 'melon'], ['ranch', 'french'], ['tea', 'pea'], ['pie', 'pig'], ['Mac and cheese', 'Mac n cheese'],
  ];
  for (const [a, b] of apart) assert.ok(!herd.sameHerdAnswer(a, b), `${a} ≠ ${b}`);
});

test('a herd check comes between answering and scoring, and merging groups changes the herd', async () => {
  const state = await start(5);
  for (const [i, a] of ['Ranch', 'ranch dressing', 'Ranch dressing', 'BBQ', 'Ketchup'].entries()) {
    await act(state, state.playerOrder[i], { type: 'SUBMIT_ANSWER', answer: a });
  }
  assert.equal(state.phase, 'HERD_CHECK', 'no scores yet');
  assert.ok(Object.values(state.players).every((p) => p.score === 0));
  assert.equal(state.hostData.autoAdvanceAction, 'SCORE_HERD');
  const groups = state.hostData.groups as any[];
  const ranch = groups.find((g) => g.label === 'Ranch');
  const dressing = groups.find((g) => g.label === 'ranch dressing');
  await act(state, 'host', { type: 'MERGE_HERD_GROUPS', a: ranch.key, b: dressing.key });
  assert.equal(state.hostData.groups.length, 3);
  await act(state, 'host', { type: 'SCORE_HERD' });
  for (const pid of ['p0', 'p1', 'p2']) assert.equal(state.players[pid].score, herd.HERD_POINTS);
  assert.equal(state.players.p3.score, 0);
});

test('nobody merging lets the timer score it as it is', async () => {
  const state = await start(4);
  for (const [i, a] of ['Ranch', 'Ranch', 'BBQ', 'Mayo'].entries()) await act(state, state.playerOrder[i], { type: 'SUBMIT_ANSWER', answer: a });
  assert.equal(state.phase, 'HERD_CHECK');
  await act(state, 'host', { type: state.hostData.autoAdvanceAction });
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.players.p0.score, herd.HERD_POINTS);
});

test('a tie for the biggest group is a split herd: nobody scores', async () => {
  const state = await start(4);
  await answerAll(state, ['Cats', 'Cats', 'Dogs', 'Dogs']);
  assert.equal(state.hostData.splitHerd, true);
  assert.ok(Object.values(state.players).every((p) => p.score === 0));
});

test('the Pink Cow goes only to a lone odd answer when everyone else matched, and stays until passed', async () => {
  const state = await start(4);
  await answerAll(state, ['Taco', 'Taco', 'Pizza', 'Sushi']);
  assert.equal(state.hostData.pinkCowHolder, null, 'two odd answers: no cow');
  await act(state, 'host', { type: 'NEXT_HERD_ROUND' });
  await answerAll(state, ['Red', 'Red', 'Red', 'Blue']);
  assert.equal(state.hostData.pinkCowHolder, 'p3', 'everyone else agreed');
  await act(state, 'host', { type: 'NEXT_HERD_ROUND' });
  await answerAll(state, ['A', 'A', 'B', 'C']);
  assert.equal(state.hostData.pinkCowHolder, 'p3', 'nobody earned it, so p3 keeps it');
  await act(state, 'host', { type: 'NEXT_HERD_ROUND' });
  await answerAll(state, ['Up', 'Down', 'Down', 'Down']);
  assert.equal(state.hostData.pinkCowHolder, 'p0', 'passed on');
});

test('whoever ends with the Pink Cow loses points, and the final screen says so', async () => {
  const state = await start(3, 2);
  await answerAll(state, ['Red', 'Red', 'Blue']);
  await act(state, 'host', { type: 'NEXT_HERD_ROUND' });
  state.players.p2.score = 2500;
  await answerAll(state, ['X', 'Y', 'Z']);
  await act(state, 'host', { type: 'NEXT_HERD_ROUND' });
  assert.equal(state.phase, 'FINAL_RESULTS', 'the rounds setting is honoured');
  assert.equal(state.players.p2.score, 2500 - herd.PINK_COW_PENALTY);
  assert.equal(state.hostData.pinkCowPenalty, herd.PINK_COW_PENALTY);
  const html = renderToStaticMarkup(createElement(views.HerdMentalityHost, { state: { ...state, done: {} }, secondsLeft: null, pct: 100, seated: [], sendAction: async () => true }));
  assert.ok(html.includes('Pink Cow') && html.includes('1,000'));
});

test('the rounds setting is used, with 5 by default', async () => {
  assert.equal((await start(3)).gameData.totalRounds, herd.DEFAULT_ROUNDS);
  assert.equal((await start(3, 3)).gameData.totalRounds, 3);
});

test('results put lone answers in one row and the herd last, so 16 players fit', async () => {
  const state = await start(16);
  const answers = ['Ranch', 'Ranch', 'Ranch', 'Ranch', 'Ranch', 'BBQ', 'BBQ', 'BBQ', 'Mayo', 'Mayo', 'Ketchup', 'Mustard', 'Hot sauce', 'Aioli', 'Salsa', 'Honey'];
  await answerAll(state, answers);
  const groups = state.hostData.groups as any[];
  assert.deepEqual(groups.map((g) => g.playerIds.length), [2, 3, 5], 'smallest first, herd last');
  assert.equal(groups[2].isMajority, true);
  assert.equal(state.hostData.loneWolves.length, 6, 'six lone answers in one row');
  // Long enough for the TV to land every row (lib/party/reveal-timelines.ts) and read them; tests/party-herd-show.test.ts has the rest.
  assert.equal(state.hostData.timerDuration, 11);
});

test('a player leaving never stalls a phase or keeps the cow', async () => {
  const state = await start(4);
  for (const [i, a] of ['A', 'A', 'B'].entries()) await act(state, state.playerOrder[i], { type: 'SUBMIT_ANSWER', answer: a });
  assert.equal(state.phase, 'PROMPTING');
  markLeft(state, 'p3');
  herd.herdMentalityLogic.onPlayerLeft(state, 'p3');
  assert.equal(state.phase, 'HERD_CHECK', 'everyone left had answered');
  markLeft(state, 'p2');
  herd.herdMentalityLogic.onPlayerLeft(state, 'p2');
  assert.ok(!(state.hostData.groups as any[]).some((g) => g.playerIds.includes('p2')), 'the leaver\'s answer is gone from the check');
  await act(state, 'host', { type: 'SCORE_HERD' });
  assert.equal(state.players.p0.score, herd.HERD_POINTS);
});
