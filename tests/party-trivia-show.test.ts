// Trivia Death's Wave 2 showmanship: questions worth more each round (the TV shows the stake),
// the answer reveal (who picked what, then the answer, then the money), the Crypt's
// deaths one at a time, results phases as long as their reveals, and waiting phones.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

type Trivia = typeof import('../lib/party/games/trivia-death');
let T: Trivia;
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/TriviaDeathViews');
let timelines: typeof import('../lib/party/reveal-timelines');
let guides: typeof import('../lib/party/guides');

test.before(async () => {
  await useTempDataDir();
  T = await import('../lib/party/games/trivia-death');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/TriviaDeathViews');
  timelines = await import('../lib/party/reveal-timelines');
  guides = await import('../lib/party/guides');
});

const act = (s: GameState, pid: string, action: any) => T.triviaDeathLogic.processAction(s, pid, action);

async function started(n = 3) {
  const s = makeState('trivia-death', n);
  await T.triviaDeathLogic.onStart(s);
  assert.equal(s.phase, 'QUESTION');
  return s;
}

/** Everyone answers: p0 right, the rest wrong. */
async function answer(s: GameState) {
  const q = s.gameData.questions[s.gameData.round - 1];
  for (const pid of s.playerOrder) await act(s, pid, { type: 'SUBMIT_TRIVIA_ANSWER', answer: pid === 'p0' ? q.answer : (q.answer + 1) % 4 });
  assert.equal(s.phase, 'QUESTION_RESULTS');
  return q;
}

/**
 * Skip the Crypt to its results. The mini-game is random, and skipping the Séance's memorize
 * step goes to its question first, so one skip left this test in KILLING_FLOOR whenever it drew the Séance.
 */
async function skipKillingFloor(s: GameState) {
  for (let i = 0; i < 3 && s.phase === 'KILLING_FLOOR'; i++) await act(s, 'host', { type: 'FORCE_KILLING_FLOOR_RESOLVE' });
}

/** Skulls that add up to the lock's number. */
function solveLock({ numbers, target }: { numbers: number[]; target: number }) {
  for (let mask = 1; mask < 64; mask++) {
    const picked = numbers.map((_, k) => k).filter((k) => mask & (1 << k));
    if (picked.reduce((n, k) => n + numbers[k], 0) === target) return picked;
  }
  return [];
}

test('a skipped Séance still reaches the Crypt\'s results', async () => {
  const s = await started(4);
  s.gameData.killingFloorPlayers = ['p1', 'p2'];
  T.startKillingFloor(s, 'memory');
  await skipKillingFloor(s);
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
});

test('each question is worth more than the last, and the TV and phones say how much', async () => {
  assert.deepEqual([1, 2, 7].map(T.questionStake), [500, 600, 1100]);
  const s = await started();
  assert.equal(s.hostData.stake, 500);
  let before = s.gameData.money.p0;
  await answer(s);
  assert.equal(s.gameData.money.p0 - before, 500, 'question 1 pays $500');
  await act(s, 'host', { type: 'PROCEED_TO_KILLING_FLOOR' });
  await skipKillingFloor(s);
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  await act(s, 'host', { type: 'NEXT_TRIVIA_ROUND' });
  assert.equal(s.phase, 'QUESTION');
  assert.equal(s.hostData.stake, 600);
  assert.equal(s.playerData.p0.stake, 600);
  const html = renderToStaticMarkup(createElement(views.TriviaDeathHost, { state: { ...s, done: {} }, secondsLeft: 10, pct: 70 }));
  assert.match(html, /\$600 question/);
  before = s.gameData.money.p0;
  await answer(s);
  assert.equal(s.gameData.money.p0 - before, 600, 'question 2 pays $600');
  assert.match(s.playerData.p0.message, /\+\$600/);
  assert.ok(guides.GAME_GUIDES['trivia-death'].scoring.some((l) => /\$100 more each question/.test(l)));
});

