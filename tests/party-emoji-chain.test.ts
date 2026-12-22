// Emoji Telephone's Chain mode: the chains, stand-ins, leavers, scoring, the mode setting and every
// screen; and the keyboard's emoji search.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';
import type { Chain } from '../lib/party/games/emoji-chain';

let E: typeof import('../lib/party/games/emoji-telephone');
let C: typeof import('../lib/party/games/emoji-chain');
let T: typeof import('../lib/party/games/emoji-chain-timing');
let W: typeof import('../lib/party/emoji-words');
let views: typeof import('../components/party/games/EmojiTelephoneViews');
let chainViews: typeof import('../components/party/games/EmojiChainViews');
let stream: typeof import('../lib/party/player-stream');
let progress: typeof import('../lib/party/progress');
let show: typeof import('../components/party/HostShow');

test.before(async () => {
  await useTempDataDir();
  E = await import('../lib/party/games/emoji-telephone');
  C = await import('../lib/party/games/emoji-chain');
  T = await import('../lib/party/games/emoji-chain-timing');
  W = await import('../lib/party/emoji-words');
  views = await import('../components/party/games/EmojiTelephoneViews');
  chainViews = await import('../components/party/games/EmojiChainViews');
  stream = await import('../lib/party/player-stream');
  progress = await import('../lib/party/progress');
  show = await import('../components/party/HostShow');
});

const act = (s: GameState, pid: string, action: Record<string, unknown>) => E.emojiTelephoneLogic.processAction(s, pid, action);
const auto = (s: GameState) => act(s, 'host', { type: s.hostData.autoAdvanceAction });
const chains = (s: GameState) => s.gameData.chains as Chain[];

async function start(n: number, phrase?: string) {
  const s = makeState('emoji-telephone', n);
  await E.emojiTelephoneLogic.onStart(s);
  if (phrase) {
    for (const c of chains(s)) c.phrase = phrase;
    for (const pid of s.playerOrder) s.playerData[pid].prompt = phrase;
  }
  return s;
}

/** Everyone in `who` writes the open step. Readers write `guess(chain)`. */
async function write(s: GameState, guess: (c: Chain) => string = (c) => c.phrase, who = s.playerOrder) {
  const drawing = s.phase === 'CHAIN_DRAW';
  const step = s.gameData.step;
  for (const pid of who) {
    const c = chains(s).find((x) => x.writers[step - 1] === pid)!;
    await act(s, pid, drawing ? { type: 'SUBMIT_EMOJIS', emojis: '🐱🎩', step } : { type: 'SUBMIT_GUESS', guess: guess(c), step });
  }
}
async function writeAll(s: GameState, guess?: (c: Chain) => string) {
  while (s.phase === 'CHAIN_DRAW' || s.phase === 'CHAIN_READ') await write(s, guess);
}
/** On to the first chain's playback, past "the quick ones". */
async function toPlay(s: GameState) { if (s.phase === 'CHAIN_QUICK') await auto(s); assert.equal(s.phase, 'CHAIN_PLAY'); }

const phone = (s: GameState, pid: string) => {
  const payload = stream.buildPlayerPayload(s, pid);
  return renderToStaticMarkup(createElement(views.EmojiTelephonePhone, { state: payload, pd: payload.data, hd: payload.publicData, sendAction: async () => true }));
};
const tv = (s: GameState) => renderToStaticMarkup(createElement(views.EmojiTelephoneHost, { state: { ...s, done: {} }, secondsLeft: 20, pct: 50, seated: Object.values(s.players) }));

// ─── The mode ───────────────────────────────────────────────────────────────

test('chain is the usual mode from 4 players; 3 always play quick decode', async () => {
  const { gameMode } = await import('../lib/party/catalog');
  assert.equal((await start(4)).phase, 'CHAIN_DRAW');
  assert.equal((await start(3)).phase, 'TRANSLATE');
  assert.equal(gameMode('emoji-telephone', 'chain', 3), 'quick', 'picked while there were more');
  assert.equal(gameMode('emoji-telephone', 'quick', 12), 'quick');
  assert.equal(gameMode('quip-clash', 'chain', 5), null);
});

