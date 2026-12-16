import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

type Trivia = typeof import('../lib/party/games/trivia-death');
let T: Trivia;
let logic: Trivia['triviaDeathLogic'];
let progress: typeof import('../lib/party/progress');
let playerStream: typeof import('../lib/party/player-stream');
let guides: typeof import('../lib/party/guides');

const MINI_GAMES = ['spin', 'math', 'password', 'memory', 'hotpotato', 'scramble', 'reaction', 'auction'];

test.before(async () => {
  await useTempDataDir();
  T = await import('../lib/party/games/trivia-death');
  logic = T.triviaDeathLogic;
  progress = await import('../lib/party/progress');
  playerStream = await import('../lib/party/player-stream');
  guides = await import('../lib/party/guides');
});

async function started(players = 4): Promise<GameState> {
  const state = makeState('trivia-death', players);
  await logic.onStart(state);
  return state;
}

/** Put `floor` on the Killing Floor playing `mg`. */
async function floorWith(state: GameState, mg: string, floor: string[]) {
  state.gameData.killingFloorPlayers = [...floor];
  if (typeof T.startKillingFloor === 'function') {
    T.startKillingFloor(state, mg as any);
    return;
  }
  // Older builds had no way to pick the mini-game: steer their random pick instead.
  state.phase = 'QUESTION_RESULTS';
  const real = Math.random;
  let first = true;
  Math.random = () => (first ? ((first = false), (MINI_GAMES.indexOf(mg) + 0.5) / MINI_GAMES.length) : real());
  try {
    await logic.processAction(state, 'host', { type: 'PROCEED_TO_KILLING_FLOOR' });
  } finally {
    Math.random = real;
  }
}

const resolve = (state: GameState) => logic.processAction(state, 'host', { type: 'FORCE_KILLING_FLOOR_RESOLVE' });
const act = (state: GameState, pid: string, answer?: unknown) => logic.processAction(state, pid, { type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer });

/** Chainsaw: move the "TAP!" to `msFromNow` (negative = it has already turned green). */
function revealIn(state: GameState, msFromNow: number) {
  const at = Date.now() + msFromNow;
  state.hostData.revealAt = at;
  if (state.gameData.killingFloorData) state.gameData.killingFloorData.revealAt = at;
}

async function deathRate(floorSize: number, mg: string, trials: number, play?: (s: GameState) => Promise<void>) {
  let deaths = 0;
  for (let t = 0; t < trials; t++) {
    const s = await started(4);
    await floorWith(s, mg, s.playerOrder.slice(0, floorSize));
    if (play) await play(s);
    if (s.phase === 'KILLING_FLOOR') await resolve(s);
    deaths += s.hostData.dead.filter((p: string) => p === 'p0').length;
  }
  return deaths / trials;
}

// ─── 1. A lone player can survive every mini-game ───────────────────────────

test('Trivia Death: the Wheel kills about 40% of spinners, alone or not', async () => {
  for (const n of [1, 2, 3]) {
    const rate = await deathRate(n, 'spin', 300);
    assert.ok(rate > 0.25 && rate < 0.55, `${n} on the floor: death rate ${rate}`);
  }
});

test('Trivia Death: a lone player never gets Hot Coffin; with 2–3 only the holder dies', async () => {
  for (let i = 0; i < 300; i++) {
    const s = await started(4);
    s.phase = 'QUESTION_RESULTS';
    s.gameData.killingFloorPlayers = ['p0'];
    await logic.processAction(s, 'host', { type: 'PROCEED_TO_KILLING_FLOOR' });
    assert.notEqual(s.gameData.killingFloorMiniGame, 'hotpotato', 'nobody to pass the coffin to');
  }
  for (const floor of [['p0', 'p1'], ['p0', 'p1', 'p2']]) {
    const s = await started(4);
    await floorWith(s, 'hotpotato', floor);
    const holder = s.gameData.hotPotatoHolder;
    await act(s, holder);
    const next = s.gameData.hotPotatoHolder;
    assert.notEqual(next, holder, 'the coffin moves on');
    await resolve(s);
    assert.deepEqual(s.hostData.dead, [next]);
  }
});

test('Trivia Death: Chainsaw alone — tap within a second of the green to live', async () => {
  const cases: [string, number | null, boolean][] = [
    ['taps right after the green', -50, true],
    ['taps before the green', 5000, false],
    ['taps two seconds late', -2000, false],
    ['never taps', null, false],
  ];
  for (const [what, reveal, lives] of cases) {
    const s = await started(4);
    await floorWith(s, 'reaction', ['p0']);
    if (reveal !== null) {
      revealIn(s, reveal);
      await act(s, 'p0');
    }
    if (s.phase === 'KILLING_FLOOR') await resolve(s);
    assert.equal(s.hostData.dead.includes('p0'), !lives, what);
  }
});

