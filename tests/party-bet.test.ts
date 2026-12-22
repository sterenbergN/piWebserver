import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let rsb: typeof import('../lib/party/games/ready-set-bet');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/ReadySetBetViews');
let audience: typeof import('../lib/party/audience');

test.before(async () => {
  await useTempDataDir();
  rsb = await import('../lib/party/games/ready-set-bet');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/ReadySetBetViews');
  audience = await import('../lib/party/audience');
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
  // Your result waits for your chips to pay out on the TV.
  assert.ok(pay.data.revealMs > 0);
  assert.match(renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: pay.data, hd: pay.publicData, sendAction: async () => true })), /Eyes on the TV/);
  delete pay.data.revealMs;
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

/** Roll these two dice next (the odds still play out on real chance). */
async function roll(state: GameState, a: number, b: number) {
  const real = Math.random;
  const next = [(a - 0.5) / 6, (b - 0.5) / 6];
  Math.random = () => next.shift() ?? real();
  try { await tick(state); } finally { Math.random = real; }
}
const act = (state: GameState, pid: string, action: any) => rsb.readySetBetLogic.processAction(state, pid, action);
const tv = (state: GameState) => renderToStaticMarkup(createElement(views.ReadySetBetHost, { state, secondsLeft: 5 }));

test('a mis-tapped bet can be taken back until the next roll, and not after', async () => {
  const state = makeState('ready-set-bet', 2);
  await rsb.readySetBetLogic.onStart(state);
  await act(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'win' });
  await act(state, 'p0', { type: 'SUBMIT_PROP_BET', choice: true });
  assert.match(renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: phone(state, 'p0').data, hd: phone(state, 'p0').publicData, sendAction: async () => true })), /Undo WIN on Lucky Lasagna/);
  await act(state, 'p1', { type: 'SUBMIT_UNDO_BET', horse: '7', betType: 'win' });
  assert.equal(state.playerData.p0.bets.length, 1, 'nobody else can take it back');
  await act(state, 'p0', { type: 'SUBMIT_UNDO_BET', horse: '7', betType: 'win' });
  await act(state, 'p0', { type: 'SUBMIT_UNDO_BET', prop: true });
  assert.deepEqual(state.playerData.p0.bets, []);
  assert.equal(state.playerData.p0.propBetAnswered, false);
  assert.deepEqual(state.hostData.laneBets, [], 'and its chip leaves the TV');

  // Once the dice have landed since, it stands: undoing then would be betting with hindsight.
  await act(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'win' });
  await act(state, 'p0', { type: 'SUBMIT_PROP_BET', choice: false });
  await roll(state, 2, 2);
  await act(state, 'p0', { type: 'SUBMIT_UNDO_BET', horse: '7', betType: 'win' });
  await act(state, 'p0', { type: 'SUBMIT_UNDO_BET', prop: true });
  assert.equal(state.playerData.p0.bets.length, 1);
  assert.equal(state.playerData.p0.propBetAnswered, true);
  assert.doesNotMatch(renderToStaticMarkup(createElement(views.ReadySetBetPhone, { pd: phone(state, 'p0').data, hd: phone(state, 'p0').publicData, sendAction: async () => true })), /Undo/);
});

test('the last race is for double: twice the stake and twice the payout', async () => {
  const state = makeState('ready-set-bet', 2);
  await rsb.readySetBetLogic.onStart(state);
  assert.equal(state.hostData.stakes, 1);
  for (let r = 1; r < rsb.TOTAL_RACES; r++) {
    await finishRace(state);
    await act(state, 'host', { type: 'NEXT_RACE' });
  }
  assert.equal(state.hostData.stakes, 2);
  assert.match(tv(state), /Double stakes: \$200 a bet/);
  const listed = state.gameData.odds.horses['7'][0];
  await act(state, 'p0', { type: 'PLACE_BET', horse: '7', betType: 'win' });
  await act(state, 'p1', { type: 'PLACE_BET', horse: '2/3', betType: 'win' });
  assert.equal(state.playerData.p0.bets[0].pays, listed * 2);
  await finishRace(state, ['2/3']);
  assert.equal(state.hostData.results.p1.net, -200);
  await act(state, 'host', { type: 'NEXT_RACE' });
  assert.equal(state.phase, 'FINAL_RESULTS');
});

