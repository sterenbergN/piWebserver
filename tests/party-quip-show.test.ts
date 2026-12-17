import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let quip: typeof import('../lib/party/games/quip-clash');
let prompts: typeof import('../lib/party/prompts');
let playerStream: typeof import('../lib/party/player-stream');
let progress: typeof import('../lib/party/progress');
let timing: typeof import('../lib/party/games/reveal-timing');
let views: typeof import('../components/party/games/QuipClashViews');
let show: typeof import('../components/party/games/comedyShow');

test.before(async () => {
  await useTempDataDir();
  quip = await import('../lib/party/games/quip-clash');
  prompts = await import('../lib/party/prompts');
  playerStream = await import('../lib/party/player-stream');
  progress = await import('../lib/party/progress');
  timing = await import('../lib/party/games/reveal-timing');
  views = await import('../components/party/games/QuipClashViews');
  show = await import('../components/party/games/comedyShow');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: Array.from({ length: 30 }, (_, i) => `prompt ${i}`), theFaker: ['x'], bracketBattles: ['y'],
  }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => quip.quipClashLogic.processAction(state, pid, action);

async function answerAll(state: GameState) {
  for (const pid of state.playerOrder) {
    const count = state.playerData[pid]?.prompts?.length ?? 0;
    for (let i = 0; i < count; i++) await act(state, pid, { type: 'SUBMIT_ANSWER', promptIndex: i, answer: `${pid} answer ${i}` });
  }
}

/** Every voter picks slot a, matchup after matchup, until the round's results are done. */
async function playRound(state: GameState) {
  const round = state.gameData.currentRound;
  await answerAll(state);
  for (let guard = 0; guard < 60 && state.gameData.currentRound === round && ['VOTING', 'ROUND_RESULTS'].includes(state.phase); guard++) {
    if (state.phase === 'VOTING') {
      const owners: string[] = state.gameData.promptOwners[state.gameData.currentPromptIndex];
      for (const pid of state.playerOrder) if (!owners.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
    } else {
      await act(state, 'host', { type: 'NEXT_PROMPT' });
    }
  }
}

const last = (t: number[]) => t[t.length - 1];

test('rounds multiply: ×1, then ×2, and the last round of 2+ is the ×3 Final Round', () => {
  assert.deepEqual([0, 1, 2].map((r) => quip.roundMultiplier(r, 3)), [1, 2, 3]);
  assert.deepEqual([0, 1, 2, 3, 4].map((r) => quip.roundMultiplier(r, 5)), [1, 2, 2, 2, 3]);
  assert.deepEqual([0, 1].map((r) => quip.roundMultiplier(r, 2)), [1, 3]);
  assert.equal(quip.isFinalRound(0, 1), false, 'a one-round game keeps its head-to-heads');
  assert.equal(quip.roundMultiplier(0, 1), 1);
});

test('round 2 votes, sweeps and forfeits are worth double, and the TV announces it', async () => {
  const state = makeState('quip-clash', 4);
  state.settings = { rounds: 3 };
  await quip.quipClashLogic.onStart(state);
  assert.equal(state.hostData.multiplier, 1);
  await playRound(state);
  assert.equal(state.phase, 'PROMPTING');
  assert.equal(state.hostData.round, 2);
  assert.equal(state.hostData.multiplier, 2, 'the TV shows ×2 while they write');
  assert.equal(state.hostData.finalRound, false);

  await answerAll(state);
  assert.equal(state.phase, 'VOTING');
  assert.equal(state.hostData.multiplier, 2);
  const [winner] = state.gameData.slots[0];
  const before = state.players[winner].score;
  const owners: string[] = state.gameData.promptOwners[0];
  for (const pid of state.playerOrder) if (!owners.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
  assert.equal(state.phase, 'ROUND_RESULTS');
  // Two votes at 500 ×2, plus the clean sweep at 250 a vote ×2.
  assert.equal(state.players[winner].score - before, 2 * 500 * 2 + 2 * 250 * 2);
  assert.equal(state.hostData.points[winner], 3000, 'the TV gets what each author earned');
  assert.equal(state.playerData[winner].mine.points, 3000, 'and so does the author’s phone');
  assert.equal(state.playerData[winner].mine.sweep, true);
});

test('a results screen lasts its reveal plus time to read it, and a forfeit is shorter', async () => {
  const state = makeState('quip-clash', 5);
  await quip.quipClashLogic.onStart(state);
  await answerAll(state);
  const owners: string[] = state.gameData.promptOwners[0];
  for (const pid of state.playerOrder) if (!owners.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'b' });
  assert.equal(state.phase, 'ROUND_RESULTS');
  const t: number[] = state.hostData.revealTimeline;
  assert.deepEqual(t, timing.headToHeadTimeline(3, true), 'faces, bar, author, points, clean sweep');
  const ms = state.hostData.timerDuration * 1000;
  assert.ok(ms >= last(t) + timing.READ_MS && ms < last(t) + timing.READ_MS + 1000, `${ms} ms for a ${last(t)} ms reveal`);
  assert.equal(state.hostData.autoAdvanceAt - state.hostData.timerStart, ms);
  for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1], 'beats go forward');

  // A forfeit: only one side answered.
  const solo = makeState('quip-clash', 3);
  await quip.quipClashLogic.onStart(solo);
  for (const i of [0, 1]) await act(solo, 'p0', { type: 'SUBMIT_ANSWER', promptIndex: i, answer: `p0 ${i}` });
  await act(solo, 'host', { type: 'FORCE_VOTING' });
  assert.equal(solo.hostData.forfeit, 'p0');
  assert.deepEqual(solo.hostData.revealTimeline, timing.forfeitTimeline());
  assert.ok(solo.hostData.timerDuration < state.hostData.timerDuration);
  assert.ok(solo.hostData.timerDuration * 1000 >= last(timing.forfeitTimeline()) + timing.READ_MS);
  assert.equal(solo.playerData.p0.mine.won, true);
});

