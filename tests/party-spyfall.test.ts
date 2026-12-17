import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let spy: typeof import('../lib/party/games/spyfall');
let playerStream: typeof import('../lib/party/player-stream');
let progress: typeof import('../lib/party/progress');
let views: typeof import('../components/party/games/SpyfallViews');

test.before(async () => {
  await useTempDataDir();
  spy = await import('../lib/party/games/spyfall');
  playerStream = await import('../lib/party/player-stream');
  progress = await import('../lib/party/progress');
  views = await import('../components/party/games/SpyfallViews');
});

const act = (state: GameState, pid: string, action: any) => spy.spyfallLogic.processAction(state, pid, action);

async function start(n: number) {
  const state = makeState('spyfall', n);
  await spy.spyfallLogic.onStart(state);
  const spyId: string = state.gameData.spyId;
  const detectives = state.playerOrder.filter((p) => p !== spyId);
  return { state, spyId, detectives };
}

/** Skip the first minute's lock on accusations. */
const openAccusations = (state: GameState) => { state.gameData.accuseOpensAt = Date.now() - 1; };

function phone(state: GameState, pid: string, which: 'Phone' = 'Phone') {
  const payload = playerStream.buildPlayerPayload(state, pid);
  return renderToStaticMarkup(createElement(views[`Spyfall${which}`], { state: payload, pd: payload.data, hd: payload.publicData, me: payload.me, sendAction: async () => true }));
}

