import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, useTempDataDir } from './party-helpers';

let engine: typeof import('../lib/party/engine');
let spyfallLogic: typeof import('../lib/party/games/spyfall').spyfallLogic;
let playerStream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  engine = await import('../lib/party/engine');
  ({ spyfallLogic } = await import('../lib/party/games/spyfall'));
  playerStream = await import('../lib/party/player-stream');
});

test('the TV view carries no game secrets, only a done tick per player', async () => {
  const state = makeState('spyfall', 4);
  await spyfallLogic.onStart(state);
  const { spyId, location } = state.gameData;
  assert.ok(spyId && location);

  const view = engine.hostView(state) as Record<string, any>;
  const json = JSON.stringify(view);
  assert.equal(view.playerData, undefined, 'players\' own data (roles) never reaches the TV');
  assert.ok(!('spyId' in view.gameData) && !('location' in view.gameData));
  assert.ok(!json.includes(`"${location}"`) || state.hostData && JSON.stringify(state.hostData).includes(`"${location}"`),
    'the secret place only appears if the game itself put it on the TV');
  assert.deepEqual(Object.keys(view.done).sort(), state.playerOrder.slice().sort());
});

test('the TV view keeps the lobby settings it shows', () => {
  const state = makeState('kart-clash', 2);
  state.gameData = { laps: 5, botLevel: 'chill', baseScores: { p0: 10 }, secretThing: 'x' };
  const view = engine.hostView(state) as Record<string, any>;
  assert.deepEqual(view.gameData, { laps: 5, botLevel: 'chill', baseScores: { p0: 10 } });
});

test('Debate Duel phones get who is debating and where the crowd stands', () => {
  const state = makeState('debate-duel', 4);
  state.phase = 'VERDICT_RESULTS';
  state.hostData = { debaters: ['p0', 'p1'], crowd: { p2: 0, p3: 1 }, voters: ['p2', 'p3'], words: ['Cats', 'rule'] };
  state.playerData = { p2: { phase: 'VERDICT_RESULTS' } };
  const pub = playerStream.buildPlayerPayload(state, 'p2').publicData;
  assert.deepEqual(pub.debaters, ['p0', 'p1']);
  assert.deepEqual(pub.crowd, { p2: 0, p3: 1 });
  assert.deepEqual(pub.voters, ['p2', 'p3']);
});
