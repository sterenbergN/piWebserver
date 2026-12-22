import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

// Bracket Battles' rules: a knockout of players, a fresh answer every round, backing for whoever isn't
// writing, a best-of-three final. The draw and the sides are random, so tests read the room's state
// rather than expect particular players in particular places.

let bracket: typeof import('../lib/party/games/bracket-battles');
let prompts: typeof import('../lib/party/prompts');
let audience: typeof import('../lib/party/audience');
let progress: typeof import('../lib/party/progress');

test.before(async () => {
  await useTempDataDir();
  bracket = await import('../lib/party/games/bracket-battles');
  prompts = await import('../lib/party/prompts');
  audience = await import('../lib/party/audience');
  progress = await import('../lib/party/progress');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], theFaker: ['x'], bracketBattles: Array.from({ length: 40 }, (_, i) => `prompt ${i}`),
  }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bracket.bracketBattlesLogic.processAction(state, pid, action);
const skip = (state: GameState) => act(state, 'host', { type: state.hostData.autoAdvanceAction });
const leave = async (state: GameState, pid: string) => { markLeft(state, pid); await bracket.bracketBattlesLogic.onPlayerLeft(state, pid); };
const inPhase = (state: GameState, phase: string) => state.playerOrder.filter((pid) => state.playerData[pid]?.phase === phase && !state.players[pid].left);
const current = (state: GameState) => state.gameData.bracket[state.gameData.currentMatchId];
const roundOf = (state: GameState) => bracket.roundMatches(state.gameData.bracketSize, state.gameData.round).map((id) => state.gameData.bracket[id]);

async function start(count: number) {
  const state = makeState('bracket-battles', count);
  await bracket.bracketBattlesLogic.onStart(state);
  return state;
}

/** Every writer but `silent` answers everything they owe. */
async function write(state: GameState, silent: string[] = []) {
  for (const pid of inPhase(state, 'PROMPTING')) {
    if (silent.includes(pid)) continue;
    const { total } = state.playerData[pid];
    for (let i = 0; i < total; i++) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `${pid} r${state.gameData.round} g${i}`, index: i });
  }
}

/** Everyone who isn't writing backs `choose(match)` in every match. */
async function back(state: GameState, choose: (m: any, pid: string) => string = (m) => m.p1) {
  for (const pid of inPhase(state, 'BACKING')) {
    for (const m of state.playerData[pid].matches) await act(state, pid, { type: 'SUBMIT_PREDICTION', matchId: m.id, pick: choose(m, pid) });
  }
}

const vote = async (state: GameState, slotOf: (i: number) => string) => {
  for (const [i, pid] of inPhase(state, 'MATCHUP').entries()) await act(state, pid, { type: 'SUBMIT_VOTE', slot: slotOf(i) });
};
const slotFor = (state: GameState, pid: string) => (state.gameData.slots[0] === pid ? 'a' : 'b');

/** Play on, everybody voting for `favourite` when they're up (else side a), until `until` is true. */
async function play(state: GameState, until: (s: GameState) => boolean, favourite?: string) {
  for (let guard = 0; guard < 400 && !until(state) && state.phase !== 'FINAL_RESULTS'; guard++) {
    if (state.phase === 'PROMPTING') { await write(state); await back(state); if (state.phase === 'PROMPTING') await skip(state); }
    else if (state.phase === 'MATCHUP') { const s = favourite && state.gameData.slots.includes(favourite) ? slotFor(state, favourite) : 'a'; await vote(state, () => s); if (state.phase === 'MATCHUP') await skip(state); }
    else await skip(state);
  }
  assert.ok(until(state), `never got there (${state.phase})`);
}

// ─── The draw ──────────────────────────────────────────────────────────────────