test('the TV shows every bet on its lane, grouped when it’s crowded, with no prices in the data', async () => {
  const state = makeState('ready-set-bet', 16);
  await rsb.readySetBetLogic.onStart(state);
  for (const pid of state.playerOrder) for (const [horse, betType] of [['7', 'win'], ['7', 'place'], ['7', 'show'], ['6', 'win'], ['8', 'win']]) await act(state, pid, { type: 'PLACE_BET', horse, betType });
  const chips = state.hostData.laneBets;
  assert.equal(chips.length, 80);
  assert.deepEqual(Object.keys(chips[0]).sort(), ['h', 'p', 't'], 'who, which horse, what kind: nothing about what it pays');
  for (const h of HORSES) for (const g of rsb.laneGroups(chips, h)) {
    assert.equal(g.shown.length + g.more, chips.filter((c: any) => c.h === h && c.t === g.type).length, 'every chip is shown or counted');
  }
  const crowded = rsb.laneGroups(chips, '7');
  assert.ok(crowded.reduce((n, g) => n + g.shown.length, 0) <= 9, 'a lane never shows more chips than it has room for');
  assert.equal(crowded[0].shown.at(-1)?.p, 'p15', 'the newest chip is always on show');
  const html = tv(state);
  assert.match(html, /\+14/);
  for (const name of ['Slim Chance', 'Lucky Lasagna', 'Hail Mare']) assert.ok(html.includes(name));
});

test('chips pay out one player at a time, the biggest win last, and each phone waits for its own', async () => {
  const state = makeState('ready-set-bet', 4);
  await rsb.readySetBetLogic.onStart(state);
  state.gameData.bets = {
    p0: [{ horse: '7', type: 'show', pays: 500, step: 0 }],
    p1: [{ horse: '7', type: 'show', pays: 90, step: 0 }],
    p2: [{ horse: '2/3', type: 'win', pays: 900, step: 0 }],
    p3: [{ horse: '7', type: 'show', pays: 5000, step: 0 }],
  };
  state.players.p3.left = true;
  state.gameData.bettingClosed = true;
  state.gameData.finishers = ['7', '6'];
  state.gameData.positions = { ...state.gameData.positions, '7': 15, '6': 15, '8': 14 };
  await roll(state, 4, 4);
  assert.equal(state.phase, 'RACE_RESULTS');
  assert.deepEqual(state.hostData.payoutOrder, ['p1', 'p0'], 'smallest first; not somebody who left');
  const beats = state.hostData.revealTimeline as number[];
  assert.equal(state.playerData.p0.revealMs, beats.at(-1));
  assert.ok(state.playerData.p2.revealMs < state.playerData.p1.revealMs, 'losing chips drop before anyone is paid');
  assert.ok(state.hostData.timerDuration * 1000 >= beats.at(-1)! + 3000, 'the last win stays up long enough to read');
  const html = tv(state);
  assert.match(html, /Lucky Lasagna/);
  assert.doesNotMatch(html, /reveal-slam/, 'nothing is given away before its beat');

  const phones = makeState('ready-set-bet', 2);
  phones.settings = { phonesOnly: true };
  await rsb.readySetBetLogic.onStart(phones);
  await finishRace(phones);
  assert.equal(phones.playerData.p0.revealMs, undefined, 'with no TV to wait for, the result shows straight away');
});

