import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import path from 'path';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let engine: typeof import('../lib/party/engine');
let prompts: typeof import('../lib/party/prompts');
let awards: typeof import('../lib/party/awards');
let pause: typeof import('../lib/party/pause');
let presence: typeof import('../lib/party/presence');
let sse: typeof import('../lib/party/sse');
let emitter: typeof import('../lib/party/emitter');
let dataDir = '';

test.before(async () => {
  dataDir = await useTempDataDir();
  engine = await import('../lib/party/engine');
  prompts = await import('../lib/party/prompts');
  awards = await import('../lib/party/awards');
  pause = await import('../lib/party/pause');
  presence = await import('../lib/party/presence');
  sse = await import('../lib/party/sse');
  emitter = await import('../lib/party/emitter');
});

const roomFile = (code: string) => path.join(dataDir, '.data', 'party', `${code}.json`);
const key = (r: unknown) => (r as { playerId: string }).playerId;

async function waitFor(check: () => Promise<boolean>, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function phonesOnlyRoom() {
  const { roomCode, hostId } = await engine.createRoom('quip-clash', { phonesOnly: true });
  const vip = key(await engine.joinRoom(roomCode, 'Vee', { hostId }));
  const bob = key(await engine.joinRoom(roomCode, 'Bob'));
  const cy = key(await engine.joinRoom(roomCode, 'Cy'));
  const state = (await engine.getGameState(roomCode))!;
  const id = (k: string) => engine.resolvePlayerKey(state, k)!;
  return { roomCode, hostId, vip, bob, cy, vipId: id(vip), bobId: id(bob), cyId: id(cy) };
}

// ─── 1. VIP hand-over ─────────────────────────────────────────────────────────

test('phones-only: when the VIP leaves, the next player in join order becomes VIP and can start', async () => {
  const room = await phonesOnlyRoom();
  let state = (await engine.getGameState(room.roomCode))!;
  assert.equal(state.vipId, room.vipId);
  assert.equal(state.vipNotice, undefined, 'the first VIP needs no announcement');

  await engine.processAction(room.roomCode, room.vip, { type: 'LEAVE_ROOM' });
  state = (await engine.getGameState(room.roomCode))!;
  assert.equal(state.vipId, room.bobId, 'Bob joined next');
  assert.equal(state.players[room.bobId].isVip, true);
  assert.equal(state.vipNotice?.name, 'Bob');
  assert.equal(state.vipNotice?.reason, 'left');
  assert.equal((await engine.processAction(room.roomCode, room.bob, { type: 'SET_QUIP_ROUNDS', rounds: 1 })).success, true, 'the new VIP has the host controls');
  assert.equal((await engine.processAction(room.roomCode, room.cy, { type: 'SET_QUIP_ROUNDS', rounds: 2 })).success, false);

  // The room's creator comes back with the host token and takes the controls back.
  const back = key(await engine.joinRoom(room.roomCode, 'Vee', { hostId: room.hostId }));
  state = (await engine.getGameState(room.roomCode))!;
  const veeId = engine.resolvePlayerKey(state, back)!;
  assert.equal(state.vipId, veeId);
  assert.equal(state.players[room.bobId].isVip, false);
  assert.equal(state.vipNotice?.reason, 'back');
});

test('phones-only: a VIP away past the grace period hands over, and takes it back on reconnecting', async () => {
  const room = await phonesOnlyRoom();
  await engine.setPlayerConnected(room.roomCode, room.vipId, false);
  assert.equal(await engine.checkVip(room.roomCode), false, 'still within the grace period');

  // Time passes (the server's own timer runs checkVip after the grace period).
  const state = JSON.parse(await fs.readFile(roomFile(room.roomCode), 'utf-8')) as GameState;
  state.players[room.vipId].disconnectedAt = Date.now() - presence.DISCONNECT_GRACE_MS - 1000;
  await fs.writeFile(roomFile(room.roomCode), JSON.stringify(state));
  assert.equal(await engine.checkVip(room.roomCode), true);
  let now = (await engine.getGameState(room.roomCode))!;
  assert.equal(now.vipId, room.bobId);
  assert.equal(now.vipNotice?.reason, 'away');

  await engine.setPlayerConnected(room.roomCode, room.vipId, true);
  now = (await engine.getGameState(room.roomCode))!;
  assert.equal(now.vipId, room.vipId, 'the creator is VIP again once their phone is back');
});

test('ensureVip leaves TV rooms alone and keeps a VIP who is only briefly away', () => {
  const state = makeState('quip-clash', 3);
  state.vipId = 'p0';
  state.players.p0.isVip = true;
  state.players.p0.connected = false;
  state.players.p0.disconnectedAt = 0;
  assert.equal(presence.ensureVip(state), false, 'TV rooms have no VIP to hand on');
  state.settings = { phonesOnly: true };
  state.players.p0.disconnectedAt = Date.now() - 1000;
  assert.equal(presence.ensureVip(state), false);
  state.players.p0.disconnectedAt = Date.now() - presence.DISCONNECT_GRACE_MS - 1;
  state.players.p1.connected = false; // p1's phone is gone too: skip to p2
  assert.equal(presence.ensureVip(state), true);
  assert.equal(state.vipId, 'p2');
});

// ─── 2. Server restart ────────────────────────────────────────────────────────

/** Copy a room to a new code as a file this process never wrote: what a restart leaves behind. */
async function leftByEarlierRun(state: GameState, code: string) {
  await fs.writeFile(roomFile(code), JSON.stringify({ ...state, roomCode: code }));
}

test('after a restart, a room is recovered on first read: timers re-armed, everyone marked disconnected', async () => {
  const { roomCode, hostId } = await engine.createRoom('trivia-death');
  for (const name of ['Ann', 'Bo', 'Cy']) await engine.joinRoom(roomCode, name);
  await engine.joinRoom(roomCode, 'Viewer', { asAudience: true });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true });
  const running = (await engine.getGameState(roomCode))!;
  assert.equal(running.phase, 'QUESTION');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });

  // The deadline passed while the server was down.
  const stale = structuredClone(running);
  stale.hostData.autoAdvanceAt = Date.now() - 5000;
  await leftByEarlierRun(stale, 'RSTA');
  const first = (await engine.getGameState('RSTA'))!;
  for (const p of Object.values(first.players)) {
    assert.equal(p.connected, false, 'their live connections died with the old process');
    assert.equal(typeof p.disconnectedAt, 'number');
  }
  assert.equal(Object.values(first.audience!)[0].connected, false);
  assert.ok(await waitFor(async () => (await engine.getGameState('RSTA'))?.phase === 'QUESTION_RESULTS'), 'the overdue timer fires');
  await engine.processAction('RSTA', hostId, { type: 'CLOSE_ROOM' });

  // A paused room stays paused.
  const paused = structuredClone(running);
  pause.pauseGame(paused, Date.now() - 60_000);
  await leftByEarlierRun(paused, 'RSTB');
  await engine.getGameState('RSTB');
  await new Promise((r) => setTimeout(r, 600));
  const still = (await engine.getGameState('RSTB'))!;
  assert.equal(still.phase, 'QUESTION');
  assert.ok(still.paused);
  await engine.processAction('RSTB', hostId, { type: 'CLOSE_ROOM' });
});