test('the bracket holds players, sized to the room, with byes spread out and no bots', () => {
  for (let n = 3; n <= 16; n++) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const tree = bracket.drawBracket(ids);
    const size = tree.length + 1;
    const first = tree.slice(0, size / 2);
    assert.equal(size, bracket.bracketSizeFor(n));
    assert.deepEqual(first.flatMap((m) => [m.p1, m.p2]).filter(Boolean).sort(), [...ids].sort(), `${n}: everyone is in once`);
    const real = first.filter((m) => !m.bye);
    assert.equal(real.length, n - size / 2);
    for (const m of first.filter((x) => x.bye)) {
      const next = tree[Math.floor(m.id / 2) + size / 2];
      assert.equal(m.id % 2 ? next.p2 : next.p1, m.p1, 'a bye is already in the next round');
    }
    // Real matches are dealt to the two halves evenly, so neither side of the TV's tree is all byes.
    const left = real.filter((m) => m.id < size / 4).length;
    assert.ok(Math.abs(left - (real.length - left)) <= 1, `${n}: ${left} of ${real.length} on the left`);
  }
});

test('the game opens on the draw, and each pair in a round gets the same prompt', async () => {
  const state = await start(8);
  assert.equal(state.phase, 'BRACKET');
  assert.equal(state.hostData.stage, 'draw');
  assert.equal(state.hostData.timerStart, undefined, 'no countdown ticking over the tree');
  await skip(state);
  assert.equal(state.phase, 'PROMPTING');
  assert.equal(state.hostData.timerDuration, 60);
  assert.equal(inPhase(state, 'PROMPTING').length, 8, 'all matches write at once');
  for (const m of roundOf(state)) {
    assert.equal(state.playerData[m.p1].prompt, state.playerData[m.p2].prompt);
    assert.equal(state.playerData[m.p1].rival, m.p2);
  }
  assert.equal(new Set(roundOf(state).map((m) => state.playerData[m.p1].prompt)).size, 4, 'a different prompt per match');
  assert.ok(!JSON.stringify(state.hostData).includes(state.playerData.p0.prompt), 'the TV keeps the prompts for the stage');
});

test('round names and points follow the bracket, and a round of mostly byes is a play-in', async () => {
  assert.equal(bracket.roundLabel(4, 0), 'Semi-Finals');
  assert.equal(bracket.roundLabel(8, 3), 'Quarter-Finals');
  assert.equal(bracket.roundLabel(16, 0), 'Round of 16');
  assert.equal(bracket.roundLabel(16, 12), 'Semi-Finals');
  assert.equal(bracket.roundLabel(16, 14), '🏆 The Final');
  assert.deepEqual([0, 4, 6].map((i) => bracket.matchPoints(8, i)), [500, 750, 750]);
  assert.equal((await start(9)).hostData.roundName, 'Play-in');
  assert.equal((await start(16)).hostData.roundName, 'Round of 16');
});

// ─── The knockout ──────────────────────────────────────────────────────────────

// One answer used to be written once and judged up to four times.
test('winners write a fresh answer to a new prompt next round; losers are out and back instead', async () => {
  const state = await start(4);
  await skip(state);
  const firstPrompts = state.playerOrder.map((pid) => state.playerData[pid].prompt);
  await play(state, (s) => s.phase === 'BRACKET');
  const winners = [0, 1].map((id) => state.gameData.bracket[id].winner);
  assert.deepEqual([state.gameData.bracket[2].p1, state.gameData.bracket[2].p2], winners);
  assert.deepEqual(state.hostData.fresh, [0, 1], 'the TV walks the winners on');
  for (const pid of state.playerOrder) assert.equal(state.playerData[pid].status, winners.includes(pid) ? 'playing' : 'out');
  await skip(state);
  assert.equal(state.hostData.isFinal, true);
  assert.deepEqual(inPhase(state, 'PROMPTING').sort(), [...winners].sort());
  assert.ok(!firstPrompts.includes(state.playerData[winners[0]].prompt), 'a new prompt');
  assert.equal(inPhase(state, 'BACKING').length, 2);
});

