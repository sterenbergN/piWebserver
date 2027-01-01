import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';
import { DEFAULT_FAKER_TASKS } from '../lib/party/default-game-content';
import * as categories from '../lib/party/faker-categories';
import * as importer from '../lib/party/import-prompt';

let faker: typeof import('../lib/party/games/the-faker');
let prompts: typeof import('../lib/party/prompts');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/FakerViews');

test.before(async () => {
  await useTempDataDir();
  faker = await import('../lib/party/games/the-faker');
  prompts = await import('../lib/party/prompts');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/FakerViews');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], bracketBattles: ['b'],
    theFaker: ['[Hands up] Raise your hand if you can swim.', 'Point to the tallest person.', 'Hold up how many pets you have.', 'Pretend to brush your teeth'],
  }));
});

const act = (state: GameState, pid: string, action: any) => faker.fakerLogic.processAction(state, pid, action);

/** Play the current round's tasks through to the vote. */
async function toVoting(state: GameState) {
  for (let guard = 0; state.phase !== 'VOTING' && guard < 20; guard++) {
    const next = state.phase === 'TASK_DELIVERY' ? 'PROCEED_TO_ACTION' : state.phase === 'ACTION' ? 'PROCEED_TO_DISCUSSION' : 'PROCEED_TO_VOTING';
    await act(state, 'host', { type: next });
  }
  assert.equal(state.phase, 'VOTING');
}

test('one vote out of eight is not a majority: the Faker escapes', async () => {
  const state = makeState('the-faker', 8);
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  const fakerId = state.gameData.fakerId;
  const detective = state.playerOrder.find((p) => p !== fakerId)!;
  await act(state, detective, { type: 'SUBMIT_VOTE', votedFor: fakerId });
  await act(state, 'host', { type: 'FORCE_FAKER_RESULTS' });
  assert.equal(state.hostData.fakerCaught, false, '1 of 7 detectives is not more than half');
  assert.equal(state.hostData.votesOnFaker, 1);
  assert.equal(state.hostData.eligibleCount, 7);
  assert.equal(state.players[detective].score, faker.DETECTIVE_POINTS, 'the lone detective still scores');
  assert.equal(state.players[fakerId].score, 6 * faker.FAKER_POINTS_PER_MISS + faker.FAKER_ESCAPE_BONUS);
});

test('a majority of the detectives catches the Faker', async () => {
  const state = makeState('the-faker', 5);
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  const fakerId = state.gameData.fakerId;
  const detectives = state.playerOrder.filter((p) => p !== fakerId);
  for (const d of detectives.slice(0, 3)) await act(state, d, { type: 'SUBMIT_VOTE', votedFor: fakerId });
  await act(state, 'host', { type: 'FORCE_FAKER_RESULTS' });
  assert.equal(state.hostData.fakerCaught, true, '3 of 4');
  assert.equal(state.players[fakerId].score, 1 * faker.FAKER_POINTS_PER_MISS, 'one detective missed them');
});

test('nobody is knocked out: a 3-player game plays every configured round with everyone in it', async () => {
  for (const rounds of [undefined, 4]) {
    const state = makeState('the-faker', 3);
    if (rounds) state.settings = { rounds };
    await faker.fakerLogic.onStart(state);
    let played = 0;
    while (state.phase !== 'FINAL_RESULTS' && played < 10) {
      await toVoting(state);
      assert.deepEqual(state.playerData[state.playerOrder[0]].activePlayers, state.playerOrder, 'everyone votes every round');
      const fakerId = state.gameData.fakerId;
      // Everyone gangs up on one innocent, which used to knock them out.
      const innocent = state.playerOrder.find((p) => p !== fakerId)!;
      for (const pid of state.playerOrder) {
        await act(state, pid, { type: 'SUBMIT_VOTE', votedFor: pid === innocent ? fakerId : innocent });
      }
      assert.equal(state.phase, 'RESULTS');
      played++;
      await act(state, 'host', { type: state.hostData.autoAdvanceAction });
    }
    assert.equal(played, rounds ?? faker.DEFAULT_ROUNDS);
  }
});

test('every task gets its own vote, and the next round a new Faker; the TV shows the task only after the freeze', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  const seen: string[] = [];
  const fakers: string[] = [];
  for (let round = 1; round <= 4; round++) {
    assert.equal(state.phase, 'TASK_DELIVERY');
    assert.equal(state.hostData.round, round);
    const fakerId = state.gameData.fakerId;
    const innocent = state.playerOrder.find((p) => p !== fakerId)!;
    const task = state.playerData[innocent].prompt as string;
    assert.ok(task);
    assert.ok(state.hostData.category, 'the category is on the TV');
    assert.equal(state.playerData[fakerId].category, state.hostData.category, 'the Faker sees the category');
    assert.ok(!JSON.stringify(state.hostData).includes(task), 'the task is not on the TV before the freeze');
    await act(state, 'host', { type: 'PROCEED_TO_ACTION' });
    assert.ok(!JSON.stringify(state.hostData).includes(task));
    await act(state, 'host', { type: 'PROCEED_TO_DISCUSSION' });
    assert.equal(state.hostData.task, task, 'after the freeze the TV shows the task');
    await act(state, 'host', { type: state.hostData.autoAdvanceAction });
    assert.equal(state.phase, 'VOTING', 'one task, then the vote');
    await act(state, 'host', { type: 'FORCE_FAKER_RESULTS' });
    seen.push(task);
    fakers.push(fakerId);
    await act(state, 'host', { type: state.hostData.autoAdvanceAction });
  }
  assert.equal(new Set(seen).size, 4, 'a new task each round');
  assert.equal(new Set(fakers).size, 4, 'and a new Faker');
});