test('the host picks the mode in the lobby; switching game clears it', async () => {
  const engine = await import('../lib/party/engine');
  const { roomCode, hostId } = await engine.createRoom('emoji-telephone');
  const keys: string[] = [];
  for (const name of ['Ava', 'Ben', 'Cy', 'Dee']) keys.push(((await engine.joinRoom(roomCode, name)) as { playerId: string }).playerId);
  const setting = async () => (await engine.getGameState(roomCode))!.settings?.mode;
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'SET_GAME_MODE', mode: 'nonsense' })).success, false);
  assert.equal((await engine.processAction(roomCode, keys[3], { type: 'SET_GAME_MODE', mode: 'quick' })).success, false, 'players can’t');
  assert.equal(await setting(), undefined);
  await engine.processAction(roomCode, hostId, { type: 'SET_GAME_MODE', mode: 'quick' });
  assert.equal(await setting(), 'quick');
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  const rules = (await engine.getGameState(roomCode))!;
  assert.equal(rules.phase, 'RULES');
  assert.match(JSON.stringify(rules.hostData.rules), /Guess everyone else/, 'the rules cards are the mode’s own');
  await engine.processAction(roomCode, hostId, { type: 'RETURN_TO_LOBBY' });
  await engine.processAction(roomCode, hostId, { type: 'SWITCH_GAME', gameType: 'quip-clash' });
  assert.equal(await setting(), undefined);
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'SET_GAME_MODE', mode: 'quick' })).success, false, 'a game with one mode');
});

// ─── The chains ─────────────────────────────────────────────────────────────

test('nobody touches a chain twice and everyone has one step at a time, at every size', () => {
  for (let n = 4; n <= 12; n++) {
    const seats = Array.from({ length: n }, (_, i) => `p${i}`);
    const steps = C.chainSteps(n);
    assert.ok(steps <= n && steps % 2 === 0);
    const writers = C.chainWriters(seats, steps);
    for (const w of writers) assert.equal(new Set(w).size, steps, `${n} players`);
    for (let k = 0; k < steps; k++) assert.equal(new Set(writers.map((w) => w[k])).size, n, `${n} players, step ${k + 1}`);
    writers.forEach((w, c) => assert.equal(w[0], seats[c], 'you draw your own phrase first'));
  }
});

test('phrase → emojis → phrase: each player sees only the step before theirs, and the TV none of it', async () => {
  const s = await start(6, 'cat in a hat');
  await write(s);
  assert.equal(s.phase, 'CHAIN_READ');
  for (const pid of s.playerOrder) {
    assert.equal(s.playerData[pid].emojis, '🐱🎩');
    assert.ok(!JSON.stringify(stream.buildPlayerPayload(s, pid).data).includes('cat in a hat'));
  }
  await write(s, () => 'dog in a wig');
  assert.equal(s.phase, 'CHAIN_DRAW');
  assert.equal(s.playerData.p0.prompt, 'dog in a wig', 'the guess, not the first phrase');
  assert.ok(!/cat in a hat|dog in a wig|🐱/.test(JSON.stringify(s.hostData)));
  assert.equal(s.hostData.chain, undefined);
});

test('a second send, an empty one, letters only, or one for an earlier step changes nothing', async () => {
  const s = await start(4);
  await act(s, 'p0', { type: 'SUBMIT_EMOJIS', emojis: 'cat', step: 1 });
  assert.equal(s.playerData.p0.submitted, null, 'letters are stripped, leaving nothing');
  await act(s, 'p0', { type: 'SUBMIT_GUESS', guess: 'cat', step: 1 });
  assert.equal(s.playerData.p0.submitted, null, 'wrong kind of step');
  await act(s, 'p0', { type: 'SUBMIT_EMOJIS', emojis: '🐱', step: 1 });
  await act(s, 'p0', { type: 'SUBMIT_EMOJIS', emojis: '🐶', step: 1 });
  assert.equal(chains(s).find((c) => c.ownerId === 'p0')!.steps[0].text, '🐱');
  await write(s, undefined, ['p1', 'p2', 'p3']);
  await act(s, 'p0', { type: 'SUBMIT_GUESS', guess: 'late', step: 1 });
  assert.equal(s.playerData.p0.submitted, null, 'meant for the step before');
});