test('nobody can tell whose answer is whose until the match is decided', async () => {
  const state = await start(6);
  await skip(state);
  await write(state);
  await back(state);
  assert.equal(state.phase, 'MATCHUP');
  const views = [state.hostData, ...inPhase(state, 'MATCHUP').map((pid) => state.playerData[pid])];
  for (const view of views) {
    assert.deepEqual(view.answers.map((a: object) => Object.keys(a).sort()), [['answer', 'slot'], ['answer', 'slot']]);
    assert.deepEqual(view.players, [current(state).p1, current(state).p2], 'in bracket order, whichever side their answer is on');
    assert.equal(view.slots, undefined);
  }
  assert.deepEqual(state.audienceVote?.choices.map((c) => c.id), ['a', 'b']);

  const voter = inPhase(state, 'MATCHUP')[0];
  await act(state, voter, { type: 'SUBMIT_VOTE', slot: current(state).p1 });
  assert.equal(state.gameData.votes[voter], undefined, 'a vote names a side, not a player');
  await act(state, current(state).p1, { type: 'SUBMIT_VOTE', slot: 'a' });
  assert.equal(state.gameData.votes[current(state).p1], undefined, 'nobody votes on their own match');
  await act(state, voter, { type: 'SUBMIT_VOTE', slot: 'b' });
  assert.equal(state.playerData[voter].voted, 'b', 'a refreshed phone still shows the vote as cast');

  await vote(state, () => 'b');
  assert.equal(state.phase, 'MATCH_RESULT');
  assert.equal(state.hostData.winnerAuthor, state.gameData.slots[1]);
  assert.deepEqual(state.hostData.answers.map((a: any) => a.author), state.gameData.slots);
});

test('sides are random, so the bracket’s order says nothing about who wrote what', async () => {
  const original = Math.random;
  try {
    const sideOfP1 = async (r: number) => {
      const state = await start(4);
      await skip(state);
      Math.random = () => r;
      await write(state);
      Math.random = original;
      return state.gameData.slots.indexOf(current(state).p1);
    };
    assert.notEqual(await sideOfP1(0), await sideOfP1(0.99));
  } finally {
    Math.random = original;
  }
});

test('someone who doesn’t answer forfeits; the other still gets their answer shown, and the points', async () => {
  const state = await start(4);
  await skip(state);
  const [m] = roundOf(state);
  await write(state, [m.p1]);
  assert.equal(state.phase, 'PROMPTING', 'still waiting for them');
  await skip(state);
  assert.equal(state.phase, 'MATCH_RESULT', 'nothing to vote on');
  assert.equal(state.hostData.decidedBy, 'forfeit');
  assert.equal(state.hostData.winnerAuthor, m.p2);
  assert.ok(state.hostData.winner.answer);
  assert.equal(state.hostData.loser.answer, null);
  assert.equal(state.players[m.p2].score, 750);
  assert.equal(state.players[m.p1].score, 0);
});

test('if neither answers, a coin decides on screen and nobody scores for it', async () => {
  const state = await start(4);
  await skip(state);
  const [m] = roundOf(state);
  await write(state, [m.p1, m.p2]);
  await skip(state);
  assert.equal(state.phase, 'MATCH_RESULT');
  assert.equal(state.hostData.decidedBy, 'empty');
  assert.ok([m.p1, m.p2].includes(state.hostData.winnerAuthor));
  assert.equal(state.players[m.p1].score + state.players[m.p2].score, 0);
});

