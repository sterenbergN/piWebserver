import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let bracket: typeof import('../lib/party/games/bracket-battles');
let prompts: typeof import('../lib/party/prompts');
let audience: typeof import('../lib/party/audience');

test.before(async () => {
  await useTempDataDir();
  bracket = await import('../lib/party/games/bracket-battles');
  prompts = await import('../lib/party/prompts');
  audience = await import('../lib/party/audience');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], theFaker: ['x'], bracketBattles: Array.from({ length: 20 }, (_, i) => `prompt ${i}`),
  }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bracket.bracketBattlesLogic.processAction(state, pid, action);
const authorOf = (state: GameState, entry: { key: string } | null) => (entry ? state.gameData.authors[entry.key] : undefined);
const currentMatch = (state: GameState) => state.gameData.bracket[state.gameData.currentMatchId];
const matchAuthors = (state: GameState) => [authorOf(state, currentMatch(state).answer1), authorOf(state, currentMatch(state).answer2)];

async function startWithAnswers(count: number) {
  const state = makeState('bracket-battles', count);
  await bracket.bracketBattlesLogic.onStart(state);
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `answer by ${pid}` });
  return state;
}

/** Every voter picks slot a until the bracket reaches its champion. */
async function playToChampion(state: GameState) {
  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  for (let guard = 0; guard < 40 && state.phase !== 'CHAMPION' && state.phase !== 'FINAL_RESULTS'; guard++) {
    if (state.phase === 'MATCHUP') {
      const authors = matchAuthors(state);
      for (const pid of state.playerOrder) if (!authors.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
    } else if (state.phase === 'MATCH_RESULT') {
      await act(state, 'host', { type: 'NEXT_MATCH' });
    } else if (state.phase === 'TIEBREAKER') {
      await act(state, 'host', { type: 'RESOLVE_TIEBREAKER' });
    }
  }
}

// 3 players used to get an 8-slot bracket padded with bot answers, so most matches were bot vs bot.
test('the bracket is sized to the players, with byes and no bot answers', async () => {
  const state = await startWithAnswers(3);
  assert.equal(state.phase, 'PREDICTION');
  assert.equal(state.gameData.bracketSize, 4);
  assert.equal(state.gameData.bracket.length, 3);
  assert.ok(!JSON.stringify(state.gameData.bracket).includes('isBot'));
  const byes = state.gameData.bracket.filter((m: any) => m.bye);
  assert.equal(byes.length, 1, 'one player goes straight through');
  assert.ok(byes[0].resolved);
  const finalMatch = state.gameData.bracket[2];
  assert.ok(finalMatch.answer1 || finalMatch.answer2, 'the bye winner is already waiting in the final');
  assert.equal(bracket.bracketSizeFor(5), 8);
  assert.equal(bracket.bracketSizeFor(9), 16);
});

// Prediction entries and match answers carried each author's player id (and isBot) to every phone.
test('phones, the TV and the audience poll see entry keys and slots, never authors, until a match is decided', async () => {
  const state = await startWithAnswers(4);
  const ids = state.playerOrder.map((p) => `"${p}"`);
  const leaks = (value: unknown) => ids.filter((id) => JSON.stringify(value).includes(id));
  assert.deepEqual(leaks(state.playerData.p0), [], 'prediction entries');
  assert.deepEqual(leaks(state.hostData), [], 'the TV bracket');
  await act(state, 'p0', { type: 'SUBMIT_PREDICTION', key: state.playerData.p0.entries[0].key });
  assert.ok(state.gameData.predictions.p0);

  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  assert.equal(state.phase, 'MATCHUP');
  const voter = state.playerOrder.find((p) => !matchAuthors(state).includes(p))!;
  assert.deepEqual(leaks(state.playerData[voter]), [], 'match answers');
  assert.deepEqual(leaks(state.hostData), [], 'the TV match');
  assert.deepEqual(state.audienceVote?.choices.map((c) => c.id), ['a', 'b']);

  await act(state, voter, { type: 'SUBMIT_VOTE', voteId: authorOf(state, currentMatch(state).answer1) });
  assert.equal(state.gameData.votes[voter], undefined, 'a vote by author id is not accepted');
  await act(state, voter, { type: 'SUBMIT_VOTE', slot: 'b' });
  assert.equal(state.gameData.votes[voter], state.gameData.slots[1]);
  assert.equal(state.playerData[voter].voted, 'b', 'a refreshed phone still shows the vote as cast');
});

// The phone went blank in every WAITING state.
test('waiting phones get their own answer, their pick, and a heads-up when they are on screen', async () => {
  const state = makeState('bracket-battles', 4);
  await bracket.bracketBattlesLogic.onStart(state);
  await act(state, 'p0', { type: 'SUBMIT_ANSWER', answer: 'my zinger' });
  assert.equal(state.playerData.p0.phase, 'WAITING');
  assert.equal(state.playerData.p0.myAnswer, 'my zinger');
  assert.equal(state.playerData.p0.myPrompt, state.gameData.playerPrompts.p0);
  for (const pid of ['p1', 'p2', 'p3']) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `answer by ${pid}` });

  const pick = state.playerData.p1.entries[0];
  await act(state, 'p1', { type: 'SUBMIT_PREDICTION', key: pick.key });
  assert.equal(state.playerData.p1.phase, 'WAITING');
  assert.equal(state.playerData.p1.predicted.answer, pick.answer);

  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  const [author] = matchAuthors(state);
  assert.equal(state.playerData[author!].phase, 'WAITING');
  assert.equal(state.playerData[author!].onScreen, true);
  assert.ok(state.playerData[author!].myAnswer);
});

