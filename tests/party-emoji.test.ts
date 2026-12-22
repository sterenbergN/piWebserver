import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs';
import path from 'path';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

type Emoji = typeof import('../lib/party/games/emoji-telephone');
let E: Emoji;
let W: typeof import('../lib/party/emoji-words');
const repo = process.cwd();

test.before(async () => {
  await useTempDataDir();
  E = await import('../lib/party/games/emoji-telephone');
  W = await import('../lib/party/emoji-words');
});

const points = (guess: string, phrase: string) => E.guessPoints(E.guessCloseness(guess, phrase));

// ─── 16. Keyword stuffing ───────────────────────────────────────────────────

test('Emoji Telephone: stuffing a guess with extra words costs points', () => {
  const phrase = 'A raccoon running for mayor';
  const stuffed = points('raccoon cat dog bird running election mayor president', phrase);
  const honest = points('raccoon mayor', phrase);
  assert.ok(stuffed < 1000, `stuffing no longer scores the full 1,000 (${stuffed})`);
  assert.ok(stuffed < honest, `the honest partial guess beats it (${stuffed} vs ${honest})`);
  assert.ok(E.guessCloseness('raccoon cat dog bird running election mayor president', phrase) < 0.6);
});

// ─── 17. Word forms and typos ───────────────────────────────────────────────

test('Emoji Telephone: word forms, small typos and "3am" still count', () => {
  assert.ok(E.guessCloseness('racoon runs for mayor', 'A raccoon running for mayor') >= 0.99, 'one typo, other word forms');
  assert.ok(Math.abs(E.guessCloseness('granny wins rap battle', 'Grandma winning a rap battle') - 0.75) < 1e-9, 'three of four words');
  assert.ok(E.guessCloseness('liked an old photo at 3am', 'Accidentally liking an old photo at 3 AM') > 0.85, 'liked/liking and 3am/3 AM');
  assert.ok(points('wizard lost glasses', 'A wizard who lost his glasses') === 1000);
  // Typo tolerance is only for longer words: short ones must match.
  assert.equal(E.guessCloseness('cap', 'cat'), 0);
});

test('Emoji Telephone: stems', () => {
  for (const [a, b] of [['running', 'runs'], ['liked', 'liking'], ['parties', 'party'], ['glasses', 'glass'], ['speeding', 'speed'], ['battles', 'battle']]) {
    assert.equal(E.stemWord(a), E.stemWord(b), `${a} ~ ${b}`);
  }
});

// ─── 18. The letter filter ──────────────────────────────────────────────────

test('Emoji Telephone: no letters or numbers in any script, but keycaps stay whole', () => {
  const stripped = ['ＲＡＣＣＯＯＮ', 'сат мэр', '𝐌𝐀𝐘𝐎𝐑', 'é è ñ', 'ラクーン', 'ﾗｸｰﾝ', 'ε', '٣', 'é'];
  for (const raw of stripped) assert.equal(E.sanitizeEmojiClue(raw), '', JSON.stringify(raw));
  assert.equal(E.sanitizeEmojiClue('1️⃣2️⃣'), '1️⃣2️⃣', 'keycap emoji are emoji');
  assert.equal(E.sanitizeEmojiClue('#️⃣ #3'), '#️⃣ #');
  assert.equal(E.sanitizeEmojiClue('🦝🗳️ mayor'), '🦝🗳️');
  assert.equal(E.sanitizeEmojiClue('🏴‍☠️🇬🇧ℹ️'), '🏴‍☠️🇬🇧ℹ️', 'flags and pictographic letters like ℹ️ survive');
});

// ─── 19. The palette ────────────────────────────────────────────────────────

test('Emoji Telephone: the palette has what the phrases need, with 44px tap targets', () => {
  const palette = new Set(W.EMOJI_GROUPS.flatMap((g) => g.emojis));
  for (const em of ['🦝', '🪿', '🗳️', '🐄', '🃏', '🧌', '3️⃣']) assert.ok(palette.has(em), `palette has ${em}`);
  const css = fs.readFileSync(path.join(repo, 'app/party/games-css/emoji.css'), 'utf8');
  assert.match(css, /\.ekb-grid \{[^}]*minmax\(46px, 1fr\)/, 'columns never narrower than a thumb');
  assert.match(css, /\.ekb-grid button \{[^}]*min-height: 46px/);
  assert.match(css, /\.ekb-tabs button \{[^}]*min-height: 44px/);
  assert.match(css, /\.ekb-search input[^{]*\{[^}]*font-size: 16px/, 'an iPhone zooms in on anything smaller');
});

// ─── 20. Players who leave ──────────────────────────────────────────────────

async function started(n: number): Promise<GameState> {
  const s = makeState('emoji-telephone', n);
  s.settings = { mode: 'quick' };
  await E.emojiTelephoneLogic.onStart(s);
  return s;
}

test('Emoji Telephone: a leaver stops the wait, and their clue still gets guessed if sent', async () => {
  const L = E.emojiTelephoneLogic;
  // p3 sends a clue and leaves; p2 leaves without one. The rest have sent theirs.
  let s = await started(4);
  for (const p of ['p0', 'p1', 'p3']) await L.processAction(s, p, { type: 'SUBMIT_EMOJIS', emojis: '🦝🗳️' });
  assert.equal(s.phase, 'TRANSLATE', 'waiting on p2');
  markLeft(s, 'p3');
  await L.onPlayerLeft?.(s, 'p3');
  assert.equal(s.phase, 'TRANSLATE', 'still waiting on p2');
  markLeft(s, 'p2');
  await L.onPlayerLeft?.(s, 'p2');
  assert.equal(s.phase, 'GUESS', 'nobody left to wait for');
  const authors = s.gameData.order.map((i: number) => s.gameData.clues[i].authorId).sort();
  assert.deepEqual(authors, ['p0', 'p1', 'p3'], 'the leaver\'s clue is in; the unwritten one is skipped');

  // Guessing: the last guesser leaving reveals the clue.
  s = await started(3);
  for (const p of ['p0', 'p1', 'p2']) await L.processAction(s, p, { type: 'SUBMIT_EMOJIS', emojis: '🐍✈️' });
  const author = s.gameData.clues[s.gameData.order[0]].authorId;
  const [g1, g2] = ['p0', 'p1', 'p2'].filter((p) => p !== author);
  await L.processAction(s, g1, { type: 'SUBMIT_GUESS', guess: 'snakes' });
  assert.equal(s.phase, 'GUESS');
  markLeft(s, g2);
  await L.onPlayerLeft?.(s, g2);
  assert.equal(s.phase, 'REVEAL');
});