test('a double-tapped answer can’t fill the next prompt too, and a late one is ignored', async () => {
  const state = await start(4);
  await play(state, (s) => s.phase === 'PROMPTING' && s.hostData.isFinal);
  const [pid] = inPhase(state, 'PROMPTING');
  assert.equal(state.playerData[pid].total, 3);
  await act(state, pid, { type: 'SUBMIT_ANSWER', answer: 'one', index: 0 });
  await act(state, pid, { type: 'SUBMIT_ANSWER', answer: 'one', index: 0 });
  assert.equal(state.playerData[pid].index, 1);
  assert.equal(progress.isPlayerDone(state, pid), false, 'two still to write');
  await act(state, pid, { type: 'SUBMIT_ANSWER', answer: '   ', index: 1 });
  assert.equal(state.playerData[pid].index, 1, 'blank isn’t an answer');
  for (const i of [1, 2, 3]) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `x${i}`, index: i });
  assert.equal(state.playerData[pid].phase, 'WAITING');
  assert.equal(state.playerData[pid].written.length, 3);
  assert.equal(progress.isPlayerDone(state, pid), true);
});

// ─── Ties ──────────────────────────────────────────────────────────────────────

test('a real tie goes to a mash, with tap totals batched from phones', async () => {
  const state = await start(4);
  await skip(state);
  await write(state);
  await vote(state, (i) => (i ? 'b' : 'a'));
  assert.equal(state.phase, 'TIEBREAKER');
  assert.ok(state.hostData.prompt);
  const [v1, v2] = inPhase(state, 'TIEBREAKER');
  assert.equal(state.playerData[v1].mySide, 'a');
  await act(state, v1, { type: 'SUBMIT_TIEBREAKER', taps: 12 });
  await act(state, v1, { type: 'SUBMIT_TIEBREAKER', taps: 5 });
  assert.equal(state.gameData.tiebreakerTaps[v1], 12, 'a late, smaller total never lowers the count');
  await act(state, v2, { type: 'SUBMIT_TIEBREAKER', taps: 99999 });
  assert.equal(state.gameData.tiebreakerTaps[v2], bracket.MAX_TIEBREAK_TAPS);
  await skip(state);
  assert.equal(state.hostData.winnerAuthor, state.gameData.slots[1]);
  assert.equal(state.hostData.decidedBy, 'mash');
});

// Only players can mash, so a tie made by the audience's vote always went to the side with player voters.
test('a tie only the audience made is settled by the audience, not a one-sided mash', async () => {
  const state = await start(3);
  await skip(state);
  await write(state);
  await back(state);
  state.audience = { A1: { id: 'A1', name: 'Fan', connected: true, score: 0 }, A2: { id: 'A2', name: 'Fan 2', connected: true, score: 0 } };
  assert.ok(audience.recordAudienceVote(state, 'A1', 'b'));
  assert.ok(audience.recordAudienceVote(state, 'A2', 'b'));
  await vote(state, () => 'a');
  assert.equal(state.phase, 'MATCH_RESULT', 'no button-mash');
  assert.equal(state.hostData.decidedBy, 'audience');
  assert.equal(state.hostData.winner.slot, 'b');
});

// ─── Backing ───────────────────────────────────────────────────────────────────

test('a player on a bye knows they’re through and who’s next, and backs a winner meanwhile', async () => {
  const state = await start(3);
  const bye = state.gameData.bracket.find((m: any) => m.bye).p1;
  assert.equal(state.playerData[bye].status, 'bye');
  await skip(state);
  const pd = state.playerData[bye];
  assert.equal(pd.phase, 'BACKING');
  assert.equal(pd.status, 'bye');
  assert.match(pd.nextRound, /Final/);
  const [live] = pd.matches;
  assert.deepEqual([...pd.nextRivals].sort(), [live.p1, live.p2].sort());
  assert.ok(live.prompt, 'the prompt helps them judge');
  assert.equal(progress.isPlayerDone(state, bye), false);

  await act(state, bye, { type: 'SUBMIT_PREDICTION', matchId: live.id, pick: bye });
  assert.equal(state.gameData.picks[live.id]?.[bye], undefined, 'only the two in the match');
  await act(state, live.p1, { type: 'SUBMIT_PREDICTION', matchId: live.id, pick: live.p1 });
  assert.equal(state.gameData.picks[live.id]?.[live.p1], undefined, 'writers don’t back');
  await act(state, bye, { type: 'SUBMIT_PREDICTION', matchId: live.id, pick: live.p1 });
  await act(state, bye, { type: 'SUBMIT_PREDICTION', matchId: live.id, pick: live.p2 });
  assert.equal(state.gameData.picks[live.id][bye], live.p2, 'changeable while they write');
  assert.equal(progress.isPlayerDone(state, bye), true);
  assert.ok(!JSON.stringify(state.hostData).includes('picks'), 'the TV shows who has picked, not whom');

  await write(state);
  await vote(state, () => slotFor(state, live.p2));
  assert.deepEqual(state.hostData.backing, { right: [bye], wrong: [], underdog: false, points: 300 });
  assert.equal(state.players[bye].score, 300);
  assert.deepEqual(state.playerData[bye].myPick, { player: live.p2, won: true, points: 300 });
});