test('Trivia Death: Chainsaw with 2–3 — early taps and no-shows die, else only the slowest', async () => {
  // Two tap in time: the slower dies.
  let s = await started(4);
  await floorWith(s, 'reaction', ['p0', 'p1']);
  revealIn(s, -100);
  await act(s, 'p1');
  await new Promise((r) => setTimeout(r, 5));
  await act(s, 'p0');
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  assert.deepEqual(s.hostData.dead, ['p0']);

  // One jumps the gun: only they die.
  s = await started(4);
  await floorWith(s, 'reaction', ['p0', 'p1']);
  revealIn(s, 5000);
  await act(s, 'p0');
  revealIn(s, -100);
  await act(s, 'p1');
  assert.deepEqual(s.hostData.dead, ['p0'], 'a tap before the green is not a win');

  // Three: two tap in time, one never does — only the no-show dies.
  s = await started(4);
  await floorWith(s, 'reaction', ['p0', 'p1', 'p2']);
  revealIn(s, -100);
  await act(s, 'p0');
  await act(s, 'p1');
  await resolve(s);
  assert.deepEqual(s.hostData.dead, ['p2']);
});

test('Trivia Death: Chainsaw tells the phones when to turn green, and a pause moves it', async () => {
  const s = await started(4);
  await floorWith(s, 'reaction', ['p0']);
  const revealAt = s.hostData.revealAt;
  assert.ok(revealAt >= s.hostData.timerStart + 2000, 'never green before the clock starts');
  assert.ok(revealAt <= s.hostData.autoAdvanceAt - 3000, 'time left to tap');
  assert.deepEqual(s.hostData.shiftOnResume, ['revealAt']);
  assert.equal(playerStream.buildPlayerPayload(s, 'p0').publicData.revealAt, revealAt);
});

test('Trivia Death: Grim Auction — alone you beat a secret price; a full tie kills one', async () => {
  // Alone: bid at least the reserve.
  for (const [bidShare, lives] of [[1, true], [0, false]] as const) {
    const s = await started(4);
    s.gameData.money.p0 = 1000;
    await floorWith(s, 'auction', ['p0']);
    await act(s, 'p0', 1000 * bidShare);
    assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
    assert.equal(s.hostData.dead.includes('p0'), !lives, `bid ${1000 * bidShare}`);
    assert.ok(s.hostData.reserve >= 200 && s.hostData.reserve <= 600, 'the price is 20–60% of their cash');
  }
  // Two: the lower bid dies; a tie kills exactly one.
  let s = await started(4);
  await floorWith(s, 'auction', ['p0', 'p1']);
  await act(s, 'p0', 100);
  await act(s, 'p1', 200);
  assert.deepEqual(s.hostData.dead, ['p0']);
  for (let i = 0; i < 20; i++) {
    s = await started(4);
    await floorWith(s, 'auction', ['p0', 'p1', 'p2']);
    for (const p of ['p0', 'p1', 'p2']) await act(s, p, 0);
    assert.equal(s.hostData.dead.length, 1, 'all bidding nothing doesn\'t get everyone off');
  }
  // Three: everyone tied at the bottom dies.
  s = await started(4);
  await floorWith(s, 'auction', ['p0', 'p1', 'p2']);
  await act(s, 'p0', 0);
  await act(s, 'p1', 0);
  await act(s, 'p2', 300);
  assert.deepEqual(s.hostData.dead.sort(), ['p0', 'p1']);
  assert.equal(s.gameData.money.p2, 200, 'bids are spent');
});

// ─── 2. Russian Roulette ────────────────────────────────────────────────────

test('Trivia Death: Russian Roulette picks a door for anyone who doesn\'t', async () => {
  const rate = await deathRate(2, 'password', 500);
  assert.ok(rate > 0.1 && rate < 0.32, `an idle player dies about 1 time in 5 (${rate})`);
});

// ─── 4. Séance ──────────────────────────────────────────────────────────────

