import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let rsb: typeof import('../lib/party/games/ready-set-bet');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/ReadySetBetViews');

test.before(async () => {
  await useTempDataDir();
  rsb = await import('../lib/party/games/ready-set-bet');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/ReadySetBetViews');
});

// The race's own constants, spelled out so these tests also run against older versions of the game.
const HORSES = ['2/3', '4', '5', '6', '7', '8', '9', '10', '11/12'];
const TRACK_LENGTH = 15;

const tick = (state: GameState) => rsb.readySetBetLogic.processAction(state, 'host', { type: 'RACE_TICK' });

/** Put every horse one step from the line (betting closed, so no odds to work out) and roll to the finish. */
async function finishRace(state: GameState, keepBack: string[] = []) {
  state.gameData.bettingClosed = true;
  for (const h of HORSES) state.gameData.positions[h] = keepBack.includes(h) ? 0 : TRACK_LENGTH - 1;
  for (let i = 0; i < 500 && state.phase === 'RACING'; i++) await tick(state);
  assert.equal(state.phase, 'RACE_RESULTS');
}

const phone = (state: GameState, pid: string) => playerStream.buildPlayerPayload(state, pid);

test('the results screen keeps the horses where they finished, and the horse that moved last', async () => {
  const state = makeState('ready-set-bet', 2);
  await rsb.readySetBetLogic.onStart(state);
  await finishRace(state);
  const hd = state.hostData;
  assert.deepEqual(hd.positions, state.gameData.positions, 'the TV doesn’t jump every horse back to the start');
  assert.equal(hd.trackLength, TRACK_LENGTH);
  assert.equal(hd.lastRollHorse, state.gameData.finishers[2], 'the horse that just crossed is the one lit up');
  assert.deepEqual(phone(state, 'p0').publicData.positions, state.gameData.positions, 'phones keep the track too');
});

test('every lane lights up when its horse moves, not just 2/3 and 11/12', async () => {
  const state = makeState('ready-set-bet', 1);
  await rsb.readySetBetLogic.onStart(state);
  const lit = new Set<string>();
  for (let i = 0; i < 200 && state.phase === 'RACING' && lit.size < 9; i++) {
    state.gameData.bettingClosed = true; // skip pricing to keep the test quick
    for (const h of HORSES) state.gameData.positions[h] = Math.min(state.gameData.positions[h], 3);
    await tick(state);
    assert.equal(state.hostData.lastRollHorse, state.gameData.lastRollHorse);
    assert.equal(phone(state, 'p0').publicData.lastRollHorse, state.gameData.lastRollHorse);
    lit.add(state.hostData.lastRollHorse);
  }
  assert.equal(lit.size, 9);
});

test('before the first roll the screens show no "null" roll', async () => {
  const state = makeState('ready-set-bet', 1);
  await rsb.readySetBetLogic.onStart(state);
  assert.equal(state.hostData.lastRoll, null);
  const pay = phone(state, 'p0');
  const phoneHtml = renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: pay.data, hd: pay.publicData, sendAction: async () => true }));
  const tvHtml = renderToStaticMarkup(createElement(views.ReadySetBetHost, { state: { ...state, hostData: state.hostData } }));
  for (const html of [phoneHtml, tvHtml]) {
    assert.doesNotMatch(html, /null/);
    assert.doesNotMatch(html, /Rolled:/);
  }
});

test('opening odds: horses as likely as each other pay the same, and no bet beats another', () => {
  const start = { positions: Object.fromEntries(rsb.HORSES.map((h) => [h, 0])), lastRollHorse: null, finishers: [] };
  const odds = rsb.liveOdds(start, 'odd_win');
  assert.equal(odds.step, 0);
  // 2/3, 4, 10 and 11/12 are each rolled 3 times in 36 with the same bonus: once 4 and 10 paid less.
  const longshots = ['2/3', '4', '10', '11/12'].map((h) => odds.horses[h][0]);
  // Sampled apart, noise made them differ by up to 9% (about 1 run in 30), so twins are averaged: exactly equal now.
  for (const [k, type] of rsb.BET_TYPES.entries()) {
    for (const twins of [['2/3', '4', '10', '11/12'], ['5', '9'], ['6', '8']]) {
      assert.equal(new Set(twins.map((h) => odds.horses[h][k])).size, 1, `${type} payouts for ${twins}: ${twins.map((h) => odds.horses[h][k])}`);
    }
  }
  assert.ok(Math.max(...longshots) / Math.min(...longshots) < 1.08, `long-shot WIN payouts ${longshots}`);
  const truth = rsb.finishChances(start, 'odd_win', 100_000);
  const evs: number[] = [];
  for (const h of rsb.HORSES) {
    rsb.BET_TYPES.forEach((type, k) => {
      const p = truth[type][h];
      evs.push(p * odds.horses[h][k] - (1 - p) * rsb.STAKE);
    });
  }
  evs.push(truth.propYes * odds.prop[0] - (1 - truth.propYes) * rsb.STAKE);
  evs.push((1 - truth.propYes) * odds.prop[1] - truth.propYes * rsb.STAKE);
  // Every opening bet wins about the early-bird edge ($10 per $100) on average; none is free money.
  for (const ev of evs) assert.ok(ev > rsb.STEP_EDGE[0] - 9 && ev < rsb.STEP_EDGE[0] + 9, `opening EV ${ev.toFixed(1)}`);
});

