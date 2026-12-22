import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let E: typeof import('../lib/party/games/emoji-telephone');
let timing: typeof import('../lib/party/games/reveal-timing');
let views: typeof import('../components/party/games/EmojiTelephoneViews');

test.before(async () => {
  await useTempDataDir();
  E = await import('../lib/party/games/emoji-telephone');
  timing = await import('../lib/party/games/reveal-timing');
  views = await import('../components/party/games/EmojiTelephoneViews');
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => E.emojiTelephoneLogic.processAction(state, pid, action);
const last = (t: number[]) => t[t.length - 1];

/** Four players, every clue's phrase set to "cat in a hat", and the first clue up for guessing. */
async function toFirstGuess() {
  const state = makeState('emoji-telephone', 4);
  state.settings = { mode: 'quick' };
  await E.emojiTelephoneLogic.onStart(state);
  for (const clue of state.gameData.clues) clue.phrase = 'cat in a hat';
  for (const pid of state.playerOrder) await act(state, pid, { type: 'SUBMIT_EMOJIS', emojis: '🐱🎩' });
  assert.equal(state.phase, 'GUESS');
  return state;
}

test('a reveal lasts its timeline (worst guess first, then the phrase, then the points) plus time to read', async () => {
  const state = await toFirstGuess();
  const author = state.hostData.authorId;
  const guessers = state.playerOrder.filter((pid) => pid !== author);
  const said = ['dog', 'cat in a hat', 'cat hat party'];
  for (const [i, pid] of guessers.entries()) await act(state, pid, { type: 'SUBMIT_GUESS', guess: said[i] });
  assert.equal(state.phase, 'REVEAL');
  const hd = state.hostData;
  assert.deepEqual(hd.revealTimeline, timing.emojiTimeline(3));
  assert.equal(hd.revealTimeline.length, 3 + 2, 'one beat per guess, then the phrase and the points');
  const ms = hd.timerDuration * 1000;
  assert.ok(ms >= last(hd.revealTimeline) + timing.READ_MS && ms < last(hd.revealTimeline) + timing.READ_MS + 1000);

  // Phones: your own result, and where your guess ranked.
  const exact = guessers[1];
  assert.equal(state.playerData[exact].myExact, true);
  assert.equal(state.playerData[exact].myRank, 1);
  assert.equal(state.playerData[exact].myGuess, 'cat in a hat');
  assert.equal(state.playerData[guessers[0]].myRank, 3);
  assert.equal(state.playerData[author].isAuthor, true);
});

test('the TV builds from the worst guess and holds the phrase and points back', async () => {
  const state = await toFirstGuess();
  const author = state.hostData.authorId;
  const guessers = state.playerOrder.filter((pid) => pid !== author);
  for (const [i, pid] of guessers.entries()) await act(state, pid, { type: 'SUBMIT_GUESS', guess: ['dog', 'cat in a hat', 'hat'][i] });
  const html = renderToStaticMarkup(createElement(views.EmojiTelephoneHost, { state, secondsLeft: 9, pct: 50, seated: Object.values(state.players) }));
  assert.ok(html.indexOf('“dog”') < html.indexOf('“hat”') && html.indexOf('“hat”') < html.lastIndexOf('“cat in a hat”'), 'worst to best');
  assert.match(html, /reveal-wait[^>]*>“cat in a hat”<\/div>/, 'the phrase waits for its beat');
  assert.match(html, /reveal-wait[^>]*>\+1,000/, 'the points wait for theirs');
});

test('the guess screen’s status dots leave out the clue’s author and show avatars', async () => {
  const state = await toFirstGuess();
  state.players[state.hostData.authorId].avatar = '🦄';
  const html = renderToStaticMarkup(createElement(views.EmojiTelephoneHost, { state, secondsLeft: 30, pct: 80, seated: Object.values(state.players) }));
  assert.ok(!html.includes('🦄'), 'the author is not waited on');
  assert.equal((html.match(/comedy-status-dot/g) || []).length, 3);
});

test('a guess that scored nothing is never called the closest', () => {
  const phone = (myPoints: number) => {
    const pd = { phase: 'REVEAL', myPoints, myBonus: 0, myGuess: 'dog', myExact: false, myRank: 1, isAuthor: false, reveal: { phrase: 'cat in a hat', emojis: '🐱🎩', cracked: 0, guesses: [{ playerId: 'p1', guess: 'dog', points: myPoints, bonus: 0 }, { playerId: 'p2', guess: 'sun', points: 0, bonus: 0 }] } };
    const players = { p1: { id: 'p1', name: 'Ann', score: 0 }, p2: { id: 'p2', name: 'Bo', score: 0 } };
    return renderToStaticMarkup(createElement(views.EmojiTelephonePhone as any, { state: { phase: 'REVEAL', data: pd, players, me: players.p1, hostData: {}, settings: {} }, pd, hd: {}, me: players.p1, sendAction: async () => true }));
  };
  assert.match(phone(300), /Closest guess!/);
  assert.doesNotMatch(phone(0), /Closest guess!/);
});
