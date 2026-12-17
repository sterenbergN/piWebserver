import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

const repo = process.cwd();
let cc: typeof import('../lib/party/games/clue-crew');
let words: typeof import('../lib/party/clue-words');
let ai: typeof import('../lib/party/clue-ai');
let views: typeof import('../components/party/ClueCrewViews');
let playerStream: typeof import('../lib/party/player-stream');

test.before(async () => {
  await useTempDataDir();
  cc = await import('../lib/party/games/clue-crew');
  words = await import('../lib/party/clue-words');
  ai = await import('../lib/party/clue-ai');
  views = await import('../components/party/ClueCrewViews');
  playerStream = await import('../lib/party/player-stream');
});

const act = (state: GameState, pid: string, action: Record<string, unknown>) => cc.clueCrewLogic.processAction(state, pid, action);
const leave = async (state: GameState, pid: string) => { markLeft(state, pid); await cc.clueCrewLogic.onPlayerLeft(state, pid); };

async function begun(count = 4): Promise<GameState> {
  const state = makeState('clue-crew', count);
  await cc.clueCrewLogic.onStart(state);
  assert.equal(state.phase, 'TEAMS');
  await act(state, 'host', { type: 'BEGIN_CLUES' });
  assert.equal(state.phase, 'CLUE');
  return state;
}

function turn(state: GameState) {
  const d = state.gameData;
  const team = d.turnTeam as 0 | 1;
  const giver: string = d.givers[team];
  const cards = (owner: unknown) => d.board.map((c: any, i: number) => (c.owner === owner && !c.revealed ? i : -1)).filter((i: number) => i >= 0);
  return { team, giver, guessers: d.teams[team].filter((p: string) => p !== giver) as string[], ours: cards(team) as number[], theirs: cards(team === 0 ? 1 : 0) as number[] };
}

test('the AI’s clue stays hidden during play and is revealed at the end, Humans vs Machine', async () => {
  const state = await begun();
  const t = turn(state);
  await act(state, t.giver, { type: 'SUBMIT_CLUE', clue: 'qwfp', count: 2 });
  const ours = t.ours.map((i) => state.gameData.board[i].word);
  // As if the AI answered: a clue for three of the team's words.
  state.gameData.history[0].ai = { status: 'done', clue: { clue: 'ZEPHYRQ', count: 3, words: ours.slice(0, 3) } };
  for (const i of t.ours.slice(0, 2)) await act(state, t.guessers[0], { type: 'SUBMIT_PICK', index: i });
  await act(state, t.guessers[0], { type: 'SUBMIT_PICK', index: t.ours[2] }); // the bonus guess lands too
  await act(state, t.guessers[0], { type: 'SUBMIT_PICK', index: t.theirs[0] });
  assert.equal(state.phase, 'TURN_RESULT');
  assert.deepEqual(state.hostData.result.ai, { ready: true }, 'only that it has a clue');
  const other = state.gameData.teams[1 - t.team][0];
  assert.ok(!JSON.stringify(playerStream.buildPlayerPayload(state, other).publicData).includes('ZEPHYRQ'));

  // Like with like: 3 found for a clue of 2 scores 2 (the bonus guess isn't this clue's), against the AI's 3.
  const rec = state.gameData.history[0];
  assert.equal(cc.humanScore(rec), 2);
  assert.equal(cc.aiScore(rec), 3);
  assert.equal(cc.versus(rec), 'ai');
  assert.equal(cc.versus({ ...rec, count: 3 }), 'human', 'a clue of 3 that finds 3 ties the AI and takes it');

  // Game over: the whole table.
  await act(state, 'host', { type: 'NEXT_TURN' });
  const t2 = turn(state);
  await act(state, t2.giver, { type: 'SUBMIT_CLUE', clue: 'qwfp', count: 1 });
  const trap = state.gameData.board.findIndex((c: any) => c.owner === 'trap');
  await act(state, t2.guessers[0], { type: 'SUBMIT_PICK', index: trap });
  assert.equal(state.phase, 'GAME_OVER');
  const row = state.hostData.history[0];
  assert.equal(row.ai.clue, 'ZEPHYRQ');
  assert.deepEqual(row.ai.words, ours.slice(0, 3));
  assert.equal(row.vs, 'ai');
  assert.deepEqual(state.hostData.versus, { humans: 0, machine: 1 });
  const html = renderToStaticMarkup(createElement(views.ClueCrewHost, { state: { phase: state.phase, hostData: state.hostData, players: state.players }, secondsLeft: null, pct: 0, sendAction: () => {} }));
  assert.match(html, /Humans vs Machine/);
});

