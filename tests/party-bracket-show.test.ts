import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

// What Bracket Battles puts on the TV and the phones. Server-rendered, so a reveal is at its first
// beat: everything still to come must be hidden (`reveal-wait`) or absent.

let bracket: typeof import('../lib/party/games/bracket-battles');
let prompts: typeof import('../lib/party/prompts');
let timing: typeof import('../lib/party/games/reveal-timing');
let views: typeof import('../components/party/games/BracketBattlesViews');
let engine: typeof import('../lib/party/engine');
let stream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  bracket = await import('../lib/party/games/bracket-battles');
  prompts = await import('../lib/party/prompts');
  timing = await import('../lib/party/games/reveal-timing');
  views = await import('../components/party/games/BracketBattlesViews');
  engine = await import('../lib/party/engine');
  stream = await import('../lib/party/player-stream');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], theFaker: ['x'], bracketBattles: Array.from({ length: 40 }, (_, i) => `prompt ${i}`),
  }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bracket.bracketBattlesLogic.processAction(state, pid, action);
const skip = (state: GameState) => act(state, 'host', { type: state.hostData.autoAdvanceAction });
const inPhase = (state: GameState, phase: string) => state.playerOrder.filter((pid) => state.playerData[pid]?.phase === phase);
const last = (t: number[]) => t[t.length - 1];

/** Exactly what the TV is sent, rendered. */
const tv = (state: GameState) => renderToStaticMarkup(createElement(views.BracketBattlesHost, { state: engine.hostView(state), secondsLeft: 5, pct: 50 }));
/** Exactly what one phone is sent, rendered. */
function phone(state: GameState, pid: string) {
  const payload = stream.buildPlayerPayload(state, pid) as any;
  return renderToStaticMarkup(createElement(views.BracketBattlesPhone, { state: payload, pd: payload.data, hd: payload.publicData, sendAction: async () => true }));
}

async function start(count: number) {
  const state = makeState('bracket-battles', count);
  state.playerOrder.forEach((pid, i) => { state.players[pid].name = `Name${i}x`; });
  await bracket.bracketBattlesLogic.onStart(state);
  return state;
}

/** One step of the game, everyone doing their job. The first voter goes against the room. */
async function step(state: GameState) {
  if (state.phase === 'PROMPTING') {
    for (const pid of inPhase(state, 'PROMPTING')) {
      for (let i = 0, { total } = state.playerData[pid]; i < total; i++) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `joke-${pid}-${state.hostData.round}-${i}`, index: i });
    }
    for (const pid of inPhase(state, 'BACKING')) for (const m of state.playerData[pid].matches) await act(state, pid, { type: 'SUBMIT_PREDICTION', matchId: m.id, pick: m.p1 });
    if (state.phase === 'PROMPTING') await skip(state);
  } else if (state.phase === 'MATCHUP') {
    for (const [i, pid] of inPhase(state, 'MATCHUP').entries()) await act(state, pid, { type: 'SUBMIT_VOTE', slot: i ? 'a' : 'b' });
  } else await skip(state);
}

async function until(state: GameState, done: (s: GameState) => boolean) {
  for (let guard = 0; !done(state); guard++) {
    assert.ok(guard < 200 && state.phase !== 'FINAL_RESULTS', `never got there (${state.phase})`);
    await step(state);
  }
}

test('every phase draws something on the TV and on every phone, for 3, 6 and 16 players', async () => {
  for (const n of [3, 6, 16]) {
    const state = await start(n);
    const seen = new Set<string>();
    for (let guard = 0; state.phase !== 'FINAL_RESULTS'; guard++) {
      assert.ok(guard < 200);
      seen.add(state.phase);
      assert.match(tv(state), /bk-stage/, `TV: ${state.phase}`);
      for (const pid of state.playerOrder) assert.ok(phone(state, pid).length > 40, `${state.phase}: ${pid}'s phone is blank`);
      await step(state);
    }
    for (const phase of ['BRACKET', 'PROMPTING', 'MATCHUP', 'MATCH_RESULT', 'CHAMPION']) assert.ok(seen.has(phase), `${n}: ${phase}`);
    if (n > 3) assert.ok(seen.has('ROBBED'), `${n}: somebody was robbed`);
  }
});