test('the answer reveal: who picked what, then the right answer, then the money; the phase lasts that long', async () => {
  const s = await started();
  const q = await answer(s);
  const { timeline, beats } = timelines.triviaReveal(q.choices.length);
  assert.ok(beats.picks[beats.picks.length - 1] < beats.correct && beats.correct < beats.money && beats.money < beats.floor);
  assert.equal(s.hostData.timerDuration, timelines.revealSeconds(timeline, q.explanation ? 15 : 0));
  assert.equal(s.hostData.revealMs, timeline[beats.correct]);
  assert.equal(s.hostData.autoAdvanceAt, s.hostData.timerStart + s.hostData.timerDuration * 1000);
  const html = renderToStaticMarkup(createElement(views.TriviaDeathHost, { state: { ...s, done: {} }, secondsLeft: 6, pct: 90 }));
  assert.doesNotMatch(html, /host-trivia-choice trivia-choice-reveal correct/, 'the answer isn\'t lit before its beat');
  assert.match(html, /reveal-wait trivia-choice-faces/);
  assert.match(html, /reveal-wait trivia-floor-row/);
  // Phones wait for the TV.
  const payload = playerStream.buildPlayerPayload(s, 'p1');
  const phone = renderToStaticMarkup(createElement(views.TriviaDeathPhone, { state: payload, pd: payload.data, hd: payload.publicData, paused: false, sendAction: async () => true }));
  assert.match(phone, /Eyes on the TV/);
});

test('an explained question keeps its 15 s to read', () => {
  assert.equal(timelines.triviaResultsSeconds(4, true), 15);
  assert.ok(timelines.triviaResultsSeconds(4, false) < 15);
});

test('the Crypt\'s results land survivors, then each death on its own beat', async () => {
  const s = await started(4);
  s.gameData.killingFloorPlayers = ['p0', 'p1', 'p2'];
  T.startKillingFloor(s, 'math');
  await act(s, 'p0', { type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: solveLock(s.gameData.killingFloorData) });
  await act(s, 'host', { type: 'FORCE_KILLING_FLOOR_RESOLVE' });
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  assert.deepEqual(s.hostData.dead, ['p1', 'p2']);
  const { timeline, beats } = timelines.killingFloorReveal(1, 2, s.hostData.revealExtras);
  assert.ok(timeline[beats.dead[1]] - timeline[beats.dead[0]] >= 1000, 'a beat between deaths');
  assert.equal(s.hostData.timerDuration, timelines.revealSeconds(timeline));
  const html = renderToStaticMarkup(createElement(views.TriviaDeathHost, { state: { ...s, done: {} }, secondsLeft: 6, pct: 90 }));
  assert.doesNotMatch(html, /SLAIN/, 'no deaths before their beats');
  assert.match(html, /who lives\?/);
  assert.doesNotMatch(html, /kf-dies/, 'nobody turns into a ghost before their beat');
});

test('the coffin keeps its victim back until the death lands', async () => {
  const s = await started(4);
  s.gameData.killingFloorPlayers = ['p1', 'p2', 'p3'];
  T.startKillingFloor(s, 'hotpotato');
  await skipKillingFloor(s);
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  assert.equal(s.hostData.dead.length, 1);
  const html = renderToStaticMarkup(createElement(views.TriviaDeathHost, { state: { ...s, phaseStartedAt: Date.now() }, secondsLeft: null, pct: 0 } as any));
  assert.match(html, /who lives\?/, 'the reveal has just begun');
  assert.doesNotMatch(html, /opened on/, 'it named the dead before the first survivor was called');
});

test('a locked answer uses the shared waiting screen', async () => {
  const s = await started();
  await act(s, 'p0', { type: 'SUBMIT_TRIVIA_ANSWER', answer: 2 });
  const payload = playerStream.buildPlayerPayload(s, 'p0');
  const html = renderToStaticMarkup(createElement(views.TriviaDeathPhone, { state: payload, pd: payload.data, hd: payload.publicData, paused: false, sendAction: async () => true }));
  assert.match(html, /class="phone-wait"/);
  assert.match(html, /Answer locked/);
  assert.ok(html.includes('C. '), 'and says which answer, also after a reload');
});

test('a paragraph of a study question gets smaller type on phones, so its answers stay on the screen', async () => {
  // At full size a 370-letter question pushed answers C and D below the screen, with the clock running.
  const s = await started(3);
  const phone = () => {
    const payload = playerStream.buildPlayerPayload(s, 'p1');
    return renderToStaticMarkup(createElement(views.TriviaDeathPhone, { state: payload, pd: payload.data, hd: payload.publicData, paused: false, sendAction: async () => true }));
  };
  s.playerData.p1.question = 'What is the capital of Peru?';
  assert.doesNotMatch(phone(), /wordy/);
  s.playerData.p1.question = 'A 67-year-old man comes to the emergency department. '.repeat(7);
  assert.match(phone(), /trp-question wordy/);
  assert.match(phone(), /trp-choices wordy/);
});