test('Trivia Death: the Séance shows its symbols, hides them, then asks where one was', async () => {
  const s = await started(4);
  await floorWith(s, 'memory', ['p0', 'p1']);
  const grid: string[] = s.hostData.grid;
  assert.equal(new Set(grid).size, 6, 'six different symbols, so "where" has one answer');
  assert.deepEqual(playerStream.buildPlayerPayload(s, 'p0').publicData.grid, grid);
  assert.equal(s.hostData.autoAdvanceAction, 'SEANCE_HIDE');

  await act(s, 'p0', s.gameData.killingFloorData.targetIndex);
  assert.equal(s.gameData.killingFloorAnswers.p0, undefined, 'no answering while the symbols show');

  await logic.processAction(s, 'host', { type: 'SEANCE_HIDE' });
  assert.equal(s.hostData.grid, undefined, 'the TV hides them');
  assert.equal(playerStream.buildPlayerPayload(s, 'p0').publicData.grid, undefined, 'so do the phones');
  assert.equal(s.playerData.p0.grid, undefined);
  const { targetIndex, target } = s.gameData.killingFloorData;
  assert.equal(s.hostData.seanceTarget, target);

  await act(s, 'p0', targetIndex);
  await act(s, 'p1', target); // pasting the symbol isn't a tile
  await resolve(s);
  assert.deepEqual(s.hostData.dead, ['p1']);
  assert.deepEqual(s.hostData.survived, ['p0']);
});

// ─── 3/11. Title card and timers ────────────────────────────────────────────

test('Trivia Death: a mini-game\'s clock starts after the TV\'s title card, the same on TV and phones', async () => {
  const s = await started(4);
  const before = Date.now();
  await floorWith(s, 'math', ['p0']);
  const { timerStart, timerDuration, autoAdvanceAt } = s.hostData;
  assert.ok(timerStart >= before + T.TITLE_CARD_MS, 'the 2.6 s card isn\'t taken out of the 10 s');
  assert.equal(autoAdvanceAt, timerStart + timerDuration * 1000);
  assert.equal(timerDuration, 10);
  assert.equal(s.playerData.p0.timerStart, timerStart);
  assert.equal(playerStream.buildPlayerPayload(s, 'p0').timerStart, timerStart);
});

// ─── 5. Players who left ────────────────────────────────────────────────────

test('Trivia Death: someone who left is never sent to the Killing Floor, and nobody waits on them', async () => {
  let s = await started(4);
  markLeft(s, 'p3');
  const q = s.gameData.questions[0];
  for (const p of ['p0', 'p1', 'p2']) await logic.processAction(s, p, { type: 'SUBMIT_TRIVIA_ANSWER', answer: q.answer });
  assert.equal(s.phase, 'QUESTION_RESULTS');
  assert.deepEqual(s.gameData.killingFloorPlayers, []);

  // Leaving mid-question: the others have answered, so it reveals.
  s = await started(4);
  for (const p of ['p0', 'p1', 'p2']) await logic.processAction(s, p, { type: 'SUBMIT_TRIVIA_ANSWER', answer: 0 });
  markLeft(s, 'p3');
  await logic.onPlayerLeft(s, 'p3');
  assert.equal(s.phase, 'QUESTION_RESULTS');

  // Leaving the Killing Floor: dropped from it, and the rest resolve.
  s = await started(4);
  await floorWith(s, 'scramble', ['p0', 'p1']);
  await act(s, 'p0', s.gameData.killingFloorData.word);
  markLeft(s, 'p1');
  await logic.onPlayerLeft(s, 'p1');
  assert.equal(s.phase, 'KILLING_FLOOR_RESULTS');
  assert.deepEqual(s.hostData.killingFloorPlayers, ['p0']);
  assert.deepEqual(s.hostData.dead, []);
});

// ─── 6. Final Escape ────────────────────────────────────────────────────────

async function toEscape(s: GameState) {
  s.gameData.round = s.gameData.totalRounds;
  s.phase = 'KILLING_FLOOR_RESULTS';
  await logic.processAction(s, 'host', { type: 'NEXT_TRIVIA_ROUND' });
}

test('Trivia Death: the Final Escape starts 0–2 steps in by cash, ghosts one back', async () => {
  const s = await started(4);
  s.gameData.money = { p0: 500, p1: 1000, p2: 1500, p3: 3000 };
  s.gameData.playerStatuses.p3 = 'ghost';
  await toEscape(s);
  assert.equal(s.phase, 'FINAL_ESCAPE');
  assert.equal(T.ESCAPE_STEPS, 5);
  assert.deepEqual(s.gameData.escapeProgress, { p0: 0, p1: 1, p2: 1, p3: 1 }, 'the ghost would have started on 2');
});