test('a clue-giver whose phone locks stays the giver; one who leaves is replaced and never guesses', async () => {
  const state = await begun(6);
  const t = turn(state);
  // Their phone has been locked for 30 s.
  state.players[t.giver].connected = false;
  state.players[t.giver].disconnectedAt = Date.now() - 30_000;
  await act(state, 'host', { type: 'CLUE_TIMEOUT' });
  await act(state, 'host', { type: 'NEXT_TURN' });
  await act(state, 'host', { type: 'CLUE_TIMEOUT' });
  await act(state, 'host', { type: 'NEXT_TURN' });
  assert.equal(state.gameData.givers[t.team], t.giver, 'a locked phone isn’t a reason to hand the key to someone else');

  // Now they really leave: a teammate takes over, and if the old giver comes back they only watch.
  await leave(state, t.giver);
  assert.notEqual(state.gameData.givers[t.team], t.giver);
  state.players[t.giver].left = false;
  state.players[t.giver].connected = true;
  const g = state.gameData.givers[t.team];
  await act(state, g, { type: 'SUBMIT_CLUE', clue: 'qwfp', count: 1 });
  assert.equal(state.phase, 'GUESSING');
  assert.ok(!state.hostData.guessers.includes(t.giver), 'someone who has seen the key never guesses');
  assert.equal(state.playerData[t.giver].phase, 'WATCH');
  assert.equal(state.playerData[t.giver].sawKey, true);
});

test('nobody sees the key while crews are being picked', async () => {
  const state = makeState('clue-crew', 4);
  await cc.clueCrewLogic.onStart(state);
  for (const pid of state.playerOrder) assert.equal(state.playerData[pid].key, null);
});

test('everyday clues are allowed; board words, their endings and compounds are not', () => {
  const ok: [string, string][] = [
    ['OPEN', 'Pen'], ['POLICE', 'Ice'], ['JUICE', 'Ice'], ['PRICE', 'Ice'], ['PLANET', 'Net'], ['ART', 'Dart'], ['ART', 'Party'],
    ['FLIGHT', 'Light'], ['SEA', 'Seal'], ['CAR', 'Carpet'], ['HOT', 'Hotel'], ['NIGHT', 'Knight'], ['BOWL', 'Bow'], ['ELBOW', 'Bow'],
    ['FELINE', 'Line'], ['PANTRY', 'Ant'],
  ];
  for (const [clue, word] of ok) assert.equal(words.clueProblem(clue, [word]), null, `${clue} with ${word} on the board`);
  const refused: [string, string][] = [
    ['WHALE', 'Whale'], ['CREAM', 'Ice Cream'], ['WHALES', 'Whale'], ['WHALE', 'Whales'], ['DANCING', 'Dance'], ['RUNNER', 'Run'],
    ['PARTIES', 'Party'], ['BOXES', 'Box'], ['ICY', 'Ice'], ['JUMPED', 'Jump'], ['FIREMAN', 'Fire'], ['SPACESHIP', 'Ship'],
    ['STAR', 'Starfish'], ['RAINBOW', 'Rain'],
  ];
  for (const [clue, word] of refused) assert.ok(words.clueProblem(clue, [word]), `${clue} must be refused with ${word} on the board`);
});

test('an AI clue that breaks the rules files no "could not be read" ticket; an unreadable reply does', async () => {
  const board = { ours: ['Whale', 'Ship'], theirs: ['Bank'], blanks: ['Owl'], trap: 'Shark', used: [] };
  assert.deepEqual(ai.parseAiClue('{"clue": "whales", "words": ["Whale"]}', board), { problem: 'refused' });
  assert.deepEqual(ai.parseAiClue('OCEAN 2', board), { problem: 'unreadable' });
  const owner = { key: 'test-owner', who: { userId: null, isAdmin: true } };
  const pending = () => [...(globalThis as any).__autoTickets?.pending?.values?.() ?? []].map((p: any) => p.issue.title as string);
  try {
    ai.setClueAiRunner(async () => '{"clue": "whales", "count": 1, "words": ["Whale"]}');
    assert.equal(await ai.askAiForClue(board, owner), null);
    ai.setClueAiRunner(async () => 'I would say OCEAN');
    assert.equal(await ai.askAiForClue(board, owner), null);
    for (let i = 0; i < 200 && !pending().length; i++) await new Promise((r) => setTimeout(r, 5));
    // The unreadable reply was filed (and filed after the refused one would have been).
    assert.deepEqual(pending().filter((t) => /AI party clue/.test(t)), ['AI party clue reply could not be read']);
  } finally {
    ai.setClueAiRunner(null);
  }
});

