// The Faker's Wave 2 showmanship: the results reveal (votes land one by one, then the Faker),
// a results phase exactly as long as that reveal plus reading time, phones that wait for the
// TV, the shared waiting screen, and avatar status dots.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let faker: typeof import('../lib/party/games/the-faker');
let prompts: typeof import('../lib/party/prompts');
let playerStream: typeof import('../lib/party/player-stream');
let progress: typeof import('../lib/party/progress');
let views: typeof import('../components/party/games/FakerViews');
let timelines: typeof import('../lib/party/reveal-timelines');

test.before(async () => {
  await useTempDataDir();
  faker = await import('../lib/party/games/the-faker');
  prompts = await import('../lib/party/prompts');
  playerStream = await import('../lib/party/player-stream');
  progress = await import('../lib/party/progress');
  views = await import('../components/party/games/FakerViews');
  timelines = await import('../lib/party/reveal-timelines');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], bracketBattles: ['b'],
    theFaker: ['[Hands up] Raise your hand if you can swim.', 'Point to the tallest person.', 'Hold up how many pets you have.'],
  }));
});

const act = (state: GameState, pid: string, action: any) => faker.fakerLogic.processAction(state, pid, action);
const AVATARS = ['🦊', '🐼', '🐸', '🦉', '🐙', '🦄'];

async function toVoting(n: number) {
  const state = makeState('the-faker', n);
  state.playerOrder.forEach((pid, i) => { state.players[pid].avatar = AVATARS[i]; });
  await faker.fakerLogic.onStart(state);
  for (let guard = 0; state.phase !== 'VOTING' && guard < 20; guard++) {
    const next = state.phase === 'TASK_DELIVERY' ? 'PROCEED_TO_ACTION' : state.phase === 'ACTION' ? 'PROCEED_TO_DISCUSSION' : 'PROCEED_TO_VOTING';
    await act(state, 'host', { type: next });
  }
  assert.equal(state.phase, 'VOTING');
  return state;
}

/** Everyone votes for the Faker (the Faker for someone else). */
async function catchTheFaker(state: GameState) {
  const fakerId = state.gameData.fakerId;
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_VOTE', votedFor: pid === fakerId ? state.playerOrder.find((p) => p !== fakerId) : fakerId });
  assert.equal(state.phase, 'RESULTS');
}

test('the reveal goes: cards, each vote, a beat, "The Faker was…", the name, caught/escaped, points', () => {
  const { timeline, beats } = timelines.fakerReveal(4);
  assert.equal(beats.faces.length, 4, 'one beat per vote');
  assert.deepEqual([...timeline].sort((a, b) => a - b), timeline, 'beats in order');
  assert.ok(timeline[beats.fakerWas] - timeline[beats.faces[3]] >= 1000, 'a beat of silence before the answer');
  assert.ok(beats.cards < beats.faces[0] && beats.faces[3] < beats.fakerWas && beats.fakerWas < beats.name && beats.name < beats.verdict && beats.verdict < beats.points);
});

test('the results last as long as the reveal plus the shared reading time, and no longer', async () => {
  for (const n of [3, 6]) {
    const state = await toVoting(n);
    await catchTheFaker(state);
    const { timeline, beats } = timelines.fakerReveal(n);
    const end = timeline[timeline.length - 1];
    const hd = state.hostData;
    assert.equal(hd.timerDuration, Math.ceil((end + timelines.REVEAL_READ_MS) / 1000), `${n} players`);
    assert.ok(hd.timerDuration * 1000 >= end + 4000 && hd.timerDuration * 1000 <= end + 5500, 'the ending stays up 4-5.5 s: at 2.5 s it left before the room had read it');
    // Two clock reads, so a busy PC can put a few milliseconds between them.
    assert.ok(Math.abs(hd.autoAdvanceAt - (hd.timerStart + hd.timerDuration * 1000)) < 250);
    assert.equal(hd.revealMs, timeline[beats.verdict], 'phones wait for caught/escaped');
    assert.equal(playerStream.buildPlayerPayload(state, 'p0').publicData.revealMs, hd.revealMs);
  }
});

test('the TV doesn\'t give the Faker away before the beat, and the score strip is held', async () => {
  const state = await toVoting(4);
  await catchTheFaker(state);
  const fakerName = state.players[state.gameData.fakerId].name;
  const html = renderToStaticMarkup(createElement(views.FakerHost, { state: { ...state, done: {} }, pct: 100 }));
  assert.match(html, /The votes are in/);
  assert.doesNotMatch(html, /is-faker/, 'no card is marked yet');
  // Before the first beat every reveal waits (hidden but holding its space).
  const name = html.match(/<div class="reveal-wait faker-reveal-name"[^>]*>([^<]*)/);
  assert.ok(name && name[1].includes(fakerName), 'the name is there, waiting for its beat');
  assert.match(html, /reveal-wait faker-reveal-verdict caught/);
});

test('phones hold the result until the TV has landed it, then show your own outcome first', async () => {
  const state = await toVoting(4);
  await catchTheFaker(state);
  const detective = state.playerOrder.find((p) => p !== state.gameData.fakerId)!;
  const payload = playerStream.buildPlayerPayload(state, detective);
  const render = (hd: any) => renderToStaticMarkup(createElement(views.FakerPhone, { state: payload, pd: payload.data, hd, me: payload.me, sendAction: async () => true }));
  const waiting = render(payload.publicData);
  assert.match(waiting, /Eyes on the TV/);
  assert.doesNotMatch(waiting, /You caught the Faker/, 'no spoiler on the phone');
  const after = render({ ...payload.publicData, revealMs: 0 });
  assert.ok(after.indexOf('You caught the Faker') < after.indexOf('The Faker Was'), 'your own outcome comes first');
});

test('a locked-in vote uses the shared waiting screen: who you accused and who we wait on', async () => {
  const state = await toVoting(4);
  await act(state, 'p0', { type: 'SUBMIT_VOTE', votedFor: 'p1' });
  const payload = playerStream.buildPlayerPayload(state, 'p0');
  assert.deepEqual(payload.waitingOn, progress.computeWaitingOnNames(state));
  const html = renderToStaticMarkup(createElement(views.FakerPhone, { state: payload, pd: payload.data, hd: payload.publicData, me: payload.me, sendAction: async () => true }));
  assert.match(html, /class="phone-wait"/);
  assert.match(html, /You accused 🐼 Player 1/);
  assert.match(html, /Waiting on Player 1, Player 2, Player 3/);
});

test('the TV\'s vote dots show avatars, ticked when done, not first letters', async () => {
  const state = await toVoting(3);
  await act(state, 'p0', { type: 'SUBMIT_VOTE', votedFor: 'p1' });
  const html = renderToStaticMarkup(createElement(views.FakerHost, { state: { ...state, done: progress.doneMap(state) }, pct: 50 }));
  for (const a of AVATARS.slice(0, 3)) assert.ok(html.includes(a), a);
  assert.equal((html.match(/status-avatar-tick/g) || []).length, 1, 'one tick: p0 voted');
  assert.doesNotMatch(html, /status-dot[^>]*>P</, 'no initials');
});