// ─── 3. Final results ─────────────────────────────────────────────────────────

test('final standings order by this game\'s points, ties share a place, left and late players are out', () => {
  const players = {
    lead: { id: 'lead', score: 900 }, // the night's leader, but scored 100 this game
    hot: { id: 'hot', score: 500 }, // scored 500 this game
    tie: { id: 'tie', score: 600 }, // scored 500 too
    gone: { id: 'gone', score: 2000, left: true },
    late: { id: 'late', score: 0 }, // joined at the final results
  };
  const base = { lead: 800, hot: 0, tie: 100, gone: 0 };
  const rows = awards.gameStandings(players, ['lead', 'hot', 'tie', 'gone', 'late'], base);
  assert.deepEqual(rows.map((r) => [r.id, r.points, r.place]), [['tie', 500, 1], ['hot', 500, 1], ['lead', 100, 3]]);
  assert.equal(rows[0].total, 600);
  assert.equal(awards.ordinal(3), '3rd');
  assert.equal(awards.ordinal(12), '12th');
});

test('awards skip players who left: a departed player is not the "Tough Crowd"', () => {
  const state = makeState('quip-clash', 3);
  state.gameData = { baseScores: { p0: 0, p1: 0, p2: 0 } };
  awards.bumpStat(state, 'votes', 'p0', 5);
  awards.bumpStat(state, 'votes', 'p1', 2);
  markLeft(state, 'p2');
  const byTitle = Object.fromEntries(awards.computeAwards(state).map((a) => [a.title, a.playerIds]));
  assert.deepEqual(byTitle['Tough Crowd'], ['p1']);
  awards.bumpStat(state, 'votes', 'p2', 50);
  assert.deepEqual(Object.fromEntries(awards.computeAwards(state).map((a) => [a.title, a.playerIds]))['Crowd Pleaser'], ['p0']);
});