test('out of time: the house draws, a phrase passes on, both say so, and neither earns or can be voted for', async () => {
  const s = await start(4, 'cat in a hat');
  await auto(s);
  assert.equal(s.phase, 'CHAIN_READ');
  for (const c of chains(s)) assert.ok(c.steps[0].standIn === 'drawn' && c.steps[0].text.length > 0);
  await auto(s);
  for (const c of chains(s)) assert.deepEqual([c.steps[1].standIn, c.steps[1].text], ['passed', 'cat in a hat']);
  await write(s);
  await write(s, () => 'cat in a hat');
  await toPlay(s);
  const c = s.hostData.chain;
  assert.equal(c.closeness, 1);
  await auto(s);
  for (const pid of s.playerOrder) for (const n of s.playerData[pid].options) assert.ok(n >= 3, 'only written steps are up for votes');
  await auto(s);
  assert.equal(s.phase, 'CHAIN_RESULT');
  const wrote = [c.steps[2].authorId, c.steps[3].authorId].sort();
  assert.deepEqual(s.playerOrder.filter((p) => s.players[p].score > 0), wrote, 'the ones who timed out earn nothing');
  assert.match(tv(s), /the house drew it/);
});

test('nobody ever writes anything: the game still ends, with no points', async () => {
  for (const n of [4, 12]) {
    const s = await start(n);
    for (let i = 0; s.phase !== 'FINAL_RESULTS'; i++) { assert.ok(i < 40, `stuck in ${s.phase}`); await auto(s); }
    assert.ok(Object.values(s.players).every((p) => p.score === 0));
  }
});