test('nobody can stop the game with an instant vote, and accusations wait for the first minute', async () => {
  const { state, spyId, detectives } = await start(5);
  await act(state, detectives[0], { type: 'CALL_VOTE' });
  assert.equal(state.phase, 'DISCUSSION', 'a player\'s CALL_VOTE no longer starts a vote');
  await act(state, detectives[0], { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  assert.equal(state.phase, 'DISCUSSION', 'too early');
  openAccusations(state);
  await act(state, detectives[0], { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  assert.equal(state.phase, 'ACCUSATION');
});

test('an accusation needs everyone else to agree; a failed one goes back to the clock and uses up the accuser\'s turn', async () => {
  const { state, spyId, detectives } = await start(5);
  openAccusations(state);
  const endsAt = state.gameData.discussionEndsAt;
  const [a, b, c, d] = detectives;
  await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  assert.equal(state.hostData.required, 4, 'all four other players');
  await act(state, spyId, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.gameData.accusation.votes[spyId], undefined, 'the accused can\'t vote');
  await act(state, b, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  await act(state, c, { type: 'SUBMIT_ACCUSATION_VOTE', agree: false });
  assert.equal(state.phase, 'DISCUSSION', 'one no sinks it');
  assert.equal(state.hostData.lastAccusation.passed, false);
  assert.ok(state.gameData.discussionEndsAt >= endsAt - 50, 'the clock carries on from where it stopped');
  await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  assert.equal(state.phase, 'DISCUSSION', 'one accusation per player per round');
  await act(state, d, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  for (const pid of [a, b, c]) await act(state, pid, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.phase, 'SPY_LAST_CHANCE');
});

test('with 7+ players an accusation passes with one dissenter', async () => {
  const { state, spyId, detectives } = await start(7);
  openAccusations(state);
  const [a, ...rest] = detectives;
  await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  assert.equal(state.hostData.required, 5, '6 voters, all but one');
  await act(state, rest[0], { type: 'SUBMIT_ACCUSATION_VOTE', agree: false });
  for (const pid of rest.slice(1)) await act(state, pid, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.phase, 'SPY_LAST_CHANCE');
});

test('convicting an innocent player hands the Spy the win', async () => {
  const { state, spyId, detectives } = await start(4);
  openAccusations(state);
  await act(state, spyId, { type: 'SUBMIT_ACCUSATION', accusedId: detectives[0] });
  for (const pid of detectives.slice(1)) await act(state, pid, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.phase, 'RESULTS');
  assert.equal(state.hostData.outcome, 'WRONG_ACCUSED');
  assert.equal(state.players[spyId].score, spy.POINTS.spyWin);
});

test('the Spy can\'t guess during a vote, but a caught Spy gets a last chance for partial points', async () => {
  const { state, spyId, detectives } = await start(4);
  openAccusations(state);
  const [a, b, c] = detectives;
  await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  await act(state, spyId, { type: 'SPY_GUESS_LOCATION', location: state.gameData.location });
  assert.equal(state.phase, 'ACCUSATION', 'guess locked during the vote');
  await act(state, b, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  await act(state, c, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.phase, 'SPY_LAST_CHANCE');
  assert.ok(!JSON.stringify(state.hostData).includes('"location"'), 'the place is still secret');
  await act(state, a, { type: 'SPY_GUESS_LOCATION', location: state.gameData.location });
  assert.equal(state.phase, 'SPY_LAST_CHANCE', 'only the Spy guesses');
  await act(state, spyId, { type: 'SPY_GUESS_LOCATION', location: state.gameData.location });
  assert.equal(state.hostData.outcome, 'CAUGHT_BUT_GUESSED');
  assert.equal(state.players[spyId].score, spy.POINTS.spyLastChance);
  assert.equal(state.players[b].score, spy.POINTS.detectiveWin / 2, 'detectives halved');
  assert.equal(state.players[a].score, (spy.POINTS.detectiveWin + spy.POINTS.accuserBonus) / 2);
});

test('a caught Spy who misses (or runs out of time) gives the Detectives the full win', async () => {
  const { state, spyId, detectives } = await start(4);
  openAccusations(state);
  const [a, b, c] = detectives;
  await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  await act(state, b, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  await act(state, c, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  await act(state, 'host', { type: 'FORCE_LAST_CHANCE' });
  assert.equal(state.hostData.outcome, 'SPY_CAUGHT');
  assert.equal(state.players[b].score, spy.POINTS.detectiveWin);
  assert.equal(state.players[a].score, spy.POINTS.detectiveWin + spy.POINTS.accuserBonus);
  assert.equal(state.players[spyId].score, 0);
});

test('when time runs out everyone takes a turn; if none passes the Spy wins and the ones who had them pegged get a consolation', async () => {
  const { state, spyId, detectives } = await start(4);
  await act(state, 'host', { type: 'DISCUSSION_TIME_UP' });
  assert.equal(state.phase, 'ACCUSE_TURN');
  const queue: string[] = state.gameData.finalQueue;
  assert.deepEqual([...queue].sort(), [...state.playerOrder].sort());
  let pegger = '';
  for (const turn of queue) {
    assert.equal(state.hostData.turnPlayerId, turn);
    assert.equal(progress.isPlayerDone(state, turn), false, 'the TV waits on whoever is accusing');
    const other = state.playerOrder.find((p) => p !== turn)!;
    await act(state, other === turn ? state.playerOrder[1] : other, { type: 'SUBMIT_ACCUSATION', accusedId: turn });
    assert.equal(state.phase, 'ACCUSE_TURN', 'only the player whose turn it is accuses');
    const target = turn === spyId ? detectives[0] : spyId;
    if (!pegger && turn !== spyId) pegger = turn;
    await act(state, turn, { type: 'SUBMIT_ACCUSATION', accusedId: target });
    assert.equal(state.phase, 'ACCUSATION');
    // Someone always says no.
    const naysayer = state.playerOrder.find((p) => p !== turn && p !== target)!;
    await act(state, naysayer, { type: 'SUBMIT_ACCUSATION_VOTE', agree: false });
  }
  assert.equal(state.phase, 'RESULTS');
  assert.equal(state.hostData.outcome, 'TIME_UP');
  assert.equal(state.players[spyId].score, spy.POINTS.spyWin);
  assert.equal(state.players[pegger].score, spy.POINTS.consolation, 'accused the Spy: consolation');
});

test('the Spy rotates: everyone is the Spy once before anyone repeats', async () => {
  for (let game = 0; game < 10; game++) {
    const state = makeState('spyfall', 3);
    await spy.spyfallLogic.onStart(state);
    const spies = [state.gameData.spyId];
    for (let r = 1; r < 3; r++) {
      await act(state, spies[spies.length - 1], { type: 'SPY_GUESS_LOCATION', location: state.gameData.location });
      await act(state, 'host', { type: 'NEXT_SPYFALL_ROUND' });
      spies.push(state.gameData.spyId);
    }
    assert.equal(new Set(spies).size, 3, `spies were ${spies.join(', ')}`);
  }
});

test('every phone looks the same at rest: role hidden, same card, same buttons', async () => {
  const { state, spyId, detectives } = await start(4);
  const spyPhone = phone(state, spyId);
  assert.equal(spyPhone, phone(state, detectives[0]), 'identical markup until pressed');
  assert.ok(!spyPhone.includes('You are the Spy') && !spyPhone.includes(state.gameData.location));
  assert.ok(spyPhone.includes('📍 Places'));
});

test('a phone refreshed after voting stays locked in', async () => {
  const { state, spyId, detectives } = await start(4);
  openAccusations(state);
  await act(state, detectives[0], { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
  await act(state, detectives[1], { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
  assert.equal(state.phase, 'ACCUSATION', 'still waiting on the third detective');
  const html = phone(state, detectives[1]);
  assert.ok(html.includes('Vote locked in'), 'derived from the server, not the page');
  assert.ok(!html.includes('Agree'));
  assert.ok(phone(state, detectives[2]).includes('Agree'), 'someone who hasn\'t voted still can');
});

test('the Spy leaving voids the round; the accused leaving cancels the vote; the accuser leaving doesn\'t', async () => {
  {
    const { state, spyId } = await start(4);
    markLeft(state, spyId);
    await spy.spyfallLogic.onPlayerLeft(state, spyId);
    assert.equal(state.hostData.outcome, 'SPY_FLED');
    assert.ok(Object.values(state.players).every((p) => p.score === 0));
  }
  {
    const { state, spyId, detectives } = await start(4);
    openAccusations(state);
    await act(state, spyId, { type: 'SUBMIT_ACCUSATION', accusedId: detectives[0] });
    markLeft(state, detectives[0]);
    await spy.spyfallLogic.onPlayerLeft(state, detectives[0]);
    assert.equal(state.phase, 'DISCUSSION');
  }
  {
    const { state, spyId, detectives } = await start(5);
    openAccusations(state);
    const [a, b, c, d] = detectives;
    await act(state, a, { type: 'SUBMIT_ACCUSATION', accusedId: spyId });
    await act(state, b, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
    await act(state, c, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
    markLeft(state, a);
    await spy.spyfallLogic.onPlayerLeft(state, a);
    assert.equal(state.phase, 'ACCUSATION', 'still waiting on d');
    await act(state, d, { type: 'SUBMIT_ACCUSATION_VOTE', agree: true });
    assert.equal(state.phase, 'SPY_LAST_CHANCE');
  }
});

test('the place and the Spy stay off the TV until the reveal, which shows everyone\'s role', async () => {
  const { state, spyId, detectives } = await start(4);
  const secret = () => JSON.stringify(state.hostData);
  assert.ok(!secret().includes(spyId) && !secret().includes('"location"'));
  openAccusations(state);
  await act(state, detectives[0], { type: 'SUBMIT_ACCUSATION', accusedId: detectives[1] });
  assert.ok(!secret().includes('"spyId"') && !secret().includes('"location"'));
  await act(state, spyId, { type: 'SUBMIT_ACCUSATION_VOTE', agree: false });
  assert.equal(state.phase, 'DISCUSSION');
  await act(state, 'host', { type: 'DISCUSSION_TIME_UP' });
  assert.ok(!secret().includes('"spyId"') && !secret().includes('"location"'));
  await act(state, spyId, { type: 'SPY_GUESS_LOCATION', location: state.gameData.location });
  assert.equal(state.phase, 'RESULTS');
  // A role with a character the markup escapes, every run rather than when Amusement Park comes up.
  state.gameData.roles[detectives[0]] = 'Lost & Found Clerk';
  const html = renderToStaticMarkup(createElement(views.SpyfallHost, {
    state: { ...state, done: {} }, secondsLeft: 10, pct: 50, seated: state.playerOrder.map((p) => state.players[p]),
  }));
  // The markup escapes text: Amusement Park's "Lost & Found Clerk" is "Lost &amp; Found Clerk" there.
  const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  for (const pid of detectives) assert.ok(html.includes(escaped(state.gameData.roles[pid])), `shows ${pid}'s role`);
  assert.ok(html.includes('The Spy'));
});

test('the clock reads minutes and seconds', () => {
  assert.equal(views.clock(457), '7:37');
  assert.equal(views.clock(59.2), '1:00');
  assert.equal(views.clock(0), '0:00');
});