test('no expressions: saved and pasted ones are skipped, pointing at a poker face is not', async () => {
  const faces = ['[Make a face] Make a face that shows how you feel about Mondays.', 'Make a face like you smelled something bad.', '[Act it out] Show your surprised expression.', '[Facial expression] Look bored.'];
  const fine = ['[Point at someone] Point to the person with the best poker face.', 'Point to whoever would make the best face on a stamp.', '[Act it out] Pretend to wash your face.', '[Hands up] Raise your hand if you can whistle.'];
  for (const t of DEFAULT_FAKER_TASKS) assert.equal(categories.isFaceTask(t), false, t);
  // As the site has them saved from before.
  const before = await prompts.getPrompts();
  await prompts.savePrompts({ ...before, theFaker: [...faces, ...fine], packs: [{ ...before, id: 'p', name: 'P', emoji: '🎲', theFaker: [...faces, fine[3]] }] });
  const drawn = await prompts.getRandomPrompts('the-faker', 8, ['classic', 'p'], {});
  assert.deepEqual([...new Set(drawn)].sort(), [...fine].sort());
  assert.deepEqual(importer.parseImport('theFaker', [...faces, ...fine].join('\n')), fine);
  assert.doesNotMatch(importer.IMPORT_SPECS.theFaker.entry, /face/i);
  await prompts.savePrompts(before);
});

test('the lobby offers up to eight rounds, and the game plays what was picked', async () => {
  const engine = await import('../lib/party/engine');
  const { ROUND_PICKER } = await import('../lib/party/catalog');
  const { roomCode, hostId } = await engine.createRoom('the-faker');
  for (const rounds of ROUND_PICKER['the-faker']!.options) {
    assert.equal((await engine.processAction(roomCode, hostId, { type: 'SET_QUIP_ROUNDS', rounds })).success, true, `${rounds} rounds`);
    const state = makeState('the-faker', 4);
    state.settings = { rounds: (await engine.getGameState(roomCode))!.settings!.rounds };
    await faker.fakerLogic.onStart(state);
    assert.equal(state.gameData.totalRounds, rounds);
  }
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'SET_QUIP_ROUNDS', rounds: 9 })).success, false);
});

test('task categories come from a tag or, for older untagged tasks, from the wording', () => {
  assert.deepEqual(faker.parseFakerTask('[Hands up] Raise your hand if you can swim.'), { category: 'Hands up', emoji: '✋', text: 'Raise your hand if you can swim.' });
  assert.equal(faker.parseFakerTask('[point at SOMEONE] Point to the tallest').category, 'Point at someone');
  assert.equal(faker.parseFakerTask('Raise your hand if you have a tattoo.').category, 'Hands up');
  assert.equal(faker.parseFakerTask('Point to the person who is the worst driver.').category, 'Point at someone');
  assert.equal(faker.parseFakerTask('Show on your fingers how many siblings you have.').category, 'Hold up fingers');
  assert.equal(faker.parseFakerTask('Give a thumbs up like you agree in a meeting').category, 'Thumbs up or down');
  assert.equal(faker.parseFakerTask('Pretend to brush your teeth').category, 'Act it out');
  for (const t of DEFAULT_FAKER_TASKS) assert.ok(faker.FAKER_CATEGORIES[faker.parseFakerTask(t).category], t);
});

test('every phone card looks the same at rest, the Faker\'s included', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  const fakerId = state.gameData.fakerId;
  const innocent = state.playerOrder.find((p) => p !== fakerId)!;
  assert.deepEqual(Object.keys(state.playerData[fakerId]).sort(), Object.keys(state.playerData[innocent]).sort(), 'same data shape');
  const render = (pid: string) => {
    const payload = playerStream.buildPlayerPayload(state, pid);
    return renderToStaticMarkup(createElement(views.FakerPhone, { state: payload, pd: payload.data, hd: payload.publicData, me: payload.me, sendAction: async () => true }));
  };
  const fakerCard = render(fakerId);
  assert.equal(fakerCard, render(innocent), 'identical markup until pressed');
  assert.ok(!fakerCard.includes('Faker'), 'nothing says Faker at rest');
  assert.ok(fakerCard.includes('Press and hold'));
});