test('a pick hardly anyone else made pays the underdog bonus; a popular one doesn’t', async () => {
  for (const loneWolfRight of [true, false]) {
    const state = await start(6); // two real matches, two byes
    await play(state, (s) => s.phase === 'PROMPTING' && s.hostData.isFinal);
    const backers = inPhase(state, 'BACKING');
    assert.equal(backers.length, 4);
    const [m] = state.playerData[backers[0]].matches;
    const before = Object.fromEntries(backers.map((pid) => [pid, state.players[pid].score]));
    await back(state, (_, pid) => (pid === backers[0] ? m.p1 : m.p2));
    await play(state, (s) => s.phase === 'MATCH_RESULT' && s.hostData.matchOver, loneWolfRight ? m.p1 : m.p2);
    const gain = (pid: string) => state.players[pid].score - before[pid];
    assert.equal(state.hostData.backing.underdog, loneWolfRight);
    assert.deepEqual(backers.map(gain), loneWolfRight ? [500, 0, 0, 0] : [0, 300, 300, 300]);
  }
});

test('the round waits for every writer and every backer who’s still here', async () => {
  const state = await start(3);
  await skip(state);
  const [bye] = inPhase(state, 'BACKING');
  await write(state);
  assert.equal(state.phase, 'PROMPTING', 'the backer hasn’t picked');
  await back(state);
  assert.equal(state.phase, 'MATCHUP');
  assert.equal(progress.isPlayerDone(state, bye), false, 'now they owe a vote');
});

// ─── The final ─────────────────────────────────────────────────────────────────

test('the final is best of three: two games win it, and one game each goes to a decider', async () => {
  const sweep = await start(4);
  await play(sweep, (s) => s.phase === 'MATCHUP' && s.hostData.isFinal);
  const star = current(sweep).p1;
  await play(sweep, (s) => s.phase === 'MATCH_RESULT' && s.hostData.matchOver && s.hostData.isFinal, star);
  assert.equal(sweep.hostData.game, 2);
  assert.deepEqual(sweep.hostData.wins, [2, 0]);

  const state = await start(4);
  await play(state, (s) => s.phase === 'MATCHUP' && s.hostData.isFinal);
  const { p1, p2 } = current(state);
  const seen: string[] = [];
  for (const [i, winner] of [p1, p2, p1].entries()) {
    assert.equal(state.phase, 'MATCHUP');
    assert.equal(state.hostData.game, i + 1);
    seen.push(state.hostData.prompt);
    const before = state.players[winner].score;
    await vote(state, () => slotFor(state, winner));
    assert.equal(state.hostData.winnerAuthor, winner);
    assert.equal(state.players[winner].score - before, 750 + 200);
    assert.equal(state.hostData.matchOver, i === 2);
    assert.equal(state.hostData.backing === null, i !== 2, 'backers are paid once the final is over');
    await skip(state);
  }
  assert.equal(new Set(seen).size, 3, 'three prompts');
  assert.ok(['ROBBED', 'CHAMPION'].includes(state.phase));
  assert.equal(current(state).winner, p1);
});

