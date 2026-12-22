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

/** `pid`'s phone when it's `askerId`'s turn to ask, with every name the same (each phone lists the others). */
function phoneWithout(state: GameState, pid: string, askerId: string) {
  state.gameData.askerId = askerId;
  const others = state.playerOrder.filter((p) => p !== askerId);
  state.hostData = { ...state.hostData, askerId, askable: others };
  return phone(state, pid).replace(/Player \d/g, 'Player');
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
  // The asker's phone differs from the rest, so ask through someone else first.
  assert.equal(phoneWithout(state, spyId, detectives[2]), phoneWithout(state, detectives[0], detectives[2]), 'identical markup until pressed');
  assert.ok(!spyPhone.includes('You are the Spy') && !spyPhone.includes(state.gameData.location));
  assert.ok(spyPhone.includes('📍 Places'));
  // As the asker too: the same card for a Spy and a detective.
  const asSpy = phoneWithout(state, spyId, spyId);
  const asDetective = phoneWithout(state, detectives[0], detectives[0]);
  assert.match(asSpy, /Your turn to ask/);
  assert.equal(asSpy, asDetective);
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
  // The trail lists players, so ids are there; whoever the Spy is, the TV gets the same thing.
  assert.ok(!secret().includes('"spyId"') && !secret().includes('"location"'));
  assert.deepEqual(state.hostData.notAsked, state.playerOrder);
  assert.deepEqual([...state.hostData.askable, state.hostData.askerId].sort(), state.playerOrder);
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

// ─── The question trail ─────────────────────────────────────────────────────

const ask = (state: GameState, from: string, to: string, extra = {}) => act(state, from, { type: 'SUBMIT_QUESTION', askedId: to, ...extra });

/** A round where p0 asks first. */
async function trail(n: number) {
  const r = await start(n);
  r.state.gameData.askerId = 'p0';
  return r.state;
}

test('one tap passes the question on; you can’t ask straight back, and nobody else can move it', async () => {
  const s = await trail(5);
  const clockBefore = [s.hostData.autoAdvanceAt, s.hostData.timerStart];
  await ask(s, 'p2', 'p3');
  assert.equal(s.gameData.askerId, 'p0', 'only the asker asks');
  await ask(s, 'p0', 'p0');
  assert.equal(s.gameData.askerId, 'p0', 'not yourself');
  await ask(s, 'p0', 'p1');
  assert.equal(s.hostData.askerId, 'p1');
  assert.deepEqual(s.hostData.trail, [{ from: 'p0', to: 'p1' }]);
  assert.deepEqual(s.hostData.notAsked, ['p0', 'p2', 'p3', 'p4']);
  assert.deepEqual(s.hostData.askable, ['p2', 'p3', 'p4'], 'not straight back to p0');
  await ask(s, 'p1', 'p0');
  assert.equal(s.gameData.askerId, 'p1');
  await ask(s, 'p1', 'p2');
  await ask(s, 'p2', 'p0');
  assert.equal(s.gameData.askerId, 'p0', 'fine one question later');
  assert.equal(s.gameData.stats.asked.p0, 1);
  assert.deepEqual([s.hostData.autoAdvanceAt, s.hostData.timerStart], clockBefore, 'the clock never moves');
});

test('with three players you may ask straight back, or there’d be no choice', async () => {
  const s = await trail(3);
  await ask(s, 'p0', 'p1');
  assert.deepEqual(s.hostData.askable, ['p0', 'p2']);
  await ask(s, 'p1', 'p0');
  assert.equal(s.gameData.askerId, 'p0');
});

test('a wrong tap can be changed until the next question', async () => {
  const s = await trail(5);
  await ask(s, 'p0', 'p1');
  await ask(s, 'p0', 'p2');
  assert.equal(s.gameData.askerId, 'p1', 'a stray second tap does nothing');
  await ask(s, 'p0', 'p2', { change: true });
  assert.deepEqual(s.hostData.trail, [{ from: 'p0', to: 'p2' }]);
  assert.equal(s.gameData.askerId, 'p2');
  assert.ok(!s.gameData.stats.asked.p1, 'the wrong one no longer counts as asked');
  await ask(s, 'p2', 'p3');
  await ask(s, 'p0', 'p4', { change: true });
  assert.equal(s.gameData.askerId, 'p3', 'too late');
  await ask(s, 'p2', 'p0', { change: true });
  assert.equal(s.gameData.askerId, 'p3', 'a change can’t get round the no-asking-back rule');
});

test('an asleep phone never holds the question: the TV or VIP passes it on, or the person asked says so', async () => {
  const s = await trail(5);
  await act(s, 'p3', { type: 'PASS_QUESTION', askedId: 'p3' });
  assert.equal(s.gameData.askerId, 'p0', 'not from a player');
  await act(s, 'host', { type: 'PASS_QUESTION', askedId: 'p3' });
  assert.deepEqual(s.hostData.trail, [{ from: 'p0', to: 'p3' }]);
  await ask(s, 'p1', 'p1');
  assert.equal(s.gameData.askerId, 'p3', 'their phone is awake, so it’s theirs to tap');
  s.players.p3.connected = false;
  assert.match(phone(s, 'p1'), /Player 3 asked me/);
  await ask(s, 'p1', 'p1');
  assert.equal(s.gameData.askerId, 'p1');
});

test('the asker leaving hands the question to someone not asked yet', async () => {
  const s = await trail(5);
  s.gameData.spyId = 'p4';
  await ask(s, 'p0', 'p1');
  markLeft(s, 'p1');
  await spy.spyfallLogic.onPlayerLeft(s, 'p1');
  assert.equal(s.phase, 'DISCUSSION');
  assert.equal(s.hostData.askerId, 'p0');
  assert.ok(!s.hostData.askable.includes('p1') && !s.hostData.notAsked.includes('p1'));
  await ask(s, 'p0', 'p2');
  assert.equal(s.gameData.askerId, 'p2');
});

test('the trail survives a failed accusation, and starts again with a new round', async () => {
  const s = await trail(5);
  s.gameData.spyId = 'p4';
  await ask(s, 'p0', 'p1');
  openAccusations(s);
  await act(s, 'p2', { type: 'SUBMIT_ACCUSATION', accusedId: 'p3' });
  await ask(s, 'p1', 'p2');
  await act(s, 'p0', { type: 'SUBMIT_ACCUSATION_VOTE', agree: false });
  assert.equal(s.phase, 'DISCUSSION');
  assert.equal(s.hostData.questionCount, 1, 'no questions while voting');
  assert.equal(s.hostData.askerId, 'p1');
  await act(s, 'p4', { type: 'SPY_GUESS_LOCATION', location: s.gameData.location });
  await act(s, 'host', { type: 'NEXT_SPYFALL_ROUND' });
  assert.equal(s.hostData.questionCount, 0);
  assert.equal(s.hostData.notAsked.length, 5);
});

test('the TV shows who’s asking whom and who hasn’t been asked, with 12 players and 24 places', async () => {
  const s = await trail(12);
  s.gameData.locations = Array.from({ length: 24 }, (_, i) => ({ name: `Place ${i}`, emoji: '📍', roles: ['Guest'] }));
  s.hostData.locations = s.gameData.locations;
  const tv = () => renderToStaticMarkup(createElement(views.SpyfallHost, { state: { ...s, done: {} }, secondsLeft: 400, pct: 80, seated: s.playerOrder.map((p) => s.players[p]), sendAction: async () => true }));
  for (let i = 0; i < 10; i++) await ask(s, `p${i}`, `p${i + 1}`);
  const html = tv();
  assert.match(html, /<b>Player 9<\/b> asks <b class="to">Player 10<\/b>/);
  assert.equal((html.match(/not asked yet/g) || []).length, 2, 'p0 and p11');
  assert.equal(s.hostData.trail.length, spy.TRAIL_SHOWN);
  assert.equal((html.match(/class="spy-place"/g) || []).length, 24);
  assert.ok(!html.includes('The Spy Was'));
});

test('a room saved before the trail existed carries on', async () => {
  const s = await trail(4);
  delete s.gameData.questions;
  delete s.gameData.askerId;
  delete s.hostData.askerId;
  assert.ok(phone(s, 'p0').includes('📍 Places'));
  s.gameData.spyId = 'p3';
  markLeft(s, 'p1');
  await spy.spyfallLogic.onPlayerLeft(s, 'p1');
  assert.equal(s.phase, 'DISCUSSION');
});

test('the board grows to 24 places when the packs have them', async () => {
  const { savePrompts, normalizePrompts } = await import('../lib/party/prompts');
  await savePrompts(normalizePrompts({ spyfallLocations: Array.from({ length: 30 }, (_, i) => ({ name: `Spot ${i}`, emoji: '📍', roles: ['Guest'] })) }));
  const { state } = await start(4);
  assert.equal(state.hostData.locations.length, 24);
  assert.equal(new Set(state.hostData.locations.map((l: { name: string }) => l.name)).size, 24);
});

test('the Places sheet reads the same for the Spy and a detective', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../components/party/games/SpyfallViews.tsx', import.meta.url), 'utf8'));
  const sheet = src.slice(src.indexOf('function PlacesSheet'), src.indexOf('/** Faces to tap'));
  // isSpy may only decide what the tap does, never what's drawn before it.
  assert.equal((sheet.match(/isSpy/g) || []).length, 1);
  assert.match(sheet, /onClick=\{\(\) => \(pd\?\.isSpy \? onGuess\(pick\) : setNote\(true\)\)\}/);
});