test('props: 2/3 and 11/12 count as neither "5, 7 or 9" nor "4, 6, 8 or 10"', () => {
  const prop = (id: string) => rsb.PROP_BETS.find((p) => p.id === id)!;
  for (const first of rsb.HORSES) {
    const finish = [first, '7', '6'];
    assert.ok(!(prop('odd_win').test(finish) && prop('even_win').test(finish)), `${first} can’t be both`);
  }
  assert.equal(prop('odd_win').test(['2/3', '5', '7']), false);
  assert.equal(prop('even_win').test(['11/12', '5', '7']), false);
  assert.equal(prop('odd_win').test(['9', '4', '7']), true);
});

test('late bets pay less: the odds drop as the leader passes 4, 8 and 11, and a late bet loses on average', () => {
  assert.deepEqual([0, 3, 4, 7, 8, 10, 11].map(rsb.priceStep), [0, 0, 1, 1, 2, 2, 3]);
  assert.deepEqual([0, 4, 8, 11].map(rsb.nextStepAt), [4, 8, 11, null]);
  // The leader at 11, one step from the red line, with 7 close behind.
  const late = { positions: { '2/3': 2, '4': 1, '5': 4, '6': 11, '7': 9, '8': 6, '9': 3, '10': 0, '11/12': 2 }, lastRollHorse: '6', finishers: [] };
  const odds = rsb.liveOdds(late, null);
  assert.equal(odds.step, 3);
  const truth = rsb.finishChances(late, null, 100_000);
  let total = 0;
  for (const h of rsb.HORSES) rsb.BET_TYPES.forEach((type, k) => { const p = truth[type][h]; total += p * odds.horses[h][k] - (1 - p) * rsb.STAKE; });
  assert.ok(total / 27 < -5, `average last-call bet ${(total / 27).toFixed(1)}`);
  const leaderWin = truth.win['6'] * odds.horses['6'][0] - (1 - truth.win['6']) * rsb.STAKE;
  assert.ok(leaderWin < 0, `betting on the leader at the last call loses on average (${leaderWin.toFixed(1)})`);
});

test('a bet keeps the price it was placed at', async () => {
  const state = makeState('ready-set-bet', 1);
  await rsb.readySetBetLogic.onStart(state);
  const offered = state.gameData.odds.horses['7'][0];
  await rsb.readySetBetLogic.processAction(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'win' });
  state.gameData.positions['7'] = 10; // 7 storms ahead: its odds shorten
  await tick(state);
  assert.ok(state.gameData.odds.horses['7'][0] < offered);
  assert.equal(state.gameData.bets.p0[0].pays, offered);
  assert.equal(state.playerData.p0.bets[0].pays, offered);
});

test('money can go below $0, so a losing bet always costs something', async () => {
  const state = makeState('ready-set-bet', 2);
  state.players.p0.score = 300;
  await rsb.readySetBetLogic.onStart(state);
  await rsb.readySetBetLogic.processAction(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'win' });
  await rsb.readySetBetLogic.processAction(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'show' });
  await finishRace(state, ['7']);
  assert.equal(state.gameData.money.p0, -200);
  assert.equal(state.players.p0.score, 100, 'the session score drops by what was lost');
  assert.equal(state.playerData.p0.money, -200);
  assert.deepEqual(state.playerData.p0.betResults.map((b: any) => b.won), [false, false]);
});

test('the phone shows each bet’s multiplier, your bets, and which paid', async () => {
  const state = makeState('ready-set-bet', 1);
  await rsb.readySetBetLogic.onStart(state);
  await rsb.readySetBetLogic.processAction(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'show' });
  let pay = phone(state, 'p0');
  let html = renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: pay.data, hd: pay.publicData, sendAction: async () => true }));
  assert.match(html, new RegExp(`WIN ${views.multiplier(state.gameData.odds.horses['2/3'][0]).replace(/[.×]/g, '\\$&')}`));
  assert.match(html, /Your bets/);
  assert.match(html, new RegExp(`#7</strong> SHOW`));

  await finishRace(state);
  pay = phone(state, 'p0');
  html = renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: pay.data, hd: pay.publicData, sendAction: async () => true }));
  const won = state.playerData.p0.betResults[0].won;
  assert.match(html, won ? /class="won"/ : /class="lost"/);
});

test('once betting closes the dice roll faster', async () => {
  const state = makeState('ready-set-bet', 1);
  await rsb.readySetBetLogic.onStart(state);
  state.gameData.bettingClosed = true;
  const before = Date.now();
  await tick(state);
  if (state.phase === 'RACING') assert.ok(state.hostData.autoAdvanceAt - before <= rsb.CLOSED_TICK_MS + 50);
  assert.ok(rsb.CLOSED_TICK_MS <= 1000 && rsb.CLOSED_TICK_MS < rsb.TICK_MS);
});