test('leavers never stall a chain, mid-step or between steps', async () => {
  const s = await start(6);
  await write(s, undefined, ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.equal(s.phase, 'CHAIN_DRAW');
  markLeft(s, 'p5');
  await E.emojiTelephoneLogic.onPlayerLeft(s, 'p5');
  assert.equal(s.phase, 'CHAIN_READ', 'nobody left to wait for');
  await write(s, undefined, ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.equal(s.phase, 'CHAIN_DRAW', 'nobody waits on the leaver’s later steps');
  while (['CHAIN_DRAW', 'CHAIN_READ'].includes(s.phase)) await write(s, undefined, ['p0', 'p1', 'p2', 'p3', 'p4']);
  for (const c of chains(s)) { assert.equal(c.steps.length, 6); assert.ok(c.steps.every((x) => x.text)); }
  await toPlay(s);
  await auto(s);
  for (const pid of ['p0', 'p1', 'p2', 'p3']) await act(s, pid, { type: 'SUBMIT_FUNNY_VOTE', step: s.playerData[pid].options[0] });
  assert.equal(s.phase, 'CHAIN_VOTE');
  markLeft(s, 'p4');
  await E.emojiTelephoneLogic.onPlayerLeft(s, 'p4');
  assert.equal(s.phase, 'CHAIN_RESULT', 'the last voter leaving closes the vote');
});

test('a small room plays two sets, and one that shrinks below three stops after the first', async () => {
  const s = await start(4);
  assert.deepEqual([s.hostData.round, s.hostData.totalRounds], [1, 2]);
  await writeAll(s);
  while (s.gameData.set === 1) await auto(s);
  assert.equal(s.phase, 'CHAIN_DRAW');
  const t = await start(4);
  await writeAll(t);
  for (const p of ['p2', 'p3']) { markLeft(t, p); await E.emojiTelephoneLogic.onPlayerLeft(t, p); }
  for (let i = 0; t.phase !== 'FINAL_RESULTS'; i++) { assert.ok(i < 40); await auto(t); }
  assert.equal(t.gameData.set, 1);
});

// ─── The show ───────────────────────────────────────────────────────────────

test('votes: not your own step, once; 250 each, and surviving pays everyone who wrote in the chain', async () => {
  const s = await start(4, 'cat in a hat');
  await writeAll(s);
  await toPlay(s);
  await auto(s);
  assert.equal(s.phase, 'CHAIN_VOTE');
  const steps = s.hostData.chain.steps;
  const [a, b, c, d] = steps.map((x: { authorId: string }) => x.authorId);
  await act(s, a, { type: 'SUBMIT_FUNNY_VOTE', step: 1 });
  assert.equal(s.playerData[a].voted, null, 'your own step');
  await act(s, a, { type: 'SUBMIT_FUNNY_VOTE', step: 99 });
  await act(s, a, { type: 'SUBMIT_FUNNY_VOTE', step: 2 });
  await act(s, a, { type: 'SUBMIT_FUNNY_VOTE', step: 3 });
  assert.equal(s.playerData[a].voted, 2, 'one vote');
  await act(s, b, { type: 'SUBMIT_FUNNY_VOTE', step: 1 });
  await act(s, c, { type: 'SUBMIT_FUNNY_VOTE', step: 2 });
  assert.equal(progress.isPlayerDone(s, d), false);
  await act(s, d, { type: 'SUBMIT_FUNNY_VOTE', step: 2 });
  assert.equal(s.phase, 'CHAIN_RESULT', 'ends as soon as everyone has voted');
  assert.deepEqual(s.hostData.funniest, [2]);
  const score = (p: string) => s.players[p].score;
  assert.deepEqual([score(a), score(b), score(c), score(d)], [750, 1250, 500, 500]);
  assert.equal(s.playerData[b].myPoints, 1250);
});

test('partly surviving pays part; a derailed chain pays nothing', async () => {
  for (const [end, points] of [['cat in a boat', 250], ['three wet dogs', 0]] as const) {
    const s = await start(4, 'cat in a hat');
    await writeAll(s, () => end);
    await toPlay(s);
    await auto(s);
    await auto(s);
    assert.equal(s.hostData.survivalPoints, points, end);
  }
});

test('12 players: six chains are played back, shared evenly, and the other six still pay', async () => {
  const s = await start(12, 'cat in a hat');
  await writeAll(s);
  assert.equal(s.phase, 'CHAIN_QUICK');
  assert.equal(s.hostData.quick.length, 6);
  assert.equal(s.gameData.show.length, C.CHAINS_SHOWN);
  const shown: Record<string, number> = {};
  for (const id of s.gameData.show) for (const x of chains(s)[id].steps) shown[x.authorId] = (shown[x.authorId] || 0) + 1;
  const counts = s.playerOrder.map((p) => shown[p] || 0);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 2, counts.join(' '));
  assert.ok(s.playerOrder.every((p) => s.players[p].score > 0));
  let seconds = T.quickOnesSeconds(6) + s.gameData.show.length * (T.chainPlaySeconds(6) + C.FUNNY_VOTE_TIME + T.chainResultSeconds(11));
  seconds += 60 + 2 * 50 + 3 * 35;
  assert.ok(seconds < 12 * 60, `${seconds}s at the very longest`);
});

test('the playback lasts its beats, and nothing in it is on a clock the TV would tick to', async () => {
  const s = await start(6);
  await writeAll(s);
  const hd = s.hostData;
  assert.equal(hd.revealTimeline.length, 1 + 6 + 2);
  assert.ok(hd.revealTimeline.every((t: number, i: number) => i === 0 || t - hd.revealTimeline[i - 1] >= 1000));
  assert.ok(hd.autoAdvanceAt - Date.now() > hd.revealTimeline.at(-1) + 1500);
  assert.equal(hd.timerDuration, undefined);
  await auto(s);
  assert.equal(s.hostData.timerDuration, C.FUNNY_VOTE_TIME);
});

test('narration reads each phrase on its beat and keeps the verdict and the winner for theirs', async () => {
  const s = await start(4, 'cat in a hat');
  await writeAll(s, () => 'three wet dogs');
  const cue = show.onPhase(s as never, 'CHAIN_READ');
  assert.equal(cue.say, undefined);
  assert.equal(cue.later![0].say, 'It started as: cat in a hat.');
  assert.match(cue.later!.at(-1)!.say!, /derailed/);
  assert.equal(cue.later!.at(-1)!.at, s.hostData.revealTimeline.at(-1));
  await auto(s);
  await act(s, s.hostData.chain.steps[1].authorId, { type: 'SUBMIT_FUNNY_VOTE', step: 1 });
  await auto(s);
  const result = show.onPhase(s as never, 'CHAIN_VOTE');
  assert.equal(result.say, undefined, 'no winner on entry');
  assert.match(result.later![0].say!, /funniest step is from/);
});

// ─── Screens ────────────────────────────────────────────────────────────────

test('every phase has a TV screen and a phone for everyone, leavers and full rooms included', async () => {
  for (const n of [4, 12]) {
    const s = await start(n);
    const seen = new Set<string>();
    for (let i = 0; s.phase !== 'FINAL_RESULTS'; i++) {
      assert.ok(i < 60);
      seen.add(s.phase);
      assert.ok(tv(s).length > 200, `TV in ${s.phase}`);
      for (const pid of s.playerOrder) assert.ok(phone(s, pid).length > 100, `${pid} in ${s.phase}`);
      s.settings = { phonesOnly: true };
      assert.ok(phone(s, 'p0').length > 100);
      s.settings = {};
      if (i === 1) { markLeft(s, `p${n - 1}`); await E.emojiTelephoneLogic.onPlayerLeft(s, `p${n - 1}`); }
      // Some never write. Enough do that every chain gets two of them, or it's never played back (two in twelve missed about 1 run in 6).
      if (['CHAIN_DRAW', 'CHAIN_READ'].includes(s.phase)) { await write(s, undefined, s.playerOrder.slice(0, Math.max(2, n - 4))); assert.match(phone(s, 'p0'), /sent ✓/); }
      await auto(s);
    }
    for (const p of ['CHAIN_DRAW', 'CHAIN_READ', 'CHAIN_PLAY', 'CHAIN_VOTE', 'CHAIN_RESULT', ...(n > 6 ? ['CHAIN_QUICK'] : [])]) assert.ok(seen.has(p), p);
  }
});

test('the story lands a step at a time, then start against end, then the verdict', async () => {
  const s = await start(4, 'cat in a hat');
  await writeAll(s, () => 'three wet dogs');
  const at = (step: number) => renderToStaticMarkup(createElement(chainViews.ChainStory, { chain: s.hostData.chain, players: s.players, step }));
  const landed = (html: string) => (html.match(/reveal-slam echain-card/g) || []).length;
  assert.deepEqual([-1, 0, 2, 4].map((k) => landed(at(k))), [0, 1, 3, 5]);
  assert.match(at(5), /It started as[\s\S]*cat in a hat[\s\S]*It ended as[\s\S]*three wet dogs/);
  assert.match(at(5), /reveal-wait echain-verdict/);
  assert.match(at(6), /reveal-slam echain-verdict/);
});

// ─── Quick decode's speed bonus ─────────────────────────────────────────────

test('a fast good guess earns a little more, and speed never beats a closer guess', () => {
  assert.equal(E.speedBonus(1, 0), E.SPEED_BONUS.exact);
  assert.equal(E.speedBonus(1, 60 * 60 * 1000), 0);
  assert.equal(E.speedBonus(0.4, 0), 0, 'only good guesses');
  assert.ok(E.speedBonus(1, 10_000) > E.speedBonus(1, 20_000));
  for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) {
    const [near, far] = [a / 20, b / 20];
    if (E.guessPoints(near) > E.guessPoints(far)) assert.ok(E.guessPoints(near) + E.speedBonus(near, Infinity) > E.guessPoints(far) + E.speedBonus(far, 0), `${near} v ${far}`);
  }
});