test('the best answer that lost gets its moment before the crown, never the champion’s own', () => {
  const game = (over: object) => ({ matchId: 0, prompt: 'p', winner: 'w', loser: 'l', winnerAnswer: 'W', loserAnswer: 'L', winVotes: 3, loseVotes: 1, ...over });
  const log = [
    game({ loser: 'x' }),
    game({ loser: 'champ', loseVotes: 3 }),
    game({ loser: 'y', winVotes: 4, loseVotes: 3 }),
    game({ loser: 'none', loserAnswer: null, loseVotes: 0 }),
  ];
  assert.equal(bracket.bestLoser(log, (pid) => pid !== 'champ')?.loser, 'y');
  assert.equal(bracket.bestLoser([game({ loseVotes: 0 })], () => true), null, 'a whitewash isn’t a robbery');
});

test('robbed, then crowned, then the final scores; the crown pays the champion', async () => {
  const state = await start(6);
  await play(state, (s) => s.phase === 'PROMPTING');
  await write(state);
  await back(state);
  await vote(state, (i) => (i === 0 ? 'b' : 'a')); // three to one: somebody lost with a vote
  await play(state, (s) => s.phase === 'ROBBED');
  const { author, points } = state.hostData;
  assert.equal(points, 250);
  assert.equal(state.gameData.stats.robbed[author], 1);
  assert.equal(state.playerData[author].mine, true);
  const champion = state.gameData.bracket[state.gameData.bracketSize - 2].winner;
  assert.notEqual(author, champion);
  const before = state.players[champion].score;
  await skip(state);
  assert.equal(state.phase, 'CHAMPION');
  assert.equal(state.hostData.championAuthor, champion);
  assert.equal(state.players[champion].score - before, bracket.CROWN_POINTS);
  assert.ok(state.hostData.road.length >= 2, 'the answers that got them there');
  assert.equal(state.playerData[champion].isChampion, true);
  await skip(state);
  assert.equal(state.phase, 'FINAL_RESULTS');
});

// ─── Leavers ───────────────────────────────────────────────────────────────────

test('leaving before the round starts gives the opponent a walkover, and something to do', async () => {
  const state = await start(8);
  const [m] = roundOf(state);
  await leave(state, m.p1);
  assert.equal(state.phase, 'BRACKET');
  await skip(state);
  assert.equal(m.winner, m.p2);
  assert.equal(m.walkover, true);
  assert.equal(state.playerData[m.p2].phase, 'BACKING');
  assert.equal(state.playerData[m.p2].status, 'bye');
  assert.equal(state.hostData.matches.length, 3);
});

test('leaving while writing: the round stops waiting for them, and their opponent walks over on screen', async () => {
  const state = await start(4);
  await skip(state);
  const [m] = roundOf(state);
  await write(state, [m.p1]);
  await leave(state, m.p1);
  assert.equal(state.phase, 'MATCH_RESULT');
  assert.equal(state.hostData.decidedBy, 'walkover');
  assert.equal(state.hostData.winnerAuthor, m.p2);
  assert.equal(state.players[m.p2].score, 750, 'they wrote an answer, so it counts');
});

test('leaving while their answer is up ends that match; a voter leaving just isn’t waited for', async () => {
  const state = await start(5); // one play-in match, three byes to vote
  await skip(state);
  await write(state);
  await back(state);
  const voters = inPhase(state, 'MATCHUP');
  await act(state, voters[0], { type: 'SUBMIT_VOTE', slot: 'a' });
  await act(state, voters[1], { type: 'SUBMIT_VOTE', slot: 'a' });
  assert.equal(state.phase, 'MATCHUP');
  await leave(state, voters[2]);
  assert.equal(state.phase, 'MATCH_RESULT');

  const other = await start(4);
  await skip(other);
  await write(other);
  const m = current(other);
  await leave(other, m.p2);
  assert.equal(other.phase, 'MATCH_RESULT');
  assert.equal(other.hostData.decidedBy, 'walkover');
  assert.equal(other.hostData.winnerAuthor, m.p1);
  assert.equal(other.audienceVote, null, 'the audience’s poll closes with it');
});