test('the race caller speaks at the big moments only, never within five seconds of the last call', () => {
  const book = { lastAt: 0, count: 0, pending: null } as import('../lib/party/derby').CallBook;
  const at = 1_000_000;
  assert.equal(rsb.nextCall(book, [{ kind: 'off', text: 'off' }], at)?.text, 'off');
  assert.equal(rsb.nextCall(book, [{ kind: 'lead', text: 'lead' }], at + 2000), null);
  assert.equal(rsb.nextCall(book, [], at + 6000), null, 'an old lead change isn’t worth saying late');
  assert.equal(rsb.nextCall(book, [{ kind: 'lead', text: 'lead' }], at + 6000)?.id, 2);
  assert.equal(rsb.nextCall(book, [{ kind: 'redline', text: 'red' }], at + 7000), null);
  assert.equal(rsb.nextCall(book, [], at + 11_000)?.text, 'red', 'a big moment waits its turn');
  assert.equal(rsb.nextCall(book, [{ kind: 'neck', text: 'neck' }], at + 12_000), null);
  assert.equal(rsb.nextCall(book, [{ kind: 'winner', text: 'won' }], at + 16_000)?.text, 'won', 'the winner beats anything still waiting');
  assert.equal(rsb.nextCall(book, [], at + 30_000), null);
});

test('two horses a step from the line: the race holds its breath, then finishes in slow motion', async () => {
  const state = makeState('ready-set-bet', 3);
  await rsb.readySetBetLogic.onStart(state);
  state.gameData.bettingClosed = true;
  state.gameData.positions = { ...state.gameData.positions, '7': 14, '8': 12 };
  let before = Date.now();
  await roll(state, 4, 4);
  assert.deepEqual(state.hostData.photo, ['7', '8']);
  assert.ok(state.hostData.autoAdvanceAt - before >= rsb.PHOTO_HOLD_MS);
  assert.match(tv(state), /Photo finish/);
  before = Date.now();
  await roll(state, 1, 3);
  assert.ok(state.hostData.autoAdvanceAt - before < rsb.PHOTO_HOLD_MS, 'it only holds once');
  before = Date.now();
  await roll(state, 3, 4);
  assert.equal(state.hostData.slow, true);
  assert.ok(state.hostData.autoAdvanceAt - before >= rsb.PHOTO_CROSS_MS);
  await roll(state, 1, 4);
  assert.ok(!state.hostData.slow && !state.hostData.photo, 'then it’s back to full speed for second and third');
});

// The poll used to stay open until third place was in, so the audience could back a horse that had already won.
test('the audience’s pick closes with the betting, and still counts', async () => {
  const state = makeState('ready-set-bet', 2);
  await rsb.readySetBetLogic.onStart(state);
  state.audience = { A1: { name: 'Zed', score: 0 }, A2: { name: 'Yan', score: 0 } } as any;
  assert.ok(audience.recordAudienceVote(state, 'A1', '7'));
  state.gameData.positions['7'] = rsb.RED_LINE - 1;
  await roll(state, 3, 4);
  assert.equal(state.gameData.bettingClosed, true);
  assert.equal(audience.recordAudienceVote(state, 'A2', '7'), false, 'too late: the red line has been crossed');
  state.gameData.finishers = ['7', '6'];
  state.gameData.positions['8'] = 14;
  await roll(state, 4, 4);
  assert.equal(state.phase, 'RACE_RESULTS');
  assert.equal(state.audience!.A1.score, 1, 'the early pick was scored');
  assert.equal(state.audience!.A2.score, 0);
});

test('four-figure wins and totals fit side by side on a payout card', () => {
  // The last race's double stakes pay "+$1,380", which ran into the "$1,120" beside it on the TV.
  const fit = (net: number, balance: number) => {
    const html = renderToStaticMarkup(createElement(views.PayoutCard, { p: { name: 'Gus', avatar: '🐵' }, r: { net }, balance, shown: true, big: false }));
    const scale = Number(/--fit:([\d.]+)/.exec(html)?.[1]);
    return scale * [...html.matchAll(/derby-pay-(?:net|total)">([^<]+)/g)].reduce((n, m) => n + m[1].length, 0);
  };
  for (const [net, balance] of [[200, 2080], [1380, 1120], [-2400, -1300], [10400, -12000]]) {
    assert.ok(fit(net, balance) <= 11.7, `${net} and ${balance} take ${fit(net, balance)} characters of room`);
  }
});