test('the tree shows every player, marks who won, and walks the winners into the next round', async () => {
  const state = await start(6);
  const draw = tv(state);
  assert.match(draw, /The Draw/);
  for (const pid of state.playerOrder) assert.ok(draw.includes(state.players[pid].name), `${pid} is in the draw`);
  assert.ok(!/bk-tick/.test(draw));
  await until(state, (s) => s.phase === 'BRACKET' && s.hostData.round === 2);
  const tree = tv(state);
  assert.match(tree, /On to the Semi-Finals/);
  assert.equal(tree.match(/bk-tick/g)?.length, 2, 'two matches won; a bye isn’t a win');
  assert.equal(tree.match(/bk-slot[^"]* fresh/g)?.length, 2, 'only those two walk on');
});

test('while the room votes, neither the TV nor a voter’s phone says who wrote what', async () => {
  const state = await start(6);
  await until(state, (s) => s.phase === 'MATCHUP');
  const [a, b] = state.gameData.slots;
  const voter = inPhase(state, 'MATCHUP')[0];
  for (const sent of [engine.hostView(state).hostData, stream.buildPlayerPayload(state, voter)]) {
    const json = JSON.stringify(sent);
    assert.ok(!/"slots"/.test(json), 'the order isn’t sent');
    assert.ok(!/"(author|winnerAuthor|mySlot)":"/.test(json));
  }
  const html = tv(state);
  assert.ok(html.includes(state.players[a].name) && html.includes(state.players[b].name), 'who is playing is no secret');
  assert.match(phone(state, voter), /Who wrote which\?/);
  assert.match(phone(state, a), /on screen/);
});

test('a result lands in beats: winner, points and backers wait, and there’s time to read it after', async () => {
  const state = await start(6);
  await until(state, (s) => s.phase === 'MATCHUP');
  const before = Object.fromEntries(state.playerOrder.map((pid) => [pid, state.players[pid].score]));
  const voters = inPhase(state, 'MATCHUP');
  await step(state);
  const hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.bracketResultTimeline(voters.length, true));
  assert.ok(hd.timerDuration * 1000 >= last(hd.revealTimeline) + timing.READ_MS);
  const paid = hd.backing.right.length ? hd.backing.points : 0;
  for (const pid of state.playerOrder) {
    const expected = hd.earned[pid] ?? (hd.backing.right.includes(pid) ? paid : 0);
    assert.equal(state.players[pid].score - before[pid], expected, `${pid}'s points match the TV`);
  }

  const html = tv(state);
  assert.ok(html.includes(hd.winner.answer) && html.includes(hd.loser.answer));
  assert.match(html, new RegExp(`reveal-wait[^>]*><span class="comedy-who comedy-author"[^>]*>[^<]*${state.players[hd.winnerAuthor].name}`));
  assert.match(html, /class="[^"]*reveal-wait[^"]*bk-backed|class="[^"]*bk-backed[^"]*reveal-wait/);
  assert.match(html, /class="[^"]*reveal-wait[^"]*bk-advance|class="[^"]*bk-advance[^"]*reveal-wait/);
  assert.ok(!/bk-card (won|lost)/.test(html), 'no winner highlighted before the author beat');

  // Phones hold back too, then lead with your own outcome.
  for (const pid of state.playerOrder) assert.match(phone(state, pid), /Counting the votes/);
  const late = (pid: string) => renderToStaticMarkup(createElement(views.BracketPhoneResult, { pd: state.playerData[pid], hd, players: state.players, step: 9 }));
  assert.match(late(hd.winnerAuthor), /You go through!/);
  assert.match(late(hd.loserAuthor), /Knocked out.*back the winners/);
  if (hd.backing.right[0]) assert.match(late(hd.backing.right[0]), /You called it! \+300/);
  if (hd.backing.wrong[0]) assert.match(late(hd.backing.wrong[0]), /You backed .*Not this time/);
});

test('the TV doesn’t give a final game away by its score before the reveal', async () => {
  const state = await start(4);
  await until(state, (s) => s.phase === 'MATCH_RESULT' && s.hostData.isFinal);
  assert.equal(state.hostData.wins[0] + state.hostData.wins[1], 1);
  assert.ok(!/<i class="on"/.test(tv(state)), 'no win pip lit yet');
});

test('robbed and champion hold their names back, and stay up long enough', async () => {
  const state = await start(6);
  await until(state, (s) => s.phase === 'ROBBED');
  let hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.robbedTimeline());
  assert.ok(hd.timerDuration * 1000 >= last(hd.revealTimeline) + timing.READ_MS);
  assert.match(tv(state), new RegExp(`reveal-wait[^>]*>${hd.answer}`));
  assert.ok(!phone(state, state.playerOrder[0]).includes(hd.answer));

  await until(state, (s) => s.phase === 'CHAMPION');
  hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.championTimeline(hd.road.length));
  assert.ok(hd.timerDuration * 1000 >= last(hd.revealTimeline) + timing.READ_MS);
  assert.match(tv(state), /And your champion is…/, 'a drumroll first');
  for (const pid of state.playerOrder) {
    const html = phone(state, pid);
    assert.match(html, /And your champion is…/);
    assert.ok(!html.includes(state.players[hd.championAuthor].name));
  }
});

// Centred with `transform: translate(-50%)`, the badge jumped sideways: its slam-in animation sets
// transform as well. It sits in a grid column of its own instead.
test('the VS badge is centred by the grid, not by a transform its animation overwrites', () => {
  const css = fs.readFileSync(new URL('../app/party/games-css/bracket.css', import.meta.url), 'utf8') + fs.readFileSync(new URL('../app/party/party.css', import.meta.url), 'utf8');
  assert.ok(!css.includes('.host-bracket-vs'), 'the old badge is gone');
  const rules = [...css.matchAll(/\.bk-(?:final-)?vs[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(rules.length >= 2);
  for (const rule of rules) assert.ok(!/transform:/.test(rule));
  assert.match(css, /\.bk-versus \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/);
});