test('the Final Round: one prompt for everyone, everyone answers it once', async () => {
  const state = makeState('quip-clash', 4);
  state.settings = { rounds: 2 };
  await quip.quipClashLogic.onStart(state);
  await playRound(state);
  assert.equal(state.phase, 'PROMPTING');
  assert.equal(state.hostData.finalRound, true);
  assert.equal(state.hostData.multiplier, 3);
  assert.equal(state.gameData.prompts.length, 1);
  for (const pid of state.playerOrder) {
    assert.deepEqual(state.playerData[pid].prompts, state.gameData.prompts, `${pid} gets the one prompt`);
    assert.equal(state.playerData[pid].finalRound, true);
  }
  await act(state, 'p0', { type: 'SUBMIT_ANSWER', promptIndex: 1, answer: 'sneaky second answer' });
  assert.equal(state.playerData.p0.answers.length, 1, 'there is no second prompt to answer');
  await act(state, 'p0', { type: 'SUBMIT_ANSWER', promptIndex: 0, answer: 'p0 final' });
  assert.equal(progress.isPlayerDone(state, 'p0'), true, 'one answer is done in the Final Round');
  assert.equal(progress.isPlayerDone(state, 'p1'), false);
});

test('Final Round voting: three votes each, never on your own, by opaque id, then a fewest-first reveal', async () => {
  const state = makeState('quip-clash', 4);
  state.settings = { rounds: 2 };
  await quip.quipClashLogic.onStart(state);
  await playRound(state);
  const before = Object.fromEntries(state.playerOrder.map((pid) => [pid, state.players[pid].score]));
  await answerAll(state);
  assert.equal(state.phase, 'FINAL_VOTING');
  assert.equal(state.hostData.votesEach, 3);
  assert.equal(state.hostData.answers.length, 4);
  const entries: { id: string; pid: string }[] = state.gameData.finalEntries;
  const idOf = (pid: string) => entries.find((e) => e.pid === pid)!.id;

  // Nobody learns who wrote what before the reveal.
  const shown = JSON.stringify({ tv: state.hostData, phone: state.playerData.p0, pub: playerStream.buildPlayerPayload(state, 'p0').publicData });
  for (const pid of state.playerOrder) assert.ok(!shown.includes(`"${pid}"`), `${pid} is not named`);
  assert.ok(!state.playerData.p0.answers.some((a: any) => a.id === idOf('p0')), 'your own answer is not on your ballot');

  // The TV and the ballot say what a vote is worth in this room (4 players: 1,000).
  assert.equal(state.hostData.voteValue, 1000);
  const tv = renderToStaticMarkup(createElement(views.QuipClashHost, { state, secondsLeft: 30, pct: 50, seated: Object.values(state.players) }));
  assert.match(tv, /1,000 pts a vote/);
  const phone = renderToStaticMarkup(createElement(views.QuipClashPhone, { state, pd: state.playerData.p0, hd: state.hostData, sendAction: async () => true }));
  assert.match(phone, /1,000 pts each/);

  // Bad ballots are refused.
  for (const votes of [{ [idOf('p0')]: 3 }, { [idOf('p1')]: 2 }, { [idOf('p1')]: 4 }, { nope: 3 }, { [idOf('p1')]: 1.5, [idOf('p2')]: 1.5 }, { [idOf('p1')]: -1, [idOf('p2')]: 4 }]) {
    await act(state, 'p0', { type: 'SUBMIT_FINAL_VOTES', votes });
    assert.equal(state.gameData.finalVotes.p0, undefined, JSON.stringify(votes));
  }
  // Stacking is fine; a ballot can't be changed once locked in.
  await act(state, 'p0', { type: 'SUBMIT_FINAL_VOTES', votes: { [idOf('p1')]: 3 } });
  assert.deepEqual(state.gameData.finalVotes.p0, { [idOf('p1')]: 3 });
  assert.equal(progress.isPlayerDone(state, 'p0'), true);
  await act(state, 'p0', { type: 'SUBMIT_FINAL_VOTES', votes: { [idOf('p2')]: 3 } });
  assert.deepEqual(state.gameData.finalVotes.p0, { [idOf('p1')]: 3 });

  await act(state, 'p1', { type: 'SUBMIT_FINAL_VOTES', votes: { [idOf('p2')]: 2, [idOf('p3')]: 1 } });
  await act(state, 'p2', { type: 'SUBMIT_FINAL_VOTES', votes: { [idOf('p1')]: 2, [idOf('p0')]: 1 } });
  assert.equal(state.phase, 'FINAL_VOTING');
  await act(state, 'p3', { type: 'SUBMIT_FINAL_VOTES', votes: { [idOf('p1')]: 1, [idOf('p0')]: 1, [idOf('p2')]: 1 } });
  assert.equal(state.phase, 'FINAL_ROUND_RESULTS');

  // p1: 6 votes, p2: 3, p0: 2, p3: 1. With 4 players a final vote is worth 1,000, not 500 ×3:
  // at 1,500 the final paid 18,000, four and a half first rounds, and decided the game alone.
  const gained = (pid: string) => state.players[pid].score - before[pid];
  assert.deepEqual(['p1', 'p2', 'p0', 'p3'].map(gained), [6, 3, 2, 1].map((v) => v * 1000));
  const results: any[] = state.hostData.results;
  assert.deepEqual(results.map((r) => r.pid), ['p3', 'p0', 'p2', 'p1'], 'revealed fewest votes first');
  assert.deepEqual(state.hostData.winners, ['p1']);
  assert.deepEqual(results.find((r) => r.pid === 'p1').voters.find((v: any) => v.pid === 'p0'), { pid: 'p0', count: 3 });
  assert.equal(state.playerData.p1.mine.won, true);
  const t: number[] = state.hostData.revealTimeline;
  assert.equal(t.length, results.length * 2 + 1, 'faces and author for each answer, then the crown');
  assert.ok(state.hostData.timerDuration * 1000 >= last(t) + timing.READ_MS);

  await act(state, 'host', { type: 'NEXT_PROMPT' });
  assert.equal(state.phase, 'FINAL_RESULTS');
});