// ─── 4. Joining between games ─────────────────────────────────────────────────

test('players can join on the final results, and an audience member can step up under the same name', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  for (const name of ['Ann', 'Bo', 'Cy']) await engine.joinRoom(roomCode, name);
  const seat = key(await engine.joinRoom(roomCode, 'Dee', { asAudience: true }));
  await engine.updateRoom(roomCode, (s) => { s.phase = 'FINAL_RESULTS'; });

  let state = (await engine.getGameState(roomCode))!;
  const audienceId = Object.keys(state.audience!)[0];
  assert.equal(engine.audienceView(state, audienceId).canJoinGame, true);

  const late = await engine.joinRoom(roomCode, 'Eve');
  assert.ok('playerId' in late, 'joining for the next game is allowed after one ends');

  assert.ok('error' in (await engine.joinRoom(roomCode, 'Dee')), 'the name is still the audience member\'s');
  const promoted = await engine.joinRoom(roomCode, '', { fromAudience: seat });
  assert.ok('playerId' in promoted);
  state = (await engine.getGameState(roomCode))!;
  assert.equal(state.audience?.[audienceId], undefined, 'their audience seat is freed');
  assert.equal(state.players[engine.resolvePlayerKey(state, promoted.playerId)!].name, 'Dee');

  await engine.updateRoom(roomCode, (s) => { s.phase = 'PROMPTING'; });
  assert.ok('error' in (await engine.joinRoom(roomCode, 'Mid')), 'not mid-game');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 5. maxPlayers ────────────────────────────────────────────────────────────

test('Start is refused with a clear message when there are more players than the game takes', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  for (let i = 0; i < 9; i++) await engine.joinRoom(roomCode, `P${i}`);
  const res = await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true });
  assert.equal(res.success, false);
  assert.match(res.error!, /up to 8 players and 9 are in\. Remove 1/);
  const state = (await engine.getGameState(roomCode))!;
  assert.equal(state.phase, 'LOBBY');
  assert.match(String((engine.hostView(state) as Record<string, unknown>).startBlocked), /Remove 1/);
  await engine.processAction(roomCode, hostId, { type: 'KICK_PLAYER', targetId: state.playerOrder[8] });
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'START_GAME', skipRules: true })).success, true);
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 6. Renaming mid-vote ─────────────────────────────────────────────────────