// hostData.champion and playerData.predictedCorrectly were set but nothing ever showed them.
test('the champion gets its own moment, with who called it, before the final scores', async () => {
  const state = await startWithAnswers(3);
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_PREDICTION', key: state.playerData[pid].entries[0].key });
  await playToChampion(state);
  assert.equal(state.phase, 'CHAMPION');
  const { champion, championAuthor, predictors } = state.hostData;
  assert.ok(champion?.answer && championAuthor);
  assert.equal(state.hostData.autoAdvanceAction, 'FINISH_BRACKET');
  for (const pid of state.playerOrder) {
    const called = state.gameData.predictions[pid] === champion.key;
    assert.equal(state.playerData[pid].phase, 'CHAMPION');
    assert.equal(state.playerData[pid].predictedCorrectly, called);
    assert.equal(predictors.includes(pid), called);
  }
  await act(state, 'host', { type: 'FINISH_BRACKET' });
  assert.equal(state.phase, 'FINAL_RESULTS');
});

// Later rounds showed a new prompt that neither answer was written for.
test('every answer is shown with the prompt it was written for, in every round', async () => {
  const state = await startWithAnswers(4);
  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  for (let guard = 0; guard < 10 && state.gameData.currentMatchId !== 2; guard++) {
    if (state.phase === 'MATCHUP') {
      const authors = matchAuthors(state);
      for (const pid of state.playerOrder) if (!authors.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
    } else if (state.phase === 'TIEBREAKER') await act(state, 'host', { type: 'RESOLVE_TIEBREAKER' });
    else await act(state, 'host', { type: 'NEXT_MATCH' });
  }
  assert.equal(state.phase, 'MATCHUP');
  assert.equal(state.hostData.message, '🏆 The Final');
  const final = currentMatch(state);
  for (const a of state.hostData.answers) {
    const entry = [final.answer1, final.answer2].find((e: any) => e.answer === a.answer);
    assert.equal(a.prompt, state.gameData.playerPrompts[authorOf(state, entry)!]);
  }
});

// Only players can mash, so a tie made by the audience's vote always went to the side with player voters.
test('a tie only the audience made is settled by the audience, not a one-sided mash', async () => {
  const state = await startWithAnswers(3);
  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  const voter = state.playerOrder.find((p) => !matchAuthors(state).includes(p))!;
  state.audience = { A1: { id: 'A1', name: 'Fan', connected: true, score: 0 }, A2: { id: 'A2', name: 'Fan 2', connected: true, score: 0 } };
  assert.ok(audience.recordAudienceVote(state, 'A1', 'b'));
  assert.ok(audience.recordAudienceVote(state, 'A2', 'b'));
  await act(state, voter, { type: 'SUBMIT_VOTE', slot: 'a' });
  assert.equal(state.phase, 'MATCH_RESULT', 'no button-mash');
  assert.equal(state.hostData.decidedBy, 'audience');
  assert.equal(state.hostData.winner.key, state.gameData.slots[1]);
});

test('a real tie goes to a mash, with the prompt on the TV and tap totals batched from phones', async () => {
  const state = await startWithAnswers(4);
  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  const authors = matchAuthors(state);
  const [v1, v2] = state.playerOrder.filter((p) => !authors.includes(p));
  await act(state, v1, { type: 'SUBMIT_VOTE', slot: 'a' });
  await act(state, v2, { type: 'SUBMIT_VOTE', slot: 'b' });
  assert.equal(state.phase, 'TIEBREAKER');
  assert.equal(state.hostData.prompt, currentMatch(state).answer1.prompt, 'round-one partners share a prompt, shown on the TV');
  assert.equal(state.playerData[v1].mySide, 'a');

  await act(state, v1, { type: 'SUBMIT_TIEBREAKER', taps: 12 });
  await act(state, v1, { type: 'SUBMIT_TIEBREAKER', taps: 5 });
  assert.equal(state.gameData.tiebreakerTaps[v1], 12, 'a late, smaller total never lowers the count');
  await act(state, v2, { type: 'SUBMIT_TIEBREAKER', taps: 99999 });
  assert.equal(state.gameData.tiebreakerTaps[v2], bracket.MAX_TIEBREAK_TAPS);
  await act(state, 'host', { type: 'RESOLVE_TIEBREAKER' });
  assert.equal(state.hostData.winner.key, state.gameData.slots[1]);
  assert.equal(state.hostData.decidedBy, 'mash');
});

test('round labels and points follow the bracket size', () => {
  assert.equal(bracket.roundLabel(4, 0), 'Semi-Finals');
  assert.equal(bracket.roundLabel(4, 2), '🏆 The Final');
  assert.equal(bracket.roundLabel(8, 3), 'Quarter-Finals');
  assert.equal(bracket.roundLabel(16, 0), 'Round of 16');
  assert.equal(bracket.roundLabel(16, 8), 'Quarter-Finals');
  assert.equal(bracket.roundLabel(16, 12), 'Semi-Finals');
  assert.equal(bracket.roundLabel(16, 14), '🏆 The Final');
  assert.deepEqual([0, 4, 6].map((i) => bracket.matchPoints(8, i)), [500, 750, 1250]);
});

test('a player leaving drops them from what the phase waits on, and an author leaving gives a walkover', async () => {
  const state = makeState('bracket-battles', 4);
  await bracket.bracketBattlesLogic.onStart(state);
  for (const pid of ['p0', 'p1', 'p2']) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `answer by ${pid}` });
  markLeft(state, 'p3');
  await bracket.bracketBattlesLogic.onPlayerLeft?.(state, 'p3');
  assert.equal(state.phase, 'PREDICTION');
  assert.equal(state.gameData.bracketSize, 4, 'the leaver has no entry: 3 answers');

  for (const pid of ['p0', 'p1']) await act(state, pid, { type: 'SUBMIT_PREDICTION', key: state.playerData[pid].entries[0].key });
  assert.equal(state.phase, 'PREDICTION');
  markLeft(state, 'p2');
  await bracket.bracketBattlesLogic.onPlayerLeft?.(state, 'p2');
  // p2's entry can't play: if it was in the first match the other side walks over.
  assert.ok(['MATCHUP', 'CHAMPION'].includes(state.phase), `moved on (${state.phase})`);
  if ((state.phase as string) === 'MATCHUP') {
    const authors = matchAuthors(state);
    assert.ok(!authors.includes('p2'));
    const leaver = authors[0]!;
    markLeft(state, leaver);
    await bracket.bracketBattlesLogic.onPlayerLeft?.(state, leaver);
    assert.equal(state.phase, 'CHAMPION');
    assert.equal(state.hostData.championAuthor, authors[1]);
  }
});
