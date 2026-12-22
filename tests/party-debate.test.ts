import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let dd: typeof import('../lib/party/games/debate-duel');
let words: typeof import('../lib/party/debate-words');
let progress: typeof import('../lib/party/progress');
let views: typeof import('../components/party/DebateDuelViews');
let stream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  dd = await import('../lib/party/games/debate-duel');
  words = await import('../lib/party/debate-words');
  progress = await import('../lib/party/progress');
  views = await import('../components/party/DebateDuelViews');
  stream = await import('../lib/party/player-stream');
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => dd.debateDuelLogic.processAction(state, pid, action);
const host = (state: GameState, type: string) => act(state, 'host', { type });
const leave = async (state: GameState, pid: string) => { markLeft(state, pid); await dd.debateDuelLogic.onPlayerLeft(state, pid); };

/** A game with everyone's hot take in, at the first debate's intro. */
async function started(count: number): Promise<GameState> {
  const state = makeState('debate-duel', count);
  await dd.debateDuelLogic.onStart(state);
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_TOPIC', text: `${pid} says socks need pockets` });
  assert.equal(state.phase, 'UP_NEXT');
  return state;
}

const current = (state: GameState) => state.gameData.matchups[state.gameData.current];
const watchers = (state: GameState) => state.playerOrder.filter((pid) => !state.players[pid].left && !current(state).debaters.includes(pid));

/** Host-skip through speeches to the verdict (no switch). */
async function toVerdict(state: GameState) {
  for (const t of ['START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH', 'FORCE_SWITCH', 'NEXT_SPEECH', 'START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH']) await host(state, t);
  assert.equal(state.phase, 'VERDICT');
}

test('a player who leaves is swapped out of later debates for someone seated', async () => {
  const state = await started(6);
  const later = state.gameData.matchups[2];
  const gone = later.debaters[0];
  await leave(state, gone);
  const fixed = state.gameData.matchups[2];
  assert.equal(state.gameData.matchups.length, 3);
  assert.ok(!fixed.debaters.includes(gone), 'the leaver is no longer scheduled');
  assert.ok(fixed.debaters.every((pid: string) => !state.players[pid].left));
  assert.notEqual(fixed.debaters[0], fixed.debaters[1]);
});

test('a debater who leaves before saying anything is replaced; one who leaves mid-speech ends it and is skipped', async () => {
  const state = await started(4);
  const [pro] = current(state).debaters;
  await leave(state, pro);
  assert.equal(state.phase, 'UP_NEXT');
  assert.equal(state.hostData.stage, 0);
  assert.ok(!state.players[current(state).debaters[0]].left, 'a seated player steps in as Pro');
  assert.equal(state.hostData.speakerId, current(state).debaters[0]);

  // Pro talks, then Con leaves halfway through their speech.
  const [, con] = current(state).debaters;
  await host(state, 'START_PITCH');
  await host(state, 'END_PITCH');
  await host(state, 'START_PITCH');
  assert.equal(state.hostData.speakerId, con);
  await leave(state, con);
  assert.equal(state.phase, 'SWITCH', 'their speech ended');
  await host(state, 'FORCE_SWITCH');
  await host(state, 'NEXT_SPEECH');
  await host(state, 'START_PITCH');
  await host(state, 'END_PITCH');
  assert.equal(state.phase, 'VERDICT', 'Con’s second speech is skipped');
});

test('with an odd number of players, a second debate in the same round counts half', async () => {
  const state = await started(3);
  const [first, second] = state.gameData.matchups;
  const repeat = second.debaters.find((pid: string) => first.debaters.includes(pid));
  assert.ok(repeat, 'one player debates twice');
  // Debate one, then debate two: the one watcher backs the repeat debater.
  await toVerdict(state);
  await host(state, 'FORCE_TALLY');
  await host(state, 'NEXT_MATCHUP');
  const side = current(state).debaters.indexOf(repeat);
  const before = state.players[repeat].score;
  const other = current(state).debaters[1 - side];
  const otherBefore = state.players[other].score;
  await toVerdict(state);
  const [fan] = watchers(state);
  await act(state, fan, { type: 'SUBMIT_VOTE', side });
  assert.equal(state.phase, 'VERDICT_RESULTS');
  assert.equal(state.players[repeat].score - before, dd.VOTE_POINTS / 2);
  assert.equal(state.hostData.halved[side], true);
  assert.equal(state.hostData.halved[1 - side], false);
  assert.equal(state.players[other].score, otherBefore, 'the first-time debater isn’t halved (and got no votes)');
});