test('phones count down to the same GO as the TV instead of saying NOW at once', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  const before = Date.now();
  await act(state, 'host', { type: 'PROCEED_TO_ACTION' });
  const goAt = state.hostData.goAt;
  assert.ok(goAt - before >= faker.COUNTDOWN_MS - 50, 'GO is a 3-2-1 away');
  assert.equal(state.hostData.autoAdvanceAt, goAt + faker.FREEZE_MS, 'the freeze lasts from GO');
  const pub = playerStream.sanitizePublicData(state, 'p1');
  assert.equal(pub.goAt, goAt, 'phones get the same GO time');
  assert.ok(!state.playerData.p1.showAction && !/now/i.test(JSON.stringify(state.playerData.p1)), 'no early NOW on the phone');
});

test('the phone results show your own result', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  const fakerId = state.gameData.fakerId;
  for (const pid of state.playerOrder) {
    await act(state, pid, { type: 'SUBMIT_VOTE', votedFor: pid === fakerId ? state.playerOrder.find((p) => p !== fakerId) : fakerId });
  }
  assert.equal(state.phase, 'RESULTS');
  const detective = state.playerOrder.find((p) => p !== fakerId)!;
  const payload = playerStream.buildPlayerPayload(state, detective);
  // Once the TV's reveal has landed (revealMs: 0). The hold before it: tests/party-faker-show.test.ts.
  const html = renderToStaticMarkup(createElement(views.FakerPhone, { state: payload, pd: payload.data, hd: { ...payload.publicData, revealMs: 0 }, me: payload.me, sendAction: async () => true }));
  assert.ok(payload.data.message.includes('You caught the Faker'));
  assert.ok(html.includes('You caught the Faker'), 'your own result is on your phone');
  assert.ok(payload.publicData.task && html.includes(payload.publicData.task), 'and the task');
});

test('a refreshed phone keeps its vote locked in', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  await act(state, 'p0', { type: 'SUBMIT_VOTE', votedFor: 'p1' });
  const payload = playerStream.buildPlayerPayload(state, 'p0');
  const html = renderToStaticMarkup(createElement(views.FakerPhone, { state: payload, pd: payload.data, hd: payload.publicData, me: payload.me, sendAction: async () => true }));
  assert.ok(html.includes('Vote locked in'));
  assert.ok(!html.includes('player-faker-vote-btn'));
});

test('the Faker leaving voids the round and the game goes on', async () => {
  const state = makeState('the-faker', 4);
  await faker.fakerLogic.onStart(state);
  await act(state, 'host', { type: 'PROCEED_TO_ACTION' });
  const fakerId = state.gameData.fakerId;
  markLeft(state, fakerId);
  await faker.fakerLogic.onPlayerLeft(state, fakerId);
  assert.equal(state.phase, 'RESULTS');
  assert.equal(state.hostData.voided, true);
  assert.ok(Object.values(state.players).every((p) => p.score === 0), 'nobody scores');
  await act(state, 'host', { type: state.hostData.autoAdvanceAction });
  assert.equal(state.phase, 'TASK_DELIVERY', 'next round');
  assert.notEqual(state.gameData.fakerId, fakerId);
  assert.ok(!state.gameData.activePlayers.includes(fakerId));
});

test('someone leaving mid-vote ends the vote if everyone left has voted', async () => {
  const state = makeState('the-faker', 5);
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  const fakerId = state.gameData.fakerId;
  const [late, ...rest] = state.playerOrder.filter((p) => p !== fakerId);
  for (const pid of [fakerId, ...rest]) await act(state, pid, { type: 'SUBMIT_VOTE', votedFor: pid === fakerId ? late : fakerId });
  assert.equal(state.phase, 'VOTING', 'still waiting on one');
  markLeft(state, late);
  await faker.fakerLogic.onPlayerLeft(state, late);
  assert.equal(state.phase, 'RESULTS');
  assert.equal(state.hostData.eligibleCount, 3, 'the leaver is not counted');
  assert.equal(state.hostData.fakerCaught, true);
});

test('the final screen gets the round recap', async () => {
  const state = makeState('the-faker', 3);
  state.settings = { rounds: 1 };
  await faker.fakerLogic.onStart(state);
  await toVoting(state);
  await act(state, 'host', { type: 'FORCE_FAKER_RESULTS' });
  await act(state, 'host', { type: state.hostData.autoAdvanceAction });
  assert.equal(state.phase, 'FINAL_RESULTS');
  assert.equal(state.hostData.roundHistory.length, 1);
  const html = renderToStaticMarkup(createElement(views.FakerHost, { state: { ...state, done: {} }, pct: 100 }));
  assert.ok(html.includes(state.hostData.roundHistory[0].task.text), 'with its task');
  assert.ok(html.includes('The rounds') && html.includes(state.players[state.gameData.fakerId].name));
});