test('the bonus is on top of the points, in the score and on the phone', async () => {
  const s = makeState('emoji-telephone', 3);
  await E.emojiTelephoneLogic.onStart(s);
  for (const pid of s.playerOrder) await act(s, pid, { type: 'SUBMIT_EMOJIS', emojis: '🐱' });
  const clue = s.gameData.clues[s.gameData.order[0]];
  const [fast, slow] = s.playerOrder.filter((p) => p !== clue.authorId);
  const before = { [fast]: s.players[fast].score, [slow]: s.players[slow].score };
  await act(s, fast, { type: 'SUBMIT_GUESS', guess: clue.phrase });
  s.hostData.timerStart -= 20_000;
  await act(s, slow, { type: 'SUBMIT_GUESS', guess: clue.phrase });
  assert.equal(s.phase, 'REVEAL');
  assert.equal(s.players[fast].score - before[fast], 1200);
  assert.ok(s.players[slow].score - before[slow] < 1200 && s.players[slow].score - before[slow] > 1000);
  assert.equal(s.hostData.reveal.guesses[0].playerId, fast);
  assert.match(phone(s, fast), /⚡ 200 of that for being quick/);
});

test('three players get three clues each', async () => {
  const s = makeState('emoji-telephone', 3);
  await E.emojiTelephoneLogic.onStart(s);
  const phrases = new Set<string>();
  let sets = 0;
  for (let i = 0; s.phase !== 'FINAL_RESULTS'; i++) {
    assert.ok(i < 60);
    if (s.phase === 'TRANSLATE') { sets++; for (const c of s.gameData.clues) phrases.add(c.phrase); for (const pid of s.playerOrder) await act(s, pid, { type: 'SUBMIT_EMOJIS', emojis: '🐱' }); } else await auto(s);
  }
  assert.equal(sets, 3);
  assert.equal(phrases.size, 9, 'nine different phrases');
});