test('a finalist leaving at any point hands over the crown', async () => {
  const reach: ((s: GameState) => boolean)[] = [
    (s) => s.phase === 'BRACKET' && s.hostData.round === 2,
    (s) => s.phase === 'PROMPTING' && s.hostData.isFinal,
    (s) => s.phase === 'MATCHUP' && s.hostData.isFinal,
    (s) => s.phase === 'MATCH_RESULT' && s.hostData.isFinal && !s.hostData.matchOver,
  ];
  for (const until of reach) {
    const state = await start(4);
    await play(state, until);
    const { p1, p2 } = state.gameData.bracket[2];
    await leave(state, p1);
    for (let i = 0; i < 6 && state.phase !== 'CHAMPION'; i++) await skip(state);
    assert.equal(state.phase, 'CHAMPION');
    assert.equal(state.hostData.championAuthor, p2);
  }
});

test('both players of a match leaving can’t stall the bracket', async () => {
  const state = await start(4);
  await skip(state);
  const [m] = roundOf(state);
  await leave(state, m.p1);
  await leave(state, m.p2);
  await play(state, (s) => s.phase === 'CHAMPION');
  assert.ok(![m.p1, m.p2].includes(state.hostData.championAuthor));
});

// ─── The whole thing ───────────────────────────────────────────────────────────

test('every phase has a timer with a Skip and a phone screen for everyone, from 3 players to 16', async () => {
  const minutes: Record<number, number> = {};
  for (const n of [3, 4, 9, 16]) {
    const state = await start(n);
    let seconds = 0;
    for (let guard = 0; state.phase !== 'FINAL_RESULTS'; guard++) {
      assert.ok(guard < 200, 'it ends');
      const left = state.hostData.autoAdvanceAt - Date.now();
      assert.ok(left > 0 && typeof state.hostData.autoAdvanceAction === 'string', `${state.phase} has a timer`);
      for (const pid of state.playerOrder) assert.ok(state.playerData[pid]?.phase, `${state.phase}: ${pid}'s phone`);
      seconds += left / 1000;
      if (state.phase === 'PROMPTING') await write(state, []);
      if (state.phase === 'PROMPTING') await skip(state); // the backers let the clock run out
      else if (state.phase === 'MATCHUP') await vote(state, (i) => (i % 3 ? 'a' : 'b'));
      else await skip(state);
      if (state.phase === 'MATCHUP') assert.ok(inPhase(state, 'MATCHUP').length > 0);
    }
    minutes[n] = seconds / 60;
  }
  assert.ok(minutes[4] >= 4, `4 players: ${minutes[4].toFixed(1)} min`);
  assert.ok(minutes[16] <= 15, `16 players: ${minutes[16].toFixed(1)} min`);
});

test('a room saved mid-game by the old version ends instead of sticking', async () => {
  const state = makeState('bracket-battles', 4);
  state.phase = 'PREDICTION';
  state.gameData = { bracket: [{ id: 0, answer1: { key: 'E0' } }], predictions: {} };
  state.hostData = { autoAdvanceAt: Date.now() + 1000, autoAdvanceAction: 'FORCE_MATCHUP' };
  await skip(state);
  assert.equal(state.phase, 'FINAL_RESULTS');

  const lobby = makeState('bracket-battles', 4);
  await act(lobby, 'p0', { type: 'SUBMIT_ANSWER', answer: 'late' });
  assert.equal(lobby.phase, 'LOBBY', 'a stray answer in the lobby does nothing');
});