test('a rename relabels only polls of players, never an author\'s answer', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  const ann = key(await engine.joinRoom(roomCode, 'Ann'));
  await engine.joinRoom(roomCode, 'Bo');
  let state = (await engine.getGameState(roomCode))!;
  const annId = engine.resolvePlayerKey(state, ann)!;
  await engine.updateRoom(roomCode, (s) => {
    s.phase = 'VOTING';
    s.audienceVote = { key: 'q', phase: 'VOTING', prompt: 'Worst pizza topping', choices: [{ id: annId, label: 'Regret' }], votes: {} };
  });
  await engine.processAction(roomCode, ann, { type: 'UPDATE_PROFILE', name: 'Annie' });
  state = (await engine.getGameState(roomCode))!;
  assert.equal(state.audienceVote!.choices[0].label, 'Regret', 'the answer stays the answer');

  await engine.updateRoom(roomCode, (s) => {
    s.audienceVote = { key: 's', phase: 'VOTING', prompt: 'Who is the spy?', choices: [{ id: annId, label: '🦊 Annie' }], votes: {}, choicesArePlayers: true };
  });
  await engine.processAction(roomCode, ann, { type: 'UPDATE_PROFILE', name: 'Anna' });
  state = (await engine.getGameState(roomCode))!;
  assert.equal(state.audienceVote!.choices[0].label, '🦊 Anna');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 7. Stream pings ──────────────────────────────────────────────────────────

test('room streams send a named ping pages can see, not only a comment', async () => {
  const abort = new AbortController();
  const res = sse.roomEventStream(new Request('http://x/', { signal: abort.signal }), 'PING', async () => ({ payload: { ok: true } }), { pingMs: 30 });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const end = Date.now() + 2000;
  while (!text.includes('event: ping') && Date.now() < end) text += decoder.decode((await reader.read()).value);
  abort.abort();
  await reader.cancel();
  assert.match(text, /event: ping\ndata: \d+\n\n/);
});

// ─── 8. Reactions ─────────────────────────────────────────────────────────────

test('with no TV, a reaction reaches the phones; with one, phones are sent nothing', async () => {
  const { GET } = await import('../app/api/party/stream/player/route');
  for (const phonesOnly of [true, false]) {
    const { roomCode } = await engine.createRoom('quip-clash', { phonesOnly });
    const ann = key(await engine.joinRoom(roomCode, 'Ann'));
    const ben = key(await engine.joinRoom(roomCode, 'Ben'));
    const abort = new AbortController();
    const res = await GET(new Request(`http://x/api/party/stream/player?roomCode=${roomCode}&playerId=${ben}`, { signal: abort.signal }));
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = decoder.decode((await reader.read()).value);
    let open = true;
    const reading = (async () => { while (open) { const { value, done } = await reader.read(); if (done) return; text += decoder.decode(value); } })().catch(() => {});
    await engine.processAction(roomCode, ann, { type: 'SUBMIT_REACTION', emoji: '😂' });
    // Something always sent afterwards, so "nothing came" isn't just "not yet".
    emitter.partyEmitter.emit(`dials-${roomCode}`);
    const end = Date.now() + 2000;
    while (!text.includes('event: dials') && Date.now() < end) await new Promise((ok) => setTimeout(ok, 10));
    open = false;
    abort.abort();
    await reader.cancel();
    await reading;
    assert.match(text, /event: dials/);
    assert.equal(/event: reactions\ndata: .*😂/.test(text), phonesOnly, phonesOnly ? 'Ben sees it' : 'the TV has it');
    assert.equal(text.includes('event: reactions'), phonesOnly);
  }
});

test('a reaction reaches the TV without saving the room', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  const ann = key(await engine.joinRoom(roomCode, 'Ann'));
  const before = await fs.readFile(roomFile(roomCode), 'utf-8');
  let updates = 0;
  let reactionEvents = 0;
  const onUpdate = () => { updates++; };
  const onReaction = () => { reactionEvents++; };
  emitter.partyEmitter.on(`update-${roomCode}`, onUpdate);
  emitter.partyEmitter.on(`reactions-${roomCode}`, onReaction);
  try {
    assert.equal((await engine.processAction(roomCode, ann, { type: 'SUBMIT_REACTION', emoji: '😂' })).success, true);
    assert.equal(await fs.readFile(roomFile(roomCode), 'utf-8'), before, 'the room file is untouched');
    assert.equal(updates, 0, 'no full re-render for every stream');
    assert.equal(reactionEvents, 1);
    const state = (await engine.getGameState(roomCode))!;
    const tv = engine.hostView(state) as { reactions: { emoji: string }[] };
    assert.deepEqual(tv.reactions.map((r) => r.emoji), ['😂']);
    assert.equal((await engine.processAction(roomCode, 'nobody', { type: 'SUBMIT_REACTION', emoji: '😂' })).success, false);
  } finally {
    emitter.partyEmitter.off(`update-${roomCode}`, onUpdate);
    emitter.partyEmitter.off(`reactions-${roomCode}`, onReaction);
  }
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 9. Leftover temp files ───────────────────────────────────────────────────

test('creating a room clears out stale temp files from cut-short saves', async () => {
  await fs.mkdir(path.join(dataDir, '.data', 'party'), { recursive: true });
  const tmp = path.join(dataDir, '.data', 'party', 'ABCD.json.1a2b3c4d.tmp');
  await fs.writeFile(tmp, '{"half":');
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  await fs.utimes(tmp, old, old);
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  await assert.rejects(fs.stat(tmp), 'the stale temp file is gone');
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 10. The host stream ──────────────────────────────────────────────────────

test('the host view carries no credentials, study answers, AI access or seen-prompt memory', async () => {
  const state = makeState('trivia-death', 3);
  state.playerKeys = { K_secret: 'p0' };
  state.audienceKeys = { AK_secret: 'a0' };
  state.aiOwner = { key: 'owner-key', who: { userId: 'u', isAdmin: true } };
  state.studyDeck = [{ id: 'q', question: 'Q?', choices: ['a', 'b'], answer: [0] } as never];
  state.seen = { triviaQuestions: ['Q?'] };
  state.people = { p0: { userId: 'acct-secret' } };
  state.play = { id: 'play-secret', result: { id: 'play-secret', at: 0, game: 'trivia-death', awards: [], players: [{ id: 'acct-secret', points: 1, place: 1 }] } };
  const json = JSON.stringify(engine.hostView(state));
  for (const secret of ['K_secret', 'AK_secret', 'owner-key', 'studyDeck', '"seen"', 'acct-secret', 'play-secret']) assert.ok(!json.includes(secret), secret);
});

// ─── 11. Not repeating prompts ────────────────────────────────────────────────

test('once a list has all been seen, it comes back in a new order', () => {
  const list = Array.from({ length: 20 }, (_, i) => `Q${i}`);
  const room: { seen?: Record<string, string[]> } = {};
  const first = prompts.drawFresh(room, 'triviaQuestions', list, 20);
  const second = prompts.drawFresh(room, 'triviaQuestions', list, 20);
  assert.deepEqual([...second].sort(), [...first].sort());
  assert.notDeepEqual(second, first, 'not the same questions in the same order');

  const small: { seen?: Record<string, string[]> } = { seen: { herdMentality: ['a', 'b', 'c'] } };
  const draw = prompts.drawFresh(small, 'herdMentality', ['a', 'b', 'c', 'd', 'e'], 4);
  assert.equal(new Set(draw).size, 4, 'no repeats within a draw');
  assert.deepEqual(draw.slice(0, 2).sort(), ['d', 'e'], 'the unseen ones first');
});

test('the household remembers what it has seen: a new room starts from it', async () => {
  const a = await engine.createRoom('quip-clash');
  await engine.updateRoom(a.roomCode, (s) => { prompts.drawFresh(s, 'bluffFacts', ['f1', 'f2', 'f3', 'f4'], 2); });
  const drawn = (await engine.getGameState(a.roomCode))!.seen!.bluffFacts;
  const b = await engine.createRoom('quip-clash');
  const next = (await engine.getGameState(b.roomCode))!;
  assert.deepEqual(next.seen?.bluffFacts, drawn, 'next week\'s party knows');
  const fresh = prompts.drawFresh(next, 'bluffFacts', ['f1', 'f2', 'f3', 'f4'], 2);
  assert.equal(fresh.some((f) => drawn.includes(f)), false);
  for (const r of [a, b]) await engine.processAction(r.roomCode, r.hostId, { type: 'CLOSE_ROOM' });
});

// ─── 12. Pause ────────────────────────────────────────────────────────────────

test('any timed phase can be paused (a kart race too), and resuming shifts registered timestamps', async () => {
  const spy = makeState('spyfall', 3);
  spy.phase = 'DISCUSSION';
  spy.hostData = { autoAdvanceAt: 10_000, autoAdvanceAction: 'CALL_VOTE', timerStart: 1000, miniGame: { revealAt: 5000 }, endsAt: 9000, shiftOnResume: ['miniGame.revealAt', 'endsAt'] };
  assert.equal(pause.canPause(spy), true, 'not only Trivia Death');
  pause.pauseGame(spy, 2000);
  pause.resumeGame(spy, 5000);
  assert.equal(spy.hostData.autoAdvanceAt, 13_000);
  assert.equal(spy.hostData.timerStart, 4000);
  assert.equal(spy.hostData.miniGame.revealAt, 8000);
  assert.equal(spy.hostData.endsAt, 12_000);

  const kart = makeState('kart-clash', 2);
  kart.phase = 'RACING';
  kart.hostData = {};
  assert.equal(pause.canPause(kart), true, 'no deadline, but its own clock can be held');
  pause.pauseGame(kart, 2000);
  pause.resumeGame(kart, 5000);
  assert.equal(kart.hostData.autoAdvanceAt, undefined, 'resuming doesn’t invent a deadline');
  kart.phase = 'TRACK_VOTE';
  kart.hostData = { autoAdvanceAt: 10_000, autoAdvanceAction: 'LOCK_TRACK_VOTE' };
  assert.equal(pause.canPause(kart), true);
});

// ─── 13. Study deck under the lock ────────────────────────────────────────────

test('setting a study deck while players join loses nobody', async () => {
  const { roomCode, hostId } = await engine.createRoom('trivia-death');
  const deck = [{ id: 'q', question: 'Q?', choices: ['a', 'b'], answer: [0] }] as never;
  await Promise.all([
    ...Array.from({ length: 6 }, (_, i) => engine.joinRoom(roomCode, `J${i}`)),
    engine.setStudyDeck(roomCode, deck, { count: 1, seconds: 20 }),
    ...Array.from({ length: 6 }, (_, i) => engine.joinRoom(roomCode, `K${i}`)),
  ]);
  const state = (await engine.getGameState(roomCode))!;
  assert.equal(state.playerOrder.length, 12);
  assert.equal(state.settings?.study?.count, 1);
  await engine.processAction(roomCode, hostId, { type: 'CLOSE_ROOM' });
});

// ─── 14. Phone countdowns ─────────────────────────────────────────────────────

test('countdowns of a minute or more read as m:ss', () => {
  assert.equal(pause.formatClock(457), '7:37');
  assert.equal(pause.formatClock(59.2), '1:00');
  assert.equal(pause.formatClock(45), '45s');
  assert.equal(pause.formatClock(-3), '0s');
});

test('a rounds pick belongs to its game: switching game clears it', async () => {
  const { roomCode, hostId } = await engine.createRoom('quip-clash');
  assert.equal((await engine.processAction(roomCode, hostId, { type: 'SET_QUIP_ROUNDS', rounds: 3 })).success, true);
  await engine.processAction(roomCode, hostId, { type: 'SWITCH_GAME', gameType: 'wavelength' });
  const state = (await engine.getGameState(roomCode))!;
  // Wavelength reads settings.rounds as "times each player is Psychic": a Quip pick of 3 made
  // everyone Psychic three times, and Herd played 3 questions instead of its 5.
  assert.equal(state.settings?.rounds, undefined);
  assert.equal(state.gameData.targetRounds, undefined);
});
