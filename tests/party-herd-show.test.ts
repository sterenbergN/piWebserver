// Herd Mentality's Wave 2 showmanship: lone wolves first, groups smallest → biggest with a
// beat each, the herd slamming in last, the split-herd and Pink Cow moments, a results phase
// as long as that reveal, phones that wait for it, and the shared waiting screen.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let herd: typeof import('../lib/party/games/herd-mentality');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/HerdMentalityViews');
let timelines: typeof import('../lib/party/reveal-timelines');

test.before(async () => {
  await useTempDataDir();
  herd = await import('../lib/party/games/herd-mentality');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/HerdMentalityViews');
  timelines = await import('../lib/party/reveal-timelines');
});

const act = (state: GameState, pid: string, action: any) => herd.herdMentalityLogic.processAction(state, pid, action);

async function play(answers: string[]) {
  const state = makeState('herd-mentality', answers.length);
  await herd.herdMentalityLogic.onStart(state);
  for (const [i, a] of answers.entries()) await act(state, state.playerOrder[i], { type: 'SUBMIT_ANSWER', answer: a });
  if (state.phase === 'HERD_CHECK') await act(state, 'host', { type: 'SCORE_HERD' });
  assert.equal(state.phase, 'ROUND_RESULTS');
  return state;
}

const shapeOf = (hd: any) => ({
  lone: hd.loneWolves.length, groups: hd.groups.length, herd: hd.groups.some((g: any) => g.isMajority), splitHerd: hd.splitHerd, newCow: Boolean(hd.newPinkCowId),
});

test('the herd lands last after a longer pause, then its points, then the Pink Cow', () => {
  const { timeline, beats } = timelines.herdReveal({ lone: 2, groups: 3, herd: true, splitHerd: false, newCow: true });
  assert.deepEqual([...timeline].sort((a, b) => a - b), timeline);
  assert.ok(beats.lone !== null && beats.lone < beats.groups[0], 'lone wolves first');
  const gaps = beats.groups.map((b, i) => timeline[b] - timeline[i === 0 ? beats.lone! : beats.groups[i - 1]]);
  assert.ok(gaps[2] > gaps[1], 'a longer pause before the herd');
  assert.ok(beats.points! > beats.groups[2] && beats.cow! > beats.points!, 'points, then the cow');
  const split = timelines.herdReveal({ lone: 0, groups: 2, herd: false, splitHerd: true, newCow: false });
  assert.ok(split.beats.split! > split.beats.groups[1] && split.beats.points === null, 'a split herd gets its moment and no points');
});

test('results last as long as their reveal plus reading time', async (t) => {
  // Every look at the clock is a millisecond later: reading it twice put the timer and the move apart.
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock++);
  for (const answers of [
    ['Ranch', 'Ranch', 'Ranch', 'BBQ', 'BBQ', 'Mayo'],
    ['A', 'A', 'B', 'B'],
    ['Pizza', 'Pizza', 'Pizza', 'Tacos'],
  ]) {
    const state = await play(answers);
    const hd = state.hostData;
    const { timeline } = timelines.herdReveal(shapeOf(hd));
    assert.equal(hd.timerDuration, timelines.revealSeconds(timeline), answers.join());
    assert.equal(hd.autoAdvanceAt, hd.timerStart + hd.timerDuration * 1000);
    assert.equal(hd.revealMs, timeline[timeline.length - 1]);
  }
});

test('the TV builds up: rows wait for their beat, the herd card is last, the Pink Cow banner waits', async () => {
  const state = await play(['Pizza', 'Pizza', 'Pizza', 'Tacos']);
  assert.equal(state.hostData.newPinkCowId, 'p3');
  const html = renderToStaticMarkup(createElement(views.HerdMentalityHost, { state, secondsLeft: 5, pct: 50, seated: [], sendAction: async () => true }));
  assert.match(html, /reveal-wait party-card herd-row herd-lone/);
  assert.match(html, /reveal-wait party-card herd-row herd-group herd"/);
  assert.match(html, /reveal-wait herd-banner duck/);
  assert.doesNotMatch(html, /host-timer-bar"/, 'no countdown until the reveal is done');
});

test('phones wait for the TV, then lead with your own outcome; a locked answer uses the shared waiting screen', async () => {
  const state = await play(['Pizza', 'Pizza', 'Pizza', 'Tacos']);
  const payload = playerStream.buildPlayerPayload(state, 'p3');
  const render = (hd: any) => renderToStaticMarkup(createElement(views.HerdMentalityPhone, { state: payload, pd: payload.data, hd, me: payload.me, sendAction: async () => true }));
  assert.match(render(payload.publicData), /Eyes on the TV/);
  const after = render({ ...payload.publicData, revealMs: 0 });
  assert.ok(after.indexOf('You said') < after.indexOf('player-prompt-box'), 'your answer and outcome first');
  assert.match(after, /Odd Duck/);

  const s2 = makeState('herd-mentality', 3);
  await herd.herdMentalityLogic.onStart(s2);
  await act(s2, 'p0', { type: 'SUBMIT_ANSWER', answer: 'Ketchup' });
  const p0 = playerStream.buildPlayerPayload(s2, 'p0');
  const html = renderToStaticMarkup(createElement(views.HerdMentalityPhone, { state: p0, pd: p0.data, hd: p0.publicData, me: p0.me, sendAction: async () => true }));
  assert.match(html, /class="phone-wait"/);
  assert.match(html, /Ketchup/);
  assert.match(html, /Waiting on Player 1, Player 2/);
});