test('too few hot takes: the house tops up, and no topic repeats within a round', async () => {
  const none = makeState('debate-duel', 4);
  await dd.debateDuelLogic.onStart(none);
  await host(none, 'FORCE_MATCHUPS');
  assert.equal(none.phase, 'UP_NEXT', 'nobody writing doesn’t restart the topic phase forever');
  assert.equal(none.hostData.house, true);
  const texts = (s: GameState) => s.gameData.matchups.map((m: any) => m.original.join(' '));
  assert.equal(new Set(texts(none)).size, 2);

  const one = makeState('debate-duel', 6);
  await dd.debateDuelLogic.onStart(one);
  await act(one, 'p0', { type: 'SUBMIT_TOPIC', text: 'Naps should be mandatory' });
  await host(one, 'FORCE_MATCHUPS');
  assert.equal(new Set(texts(one)).size, 3, 'three debates, three different topics');
  assert.ok(texts(one).includes('Naps should be mandatory'));
});

test('the crowd floor gives every person their own spot', () => {
  for (const group of ['pro', 'con', 'mid'] as const) {
    const spots = Array.from({ length: 7 }, (_, i) => words.floorSpot(group, i));
    for (let a = 0; a < spots.length; a++) {
      for (let b = a + 1; b < spots.length; b++) {
        const apart = Math.abs(spots[a].left - spots[b].left) >= 6 || Math.abs(spots[a].top - spots[b].top) >= 30;
        assert.ok(apart, `${group} ${a} and ${b} overlap: ${JSON.stringify([spots[a], spots[b]])}`);
      }
    }
    for (const s of spots) assert.ok(s.top + 27 <= 100, 'stays on the floor');
    const zone = group === 'pro' ? [0, 40] : group === 'con' ? [60, 100] : [40, 60];
    for (const s of spots) assert.ok(s.left > zone[0] && s.left < zone[1], `${group} stays in its zone`);
  }
});

test('your switch edit is shown back to you and can be changed; the verdict carries no stray typed lines', async () => {
  const state = await started(4);
  for (const t of ['START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH']) await host(state, t);
  assert.equal(state.phase, 'SWITCH');
  const ws: string[] = state.hostData.words;
  const socks = ws.indexOf('socks');
  await act(state, 'p0', { type: 'SUBMIT_SWITCH', index: socks, word: 'hats' });
  assert.match(state.playerData.p0.proposal.text, /hats need pockets/);
  await act(state, 'p0', { type: 'SUBMIT_SWITCH', index: socks, word: 'cats' });
  assert.match(state.playerData.p0.proposal.text, /cats need pockets/, 'sending again replaces it');
  for (const pid of ['p1', 'p2', 'p3']) await act(state, pid, { type: 'SUBMIT_SWITCH', pass: true });
  assert.equal(state.hostData.switch.to, 'cats');
  for (const t of ['NEXT_SPEECH', 'START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH']) await host(state, t);
  assert.equal(state.phase, 'VERDICT');
  assert.equal(state.hostData.typed, undefined);
});

test('spectators who back the winner score, and debaters score for converts made during their speech', async () => {
  const state = await started(4);
  const [fanA, fanB] = watchers(state);
  await act(state, fanA, { type: 'SUBMIT_SIDE', side: 1 });
  await act(state, fanB, { type: 'SUBMIT_SIDE', side: 1 });
  await host(state, 'START_PITCH'); // Pro speaks and wins fanA over
  await act(state, fanA, { type: 'SUBMIT_SIDE', side: 0 });
  await host(state, 'END_PITCH');
  await host(state, 'START_PITCH'); // Con speaks: fanB was already Con, so no convert
  await host(state, 'END_PITCH');
  await host(state, 'FORCE_SWITCH');
  await host(state, 'NEXT_SPEECH');
  for (const t of ['START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH']) await host(state, t);
  await act(state, fanA, { type: 'SUBMIT_VOTE', side: 0 });
  await act(state, fanB, { type: 'SUBMIT_VOTE', side: 0 });
  assert.equal(state.phase, 'VERDICT_RESULTS');
  const [pro] = current(state).debaters;
  assert.deepEqual(state.hostData.converts, [1, 0]);
  assert.equal(state.players[pro].score, 2 * dd.VOTE_POINTS + dd.MIC_DROP_BONUS + dd.CONVERT_POINTS);
  assert.equal(state.players[fanA].score, dd.WINNING_SIDE_POINTS);
  assert.equal(state.players[fanB].score, dd.WINNING_SIDE_POINTS);
  assert.deepEqual(state.hostData.crowdBonus.ids.sort(), [fanA, fanB].sort());
});