test('Trivia Death: each escape question gets a results beat, and the first out is crowned', async () => {
  const s = await started(3);
  s.gameData.money = { p0: 500, p1: 600, p2: 2000 };
  await toEscape(s);
  assert.equal(s.gameData.escapeProgress.p2, 2);

  // Question 1: the leader gets it wrong. The answer and the moves show; nobody has won.
  let q = s.gameData.currentEscapeQuestion;
  await logic.processAction(s, 'p0', { type: 'SUBMIT_ESCAPE_ANSWER', answer: q.answer });
  await logic.processAction(s, 'p1', { type: 'SUBMIT_ESCAPE_ANSWER', answer: (q.answer + 1) % 4 });
  await logic.processAction(s, 'p2', { type: 'SUBMIT_ESCAPE_ANSWER', answer: (q.answer + 1) % 4 });
  assert.equal(s.phase, 'ESCAPE_RESULTS');
  assert.equal(s.hostData.correctAnswer, q.answer);
  assert.equal(s.hostData.escapeMoves.p0.delta, 1);
  assert.equal(s.hostData.escapeMoves.p2.delta, 0);
  assert.equal(s.hostData.winnerId, null);
  assert.equal(playerStream.buildPlayerPayload(s, 'p0').publicData.correctAnswer, q.answer);

  // The leader answers right until they reach the door.
  let questions = 1;
  while (s.phase === 'ESCAPE_RESULTS' && !s.hostData.winnerId) {
    await logic.processAction(s, 'host', { type: 'NEXT_ESCAPE_STEP' });
    assert.equal(s.phase, 'FINAL_ESCAPE');
    questions++;
    q = s.gameData.currentEscapeQuestion;
    await logic.processAction(s, 'p2', { type: 'SUBMIT_ESCAPE_ANSWER', answer: q.answer });
    await logic.processAction(s, 'host', { type: 'FORCE_ESCAPE_ADVANCE' });
  }
  assert.equal(questions, 4, 'from step 2, three right answers reach step 5');
  assert.equal(s.hostData.winnerId, 'p2');
  assert.equal(s.playerData.p2.phase, 'ESCAPED', 'the winner\'s phone says so');
  assert.equal(s.playerData.p0.winnerName, s.players.p2.name, 'and everyone else\'s');
  assert.equal(s.gameData.money.p2, 2000 + 3 * T.ESCAPE_CORRECT_CASH + T.ESCAPE_WIN_BONUS);

  await logic.processAction(s, 'host', { type: 'NEXT_ESCAPE_STEP' });
  assert.equal(s.phase, 'FINAL_RESULTS');
  assert.equal(s.hostData.winnerId, 'p2');
});

// ─── 7. Rules text ──────────────────────────────────────────────────────────

test('Trivia Death: the rules say what the game does', async () => {
  const s = await started(3);
  const g = guides.GAME_GUIDES['trivia-death'];
  assert.ok(g.rounds.includes(String(s.gameData.totalRounds)), g.rounds);
  const text = [...g.steps, ...g.scoring, g.tip].join(' ');
  assert.ok(text.includes(`$${T.ESCAPE_WIN_BONUS.toLocaleString('en-US')}`), 'the escape bonus');
  assert.ok(text.includes(`${T.ESCAPE_STEPS} steps`), 'the escape length');
  assert.ok(/Ghosts start one step back/.test(text), 'what being a ghost costs in the escape');
});

// ─── 8. Waiting-on list ─────────────────────────────────────────────────────

test('Trivia Death: nobody is "waited on" in the Wheel or Hot Coffin; Auction counts bids', async () => {
  for (const mg of ['spin', 'hotpotato']) {
    const s = await started(4);
    await floorWith(s, mg, ['p0', 'p1']);
    assert.deepEqual(progress.computeWaitingOnNames(s), [], mg);
  }
  const s = await started(4);
  await floorWith(s, 'auction', ['p0', 'p1']);
  await act(s, 'p0', 10);
  assert.equal(progress.isPlayerDone(s, 'p0'), true);
  assert.deepEqual(progress.computeWaitingOnNames(s), [s.players.p1.name]);
});

// ─── 9. Study deck order ────────────────────────────────────────────────────

test('Trivia Death: a study deck is shuffled each game, so Play Again doesn\'t repeat it', async () => {
  const deck = Array.from({ length: 20 }, (_, i) => ({ question: `Q${i}?`, choices: ['a', 'b', 'c', 'd'], answer: 0, studyId: `s${i}`, choiceMap: [0, 1, 2, 3] }));
  const orders = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const s = makeState('trivia-death', 3);
    s.studyDeck = deck;
    await logic.onStart(s);
    orders.add(s.gameData.questions.map((q: { question: string }) => q.question).join());
    assert.equal(s.gameData.questions.length, 20);
  }
  assert.ok(orders.size > 1, 'the order changes between games');
  assert.equal(deck[0].question, 'Q0?', 'the room\'s deck itself is left alone');
});
