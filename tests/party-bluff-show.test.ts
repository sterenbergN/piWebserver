import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let bluff: typeof import('../lib/party/games/bluff-clash');
let prompts: typeof import('../lib/party/prompts');
let timing: typeof import('../lib/party/games/reveal-timing');
let views: typeof import('../components/party/games/BluffClashViews');

const FACTS = [
  { prompt: 'In 1932, the Australian army lost a war against _____.', truth: 'emus', decoys: ['kangaroos', 'drop bears', 'pelicans'] },
  { prompt: 'A group of crows is called _____.', truth: 'a murder', decoys: ['a party', 'a flock', 'a crew'] },
];

test.before(async () => {
  await useTempDataDir();
  bluff = await import('../lib/party/games/bluff-clash');
  prompts = await import('../lib/party/prompts');
  timing = await import('../lib/party/games/reveal-timing');
  views = await import('../components/party/games/BluffClashViews');
  await prompts.savePrompts(prompts.normalizePrompts({ bluffFacts: FACTS }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bluff.bluffClashLogic.processAction(state, pid, action);
const choiceOf = (state: GameState, pred: (c: any) => boolean) => state.gameData.choices.find(pred).id as string;
const lieBy = (state: GameState, pid: string) => choiceOf(state, (c) => c.authorIds.includes(pid));
const truthId = (state: GameState) => choiceOf(state, (c) => c.isTruth);
const last = (t: number[]) => t[t.length - 1];

async function bluffAll(state: GameState) {
  const lies: Record<string, string> = { p0: 'wombats', p1: 'rabbits', p2: 'cane toads', p3: 'possums' };
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_BLUFF', bluff: lies[pid] });
}

test('the last round is the Final Fib: ×2, or ×3 in a 5-round game', () => {
  assert.equal(bluff.bluffMultiplier(4, 4), 2);
  assert.equal(bluff.bluffMultiplier(3, 4), 1);
  assert.equal(bluff.bluffMultiplier(5, 5), 3);
  assert.equal(bluff.bluffMultiplier(2, 2), 2);
  assert.equal(bluff.bluffMultiplier(1, 1), 1, 'a one-round game has no Final Fib');
});

test('Final Fib points are multiplied, and the TV and phones are told before anyone writes', async () => {
  const state = makeState('bluff-clash', 3);
  state.settings = { rounds: 2 };
  await bluff.bluffClashLogic.onStart(state);
  assert.equal(state.hostData.finalFib, false);
  await act(state, 'host', { type: 'FORCE_BLUFF_VOTING' });
  await act(state, 'host', { type: 'FORCE_BLUFF_RESULTS' });
  await act(state, 'host', { type: 'NEXT_BLUFF_ROUND' });
  assert.equal(state.phase, 'BLUFFING');
  assert.equal(state.hostData.finalFib, true);
  assert.equal(state.hostData.multiplier, 2);
  assert.equal(state.playerData.p0.finalFib, true);

  const before = Object.fromEntries(state.playerOrder.map((pid) => [pid, state.players[pid].score]));
  await bluffAll(state);
  assert.equal(state.phase, 'VOTING');
  assert.equal(state.hostData.finalFib, true);
  await act(state, 'p1', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p0') });
  await act(state, 'p0', { type: 'SUBMIT_VOTE', choiceId: truthId(state) });
  await act(state, 'p2', { type: 'SUBMIT_VOTE', choiceId: truthId(state) });
  assert.equal(state.phase, 'ROUND_RESULTS');
  const gained = (pid: string) => state.players[pid].score - before[pid];
  assert.equal(gained('p0'), 750 * 2 + 400 * 2, 'found the truth and fooled one player, both ×2');
  assert.equal(gained('p1'), 0);
  assert.equal(gained('p2'), 1500);
});

test('the reveal goes lie by lie (fewest fooled first), the truth last, and the phase covers it', async () => {
  const state = makeState('bluff-clash', 4);
  state.settings = { rounds: 3 };
  await bluff.bluffClashLogic.onStart(state);
  await bluffAll(state);
  // p0's lie fools p1 and p2; p1's fools p3; p2 and p3's fool nobody; nobody finds the truth but p0.
  await act(state, 'p1', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p0') });
  await act(state, 'p2', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p0') });
  await act(state, 'p3', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p1') });
  assert.equal(state.phase, 'VOTING');
  assert.equal(state.playerData.p3.votedText, 'rabbits', 'a locked-in phone can show what it picked');
  await act(state, 'p0', { type: 'SUBMIT_VOTE', choiceId: truthId(state) });
  assert.equal(state.phase, 'ROUND_RESULTS');

  const hd = state.hostData;
  assert.deepEqual(hd.revealOrder, [lieBy(state, 'p1'), lieBy(state, 'p0'), truthId(state)]);
  assert.deepEqual(hd.revealTimeline, timing.bluffTimeline([1, 2], 1));
  assert.equal(hd.revealTimeline.length, 3 * 2 + 3);
  const ms = hd.timerDuration * 1000;
  assert.ok(ms >= last(hd.revealTimeline) + timing.READ_MS && ms < last(hd.revealTimeline) + timing.READ_MS + 1000);
  const p0Lie = hd.revealed.find((r: any) => r.authorIds.includes('p0'));
  assert.equal(p0Lie.pointsEach, 800);

  // Phones: your own outcome, ready to put first.
  assert.equal(state.playerData.p0.fooledCount, 2);
  assert.equal(state.playerData.p0.fooledPoints, 800);
  assert.equal(state.playerData.p0.truthPoints, 750);
  assert.deepEqual(state.playerData.p1.fellFor.authorIds, ['p0']);
  assert.equal(state.playerData.p1.fooledPoints, 400);
  assert.equal(state.playerData.p2.myLie, 'cane toads');
  assert.equal(state.playerData.p2.fooledCount, 0);
});

test('the TV reveal hides whose lie it was and which one is true until their beats', async () => {
  const state = makeState('bluff-clash', 3);
  state.players.p1.name = 'Barnaby';
  await bluff.bluffClashLogic.onStart(state);
  await bluffAll(state);
  await act(state, 'p0', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p1') });
  await act(state, 'p1', { type: 'SUBMIT_VOTE', choiceId: truthId(state) });
  await act(state, 'p2', { type: 'SUBMIT_VOTE', choiceId: lieBy(state, 'p1') });
  const html = renderToStaticMarkup(createElement(views.BluffClashHost, { state, secondsLeft: 9, pct: 50, seated: Object.values(state.players) }));
  // The round's fact is drawn fresh (it skips facts earlier tests used), so read the truth from the game.
  const truth = state.gameData.choices.find((c: { isTruth: boolean }) => c.isTruth).text as string;
  for (const text of ['wombats', 'rabbits', 'cane toads', truth]) assert.ok(html.includes(text), `${text} is on screen from the start`);
  assert.match(html, /reveal-wait[^>]*>✅ THE TRUTH/);
  assert.match(html, /reveal-wait[^>]*>🤥 Barnaby/);
  assert.ok(!/comedy-bluff-card[^"]*\btruth\b/.test(html), 'no card is marked true before its beat');
});
