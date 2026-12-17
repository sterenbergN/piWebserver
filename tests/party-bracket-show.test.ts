import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let bracket: typeof import('../lib/party/games/bracket-battles');
let prompts: typeof import('../lib/party/prompts');
let timing: typeof import('../lib/party/games/reveal-timing');
let views: typeof import('../components/party/games/BracketBattlesViews');

test.before(async () => {
  await useTempDataDir();
  bracket = await import('../lib/party/games/bracket-battles');
  prompts = await import('../lib/party/prompts');
  timing = await import('../lib/party/games/reveal-timing');
  views = await import('../components/party/games/BracketBattlesViews');
  await prompts.savePrompts(prompts.normalizePrompts({
    quipClash: ['a'], theFaker: ['x'], bracketBattles: Array.from({ length: 20 }, (_, i) => `prompt ${i}`),
  }));
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => bracket.bracketBattlesLogic.processAction(state, pid, action);
const currentMatch = (state: GameState) => state.gameData.bracket[state.gameData.currentMatchId];
const matchAuthors = (state: GameState) => [currentMatch(state).answer1, currentMatch(state).answer2].map((e: any) => state.gameData.authors[e.key]);
const last = (t: number[]) => t[t.length - 1];

async function startMatches(count: number) {
  const state = makeState('bracket-battles', count);
  await bracket.bracketBattlesLogic.onStart(state);
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_ANSWER', answer: `answer by ${pid}` });
  await act(state, 'host', { type: 'FORCE_MATCHUP' });
  return state;
}

async function voteAllA(state: GameState) {
  const authors = matchAuthors(state);
  for (const pid of state.playerOrder) if (!authors.includes(pid)) await act(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
}

test('a decided match reveals in beats and lasts the reveal plus time to read it', async () => {
  const state = await startMatches(5);
  assert.equal(state.phase, 'MATCHUP');
  assert.equal(state.hostData.isFinal, false);
  const before = Object.fromEntries(state.playerOrder.map((pid) => [pid, state.players[pid].score]));
  const voters = state.playerOrder.filter((pid) => !matchAuthors(state).includes(pid));
  await voteAllA(state);
  assert.equal(state.phase, 'MATCH_RESULT');
  const hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.headToHeadTimeline(voters.length));
  const ms = hd.timerDuration * 1000;
  assert.ok(ms >= last(hd.revealTimeline) + timing.READ_MS && ms < last(hd.revealTimeline) + timing.READ_MS + 1000);
  for (const pid of [hd.winnerAuthor, hd.loserAuthor]) assert.equal(state.players[pid].score - before[pid], hd.earned[pid], `${pid}'s points match the TV`);

  // Phones: your own outcome.
  assert.equal(state.playerData[hd.winnerAuthor].myRole, 'winner');
  assert.equal(state.playerData[hd.winnerAuthor].myPoints, hd.earned[hd.winnerAuthor]);
  assert.equal(state.playerData[hd.loserAuthor].myRole, 'loser');
  assert.equal(state.playerData[voters[0]].myRole, 'voter');
  assert.equal(state.playerData[voters[0]].myPick, 'won', 'everyone voted for the winner');
});

test('the final is flagged for the TV, worth more, and the champion is built up', async () => {
  const state = await startMatches(4);
  let sawFinal = false;
  for (let guard = 0; guard < 30 && state.phase !== 'CHAMPION'; guard++) {
    if (state.phase === 'MATCHUP') {
      if (state.hostData.isFinal) {
        sawFinal = true;
        assert.equal(state.hostData.points, 1250);
        assert.match(state.hostData.message, /Final/);
      }
      await voteAllA(state);
    } else if (state.phase === 'MATCH_RESULT') {
      await act(state, 'host', { type: 'NEXT_MATCH' });
    } else if (state.phase === 'TIEBREAKER') {
      await act(state, 'host', { type: 'RESOLVE_TIEBREAKER' });
    }
  }
  assert.ok(sawFinal, 'the last match was the final');
  assert.equal(state.phase, 'CHAMPION');
  const hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.championTimeline(hd.predictors.length));
  assert.ok(hd.timerDuration >= 9);
  assert.ok(hd.timerDuration * 1000 >= last(hd.revealTimeline) + timing.READ_MS);

  const html = renderToStaticMarkup(createElement(views.BracketBattlesHost, { state, secondsLeft: 8, pct: 80 }));
  assert.match(html, /And your champion is…/, 'a drumroll first');
  assert.match(html, new RegExp(`reveal-wait[^>]*>${hd.champion.answer}`), 'the champion answer waits for its beat');
});

test('the TV holds a match’s authors and points back until their beats', async () => {
  const state = await startMatches(3);
  if (state.phase !== 'MATCHUP') return;
  await voteAllA(state);
  const hd = state.hostData;
  state.players[hd.winnerAuthor].name = 'Wilhelmina';
  const html = renderToStaticMarkup(createElement(views.BracketBattlesHost, { state, secondsLeft: 5, pct: 50 }));
  assert.ok(html.includes(hd.winner.answer) && html.includes(hd.loser.answer));
  assert.match(html, /reveal-wait[^>]*><span class="comedy-who comedy-author"[^>]*>[^<]*Wilhelmina/);
  assert.ok(!/bracket-card won/.test(html), 'no winner highlighted before the author beat');
});