test('Final Round: a leaver stops the wait, the timer settles it, and a lone answer wins outright', async () => {
  const state = makeState('quip-clash', 4);
  state.settings = { rounds: 2 };
  await quip.quipClashLogic.onStart(state);
  await playRound(state);
  await answerAll(state);
  const id = (pid: string) => state.gameData.finalEntries.find((e: any) => e.pid === pid).id;
  await act(state, 'p0', { type: 'SUBMIT_FINAL_VOTES', votes: { [id('p1')]: 3 } });
  await act(state, 'p1', { type: 'SUBMIT_FINAL_VOTES', votes: { [id('p0')]: 3 } });
  await act(state, 'p2', { type: 'SUBMIT_FINAL_VOTES', votes: { [id('p0')]: 3 } });
  markLeft(state, 'p3');
  await quip.quipClashLogic.onPlayerLeft?.(state, 'p3');
  assert.equal(state.phase, 'FINAL_ROUND_RESULTS');

  const timed = makeState('quip-clash', 3);
  timed.settings = { rounds: 2 };
  await quip.quipClashLogic.onStart(timed);
  await playRound(timed);
  await act(timed, 'p2', { type: 'SUBMIT_ANSWER', promptIndex: 0, answer: 'only me' });
  await act(timed, 'host', { type: 'FORCE_VOTING' });
  assert.equal(timed.phase, 'FINAL_ROUND_RESULTS', 'one answer has nothing to vote against');
  assert.equal(timed.hostData.forfeit, true);
  assert.deepEqual(timed.hostData.winners, ['p2']);
  assert.equal(timed.hostData.results[0].points, 500 * 3);
});