test('the room votes between three edits; nobody votes for their own, and the most votes wins', async () => {
  const state = await started(5);
  for (const t of ['START_PITCH', 'END_PITCH', 'START_PITCH', 'END_PITCH']) await host(state, t);
  const socks = (state.hostData.words as string[]).indexOf('socks');
  for (const [pid, w] of [['p0', 'hats'], ['p1', 'cats'], ['p2', 'boats'], ['p3', 'goats']]) await act(state, pid, { type: 'SUBMIT_SWITCH', index: socks, word: w });
  await act(state, 'p4', { type: 'SUBMIT_SWITCH', pass: true });
  assert.equal(state.phase, 'SWITCH_VOTE');
  const choices = state.gameData.switchChoices;
  assert.equal(choices.length, 3);
  assert.equal(JSON.stringify(state.hostData.choices).includes('Player'), false, 'no names on the TV until the reveal');
  const target = 0;
  const author = choices[target].by;
  await act(state, author, { type: 'SUBMIT_SWITCH_VOTE', choice: target });
  assert.equal(state.gameData.switchVotes[author], undefined, 'no voting for your own edit');
  assert.equal(progress.isPlayerDone(state, 'p4'), false);
  for (const pid of state.playerOrder.filter((p) => p !== author)) {
    await act(state, pid, { type: 'SUBMIT_SWITCH_VOTE', choice: target });
  }
  assert.equal(state.phase, 'SWITCH_VOTE', 'still waiting on the author, who can vote for another edit');
  await act(state, author, { type: 'SUBMIT_SWITCH_VOTE', choice: 1 });
  assert.equal(state.phase, 'SWITCH_REVEAL');
  assert.equal(state.hostData.switch.by, author);
  assert.equal(state.players[author].score, dd.SWITCH_POINTS);
  const chosen = state.hostData.options.find((o: any) => o.chosen);
  assert.equal(chosen.votes, 4);
});

// ── Three at least ───────────────────────────────────────────────────────────

const phoneOf = (state: GameState, pid: string) => {
  const pay = stream.buildPlayerPayload(state, pid);
  return renderToStaticMarkup(createElement(views.DebateDuelPhone, { phase: state.phase, pd: pay.data, hd: pay.publicData, players: state.players as any, meId: pid, secondsLeft: 9, sendAction: async () => true }));
};
const tvOf = (state: GameState) => renderToStaticMarkup(createElement(views.DebateDuelHost, { state: state as any, secondsLeft: 9, pct: 50 }));

test('a debate needs three players: two can’t start one, and the catalog says so', async () => {
  const state = makeState('debate-duel', 2);
  await dd.debateDuelLogic.onStart(state);
  assert.equal(state.phase, 'LOBBY');
  const { GAME_CATALOG } = await import('../lib/party/catalog');
  assert.equal(GAME_CATALOG.find((g) => g.id === 'debate-duel')?.minPlayers, 3);
  await started(3);
});

test('down to two before a debate begins: the game says why it’s stopping, then shows the results', async () => {
  const writing = makeState('debate-duel', 3);
  await dd.debateDuelLogic.onStart(writing);
  await leave(writing, 'p1');
  const intro = await started(3);
  await leave(intro, current(intro).debaters[0]);
  const between = await started(3);
  await toVerdict(between);
  await host(between, 'FORCE_TALLY');
  await leave(between, 'p2');
  assert.equal(between.phase, 'VERDICT_RESULTS', 'the result on screen stays up');
  await host(between, 'NEXT_MATCHUP');

  for (const state of [writing, intro, between]) {
    assert.equal(state.phase, 'TOO_FEW');
    assert.equal(state.hostData.autoAdvanceAction, 'SHOW_FINAL');
    assert.ok(state.hostData.autoAdvanceAt > Date.now());
    assert.match(tvOf(state), /Only two players are left/);
    for (const pid of state.playerOrder.filter((p) => !state.players[p].left)) assert.match(phoneOf(state, pid), /A debate needs three/);
    await act(state, 'p0', { type: 'SHOW_FINAL' });
    assert.equal(state.phase, 'TOO_FEW', 'only the host moves it on');
    await host(state, 'SHOW_FINAL');
    assert.equal(state.phase, 'FINAL_RESULTS');
  }
});

test('down to two mid-debate: they finish it, told it’s the last; down to one, it stops', async () => {
  const state = await started(3);
  await host(state, 'START_PITCH');
  const [watcher] = watchers(state);
  await leave(state, watcher);
  assert.equal(state.phase, 'PITCH');
  assert.match(tvOf(state), /this is the last debate/);
  for (const pid of current(state).debaters) assert.match(phoneOf(state, pid), /this is the last debate/);
  await leave(state, current(state).debaters[1]);
  assert.equal(state.phase, 'TOO_FEW');
  assert.match(tvOf(state), /Everyone else has left/);
});

test('three left at the very last debate go straight to the results as usual', async () => {
  const state = await started(4);
  for (let i = 0; i < 2; i++) { await toVerdict(state); await host(state, 'FORCE_TALLY'); if (i) { await leave(state, 'p0'); await leave(state, 'p1'); } await host(state, 'NEXT_MATCHUP'); }
  assert.equal(state.phase, 'FINAL_RESULTS', 'nothing was cut short, so nothing needs explaining');
});