// ─── The keyboard's search ──────────────────────────────────────────────────

test('emoji search finds everyday words, only offers the picker’s own emoji, and says so when there are none', () => {
  const finds = (q: string, ...any: string[]) => assert.ok(any.some((e) => W.searchEmoji(q).includes(e)), `${q}: ${W.searchEmoji(q).slice(0, 12).join(' ')}`);
  finds('food', '🍕', '🍔');
  finds('sad', '😢', '😭');
  finds('car', '🚗');
  finds('Wedding', '💒', '👰', '💍');
  finds('running', '🏃');
  finds('dog', '🐶', '🐕');
  assert.deepEqual(W.searchEmoji('zzqx'), []);
  assert.deepEqual(W.searchEmoji('  '), []);
  const all = W.EMOJI_GROUPS.flatMap((g) => g.emojis);
  assert.ok(W.searchEmoji('a', 1000).every((e) => all.includes(e)));
  assert.equal(new Set(W.EMOJI_GROUPS.map((g) => g.label)).size, W.EMOJI_GROUPS.length);
});

test('the house can draw every phrase the game ships with', async () => {
  const { getPrompts } = await import('../lib/party/prompts');
  const { sanitizeEmojiClue } = await import('../lib/party/games/emoji-text');
  for (const phrase of [...(await getPrompts()).emojiTelephone, 'qwxz', '']) {
    const drawn = W.drawPhrase(phrase);
    assert.ok(drawn && sanitizeEmojiClue(drawn) === drawn, `${phrase}: ${drawn}`);
  }
});