test('the TV result holds the authors and points back until their beat', () => {
  const state = makeState('quip-clash', 4);
  state.phase = 'ROUND_RESULTS';
  state.players.p0.name = 'Zelda';
  state.hostData = {
    prompt: 'A bad pet name', tally: { p0: 2, p1: 0 }, answers: { p0: 'Gerald', p1: 'Steve' }, voters: { p0: ['p2', 'p3'], p1: [] },
    points: { p0: 1500, p1: 0 }, quipLash: 'p0', forfeit: null, round: 1, promptNumber: 1, totalPrompts: 4, multiplier: 1,
    revealTimeline: timing.headToHeadTimeline(2, true),
  };
  const html = renderToStaticMarkup(createElement(views.QuipClashHost, { state, secondsLeft: 5, pct: 50, seated: Object.values(state.players) }));
  assert.ok(html.includes('Gerald') && html.includes('Steve'), 'the answers are up from the start');
  // Before the first beat (and on the server) every beat is waiting: hidden but holding its space.
  const zelda = html.indexOf('Zelda');
  assert.ok(zelda > 0);
  assert.match(html.slice(html.lastIndexOf('<span', html.lastIndexOf('reveal-', zelda)), zelda), /reveal-wait/);
  assert.match(html, /reveal-wait[^>]*>\+1,500/);
  assert.match(html, /CLEAN SWEEP/);
});

test('TV status dots show each player’s avatar, with a tick once they are done', () => {
  const players = makeState('quip-clash', 3).players;
  players.p1.avatar = '🐙';
  const html = renderToStaticMarkup(createElement(show.StatusDots, { seated: Object.values(players), done: { p1: true } }));
  assert.equal((html.match(/🦊/g) || []).length, 2, 'avatars, not initials');
  assert.ok(html.includes('🐙'));
  assert.equal((html.match(/comedy-status-tick/g) || []).length, 1);
  assert.ok(!html.includes('>P<'), 'no first letters');
});

test('the Final Round never pays more than three first rounds, at any size', () => {
  for (let n = 3; n <= 16; n++) {
    const firstRound = n * (n - 2) * quip.POINTS_PER_VOTE; // n prompts, n - 2 voters each, ×1
    const finalPool = n * quip.FINAL_VOTES_EACH * quip.finalVoteValue(n);
    assert.ok(finalPool <= 3 * firstRound, `${n} players: final ${finalPool} vs first round ${firstRound}`);
    assert.ok(quip.finalVoteValue(n) <= quip.POINTS_PER_VOTE * 3, 'never more than ×3 a vote');
    assert.ok(quip.finalVoteValue(n) >= quip.POINTS_PER_VOTE, 'a vote is always worth something');
  }
  assert.deepEqual([3, 4, 5, 8].map((n) => quip.finalVoteValue(n)), [500, 1000, 1500, 1500]);
});