test('a team with no guessers left passes straight away instead of waiting out the clock', async () => {
  const state = await begun(4);
  const t = turn(state);
  await leave(state, t.guessers[0]);
  assert.equal(state.phase, 'CLUE');
  await act(state, t.giver, { type: 'SUBMIT_CLUE', clue: 'qwfp', count: 1 });
  assert.equal(state.phase, 'TURN_RESULT', 'no 150 s wait for guesses nobody can make');
  await act(state, 'host', { type: 'NEXT_TURN' });
  await act(state, 'host', { type: 'CLUE_TIMEOUT' });
  await act(state, 'host', { type: 'NEXT_TURN' });
  assert.equal(state.gameData.turnTeam, t.team);
  assert.equal(state.phase, 'TURN_RESULT', 'their next turn passes at once');
  assert.match(state.hostData.result.outcome, /nobody left to guess/);
});

test('phone cards stay at 0.8rem or more', () => {
  const css = fs.readFileSync(path.join(repo, 'app/party/party.css'), 'utf8');
  const sizes = [...css.matchAll(/\.cc-board\.compact \.cc-card[^{]*\{[^}]*font-size:\s*([\d.]+)rem/g)].map((m) => Number(m[1]));
  // The last rule wins: the wave-1 override.
  assert.ok(sizes.length);
  assert.ok(sizes.at(-1)! >= 0.8, `last compact card size ${sizes.at(-1)}rem`);
});

test('the phone says "2 of your 3 guessers", and moving people keeps the board from starting itself', async () => {
  const state = await begun(8);
  const t = turn(state);
  await act(state, t.giver, { type: 'SUBMIT_CLUE', clue: 'qwfp', count: 1 });
  const me = t.guessers[0];
  const pay = playerStream.buildPlayerPayload(state, me);
  const html = renderToStaticMarkup(createElement(views.ClueCrewPhone, {
    phase: state.phase, pd: pay.data, hd: pay.publicData, players: state.players, meId: me, isVip: false,
    sendAction: async () => true, sendHostAction: async () => true,
  }));
  assert.match(html, /2 of your 3 guessers agree/);

  const teams = makeState('clue-crew', 6);
  await cc.clueCrewLogic.onStart(teams);
  teams.hostData.autoAdvanceAt = Date.now() + 3000; // 3 s from starting on its own
  await act(teams, 'host', { type: 'SWAP_TEAM', targetId: teams.gameData.teams[0][1] });
  assert.ok(teams.hostData.autoAdvanceAt - Date.now() >= 19_000, 'the clock goes back to 20 s while the host is busy');
});

test('players leaving: a giver mid-clue is replaced, a team that empties loses, crews rebalance before the board', async () => {
  const state = await begun(6);
  const t = turn(state);
  await leave(state, t.giver);
  assert.equal(state.phase, 'CLUE');
  assert.notEqual(state.hostData.giverId, t.giver);
  assert.equal(state.playerData[state.hostData.giverId].phase, 'CLUE');

  const other = (1 - t.team) as 0 | 1;
  for (const pid of [...state.gameData.teams[other]]) await leave(state, pid);
  assert.equal(state.phase, 'GAME_OVER');
  assert.equal(state.gameData.winner, t.team);

  const lobby = makeState('clue-crew', 4);
  await cc.clueCrewLogic.onStart(lobby);
  const [a, b] = lobby.gameData.teams[0];
  await leave(lobby, lobby.gameData.givers[0] === a ? a : b);
  assert.equal(lobby.gameData.teams[0].filter((p: string) => !lobby.players[p].left).length, 1, 'only two a side to start, so nobody can move');
  const big = makeState('clue-crew', 6);
  await cc.clueCrewLogic.onStart(big);
  const giver0 = big.gameData.givers[0];
  for (const pid of big.gameData.teams[0].filter((p: string) => p !== giver0).slice(0, 2)) await leave(big, pid);
  await leave(big, giver0);
  const left0 = big.gameData.teams[0].filter((p: string) => !big.players[p].left);
  assert.ok(left0.length >= 1);
  assert.ok(!big.players[big.gameData.givers[0]].left, 'the crew got a giver who is here');
});
