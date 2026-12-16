import test from 'node:test';
import { strict as assert } from 'node:assert';
import { makeState, markLeft, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let logic: typeof import('../lib/party/games/quip-clash').quipClashLogic;
let prompts: typeof import('../lib/party/prompts');
let playerStream: typeof import('../lib/party/player-stream');
let audience: typeof import('../lib/party/audience');

test.before(async () => {
  await useTempDataDir();
  ({ quipClashLogic: logic } = await import('../lib/party/games/quip-clash'));
  prompts = await import('../lib/party/prompts');
  playerStream = await import('../lib/party/player-stream');
  audience = await import('../lib/party/audience');
});

async function usePrompts(list: string[]) {
  await prompts.savePrompts(prompts.normalizePrompts({ quipClash: list, theFaker: ['x'], bracketBattles: ['y'] }));
}

async function answerAll(state: GameState, who = state.playerOrder) {
  for (const pid of who) {
    for (const i of [0, 1]) await logic.processAction(state, pid, { type: 'SUBMIT_ANSWER', promptIndex: i, answer: `${pid} answer ${i}` });
  }
}

const slotOf = (state: GameState, pid: string) => (state.gameData.slots[state.gameData.currentPromptIndex].indexOf(pid) === 0 ? 'a' : 'b');

/** Vote every non-author for the author in slot a until the round's matchups are done. */
async function playOutVotes(state: GameState) {
  for (let guard = 0; guard < 50 && state.phase === 'VOTING'; guard++) {
    const owners: string[] = state.gameData.promptOwners[state.gameData.currentPromptIndex];
    for (const pid of state.playerOrder) {
      if (!owners.includes(pid) && !state.players[pid].left) await logic.processAction(state, pid, { type: 'SUBMIT_VOTE', slot: 'a' });
    }
    if ((state.phase as string) === 'ROUND_RESULTS' && state.gameData.currentPromptIndex < state.gameData.prompts.length - 1) {
      await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
    }
  }
}

// The game hung forever (and saved the room every 250 ms) when a player left during the last
// results screen of a round: onStart returned early, leaving the expired timer to refire.
test('a round ending with fewer than 3 players ends the game instead of hanging', async () => {
  await usePrompts(['q1', 'q2', 'q3', 'q4', 'q5', 'q6']);
  const state = makeState('quip-clash', 3);
  state.settings = { rounds: 2 };
  await logic.onStart(state);
  await answerAll(state);
  await playOutVotes(state);
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.gameData.currentPromptIndex, state.gameData.prompts.length - 1, 'on the last results screen of round 1');

  markLeft(state, 'p2');
  const { autoAdvanceAction: type, autoAdvanceAt: deadline } = state.hostData;
  await logic.processAction(state, 'host', { type, deadline });
  assert.equal(state.phase, 'FINAL_RESULTS');
  assert.equal(state.hostData.autoAdvanceAt, undefined, 'no timer is left to refire');
});

test('a timer that fires and changes nothing ends the game rather than refiring', async () => {
  await usePrompts(['q1', 'q2', 'q3']);
  const state = makeState('quip-clash', 3);
  await logic.onStart(state);
  // Simulate a stale state where the timer's action can't apply.
  state.hostData.autoAdvanceAction = 'NEXT_PROMPT';
  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT', deadline: state.hostData.autoAdvanceAt });
  assert.equal(state.phase, 'FINAL_RESULTS');
});

// "Too slow!" filler answers used to go up for a vote, and could win it.
test('a matchup with one answer is won by forfeit, and one with none is skipped', async () => {
  await usePrompts(['q1', 'q2', 'q3']);
  const state = makeState('quip-clash', 3);
  await logic.onStart(state);
  // Prompt k belongs to players k and k-1: p0 owns prompts 0 and 1; p1 owns 1 and 2; p2 owns 2 and 0.
  await answerAll(state, ['p0']);
  await logic.processAction(state, 'host', { type: 'FORCE_VOTING' });

  assert.equal(state.phase, 'ROUND_RESULTS', 'no vote on a one-sided matchup');
  assert.equal(state.hostData.forfeit, 'p0');
  assert.equal(state.audienceVote ?? null, null, 'no audience poll either');
  assert.ok(!JSON.stringify(state.hostData).includes('Too slow'));
  assert.equal(state.players.p0.score, 500);

  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  assert.equal(state.gameData.currentPromptIndex, 1);
  assert.equal(state.hostData.forfeit, 'p0', 'prompt 1 is p0 against the silent p1');
  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  // Prompt 2 (p1 vs p2) had no answers: skipped straight into the next round.
  assert.equal(state.phase, 'PROMPTING');
  assert.equal(state.gameData.currentRound, 1);
});

// The bonus needed 3+ votes, impossible with 3 or 4 players (1 or 2 voters per matchup).
test('a clean sweep is a Quiplash at 4 players, unless the audience preferred the other answer', async () => {
  await usePrompts(['q1', 'q2', 'q3', 'q4']);
  const state = makeState('quip-clash', 4);
  await logic.onStart(state);
  await answerAll(state);
  assert.equal(state.phase, 'VOTING');
  const owners: string[] = state.gameData.promptOwners[0];
  const [winner] = owners;
  for (const pid of state.playerOrder.filter((p) => !owners.includes(p))) {
    await logic.processAction(state, pid, { type: 'SUBMIT_VOTE', slot: slotOf(state, winner) });
  }
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.hostData.quipLash, winner);
  assert.equal(state.players[winner].score, 2 * 500 + 2 * 250);

  // Next matchup: both voters agree, but the audience picked the other answer.
  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  const next: string[] = state.gameData.promptOwners[1];
  state.audience = { A1: { id: 'A1', name: 'Fan', connected: true, score: 0 } };
  const other = next[1];
  assert.ok(audience.recordAudienceVote(state, 'A1', slotOf(state, other)));
  for (const pid of state.playerOrder.filter((p) => !next.includes(p))) {
    await logic.processAction(state, pid, { type: 'SUBMIT_VOTE', slot: slotOf(state, next[0]) });
  }
  assert.equal(state.hostData.quipLash, null);
  assert.equal(state.hostData.audienceFavorite, other, 'the audience slot maps back to its author');
});

// Phones (and the audience poll) were sent the authors' player ids with the answers.
test('voting names slots, never authors, and a cast vote survives a refresh', async () => {
  await usePrompts(['q1', 'q2', 'q3', 'q4']);
  const state = makeState('quip-clash', 4);
  await logic.onStart(state);
  await answerAll(state);
  const owners: string[] = state.gameData.promptOwners[0];
  const voter = state.playerOrder.find((p) => !owners.includes(p))!;

  const shared = JSON.stringify({ phone: state.playerData[voter], tv: state.hostData, poll: state.audienceVote?.choices });
  for (const pid of owners) assert.ok(!shared.includes(`"${pid}"`), `author ${pid} is not named before the reveal`);
  assert.deepEqual(state.audienceVote?.choices.map((c) => c.id), ['a', 'b']);
  const pub = playerStream.buildPlayerPayload(state, voter).publicData;
  assert.ok(!JSON.stringify(pub).includes(`"${owners[0]}"`));

  await logic.processAction(state, voter, { type: 'SUBMIT_VOTE', votedForId: owners[0] });
  assert.equal(state.gameData.votes[0]?.[voter], undefined, 'a vote by player id is not accepted');
  await logic.processAction(state, voter, { type: 'SUBMIT_VOTE', slot: 'b' });
  assert.equal(state.gameData.votes[0][voter], state.gameData.slots[0][1]);
  assert.equal(state.playerData[voter].voted, 'b', 'the phone can show "Voted!" again after a refresh');
});

test('a player leaving stops the round waiting on them, and an author leaving mid-vote forfeits', async () => {
  await usePrompts(['q1', 'q2', 'q3', 'q4']);
  const state = makeState('quip-clash', 4);
  await logic.onStart(state);
  await answerAll(state, ['p0', 'p1', 'p2']);
  assert.equal(state.phase, 'PROMPTING');
  markLeft(state, 'p3');
  await logic.onPlayerLeft?.(state, 'p3');
  // Prompt 0 is p0 against p3, who left: p0 wins it by forfeit.
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.hostData.forfeit, 'p0');

  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  assert.equal(state.phase, 'VOTING', 'prompt 1: p0 against p1');
  const leaver = state.gameData.promptOwners[1][1];
  markLeft(state, leaver);
  await logic.onPlayerLeft?.(state, leaver);
  // Only 2 players are left now; the matchup is settled and the game can't go on.
  assert.equal(state.phase, 'ROUND_RESULTS');
  assert.equal(state.hostData.forfeit, state.gameData.promptOwners[1][0]);
  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  assert.equal(state.phase, 'FINAL_RESULTS');
});

test('a game never repeats a prompt while unused ones remain, whatever the room remembers', async () => {
  const list = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
  await usePrompts(list);
  const state = makeState('quip-clash', 3);
  state.settings = { rounds: 2 };
  await logic.onStart(state);
  const first: string[] = [...state.gameData.prompts];
  // The room's memory lists this round's prompts as the longest ago (as after a reshuffle or a trim).
  state.seen = { ...state.seen, quipClash: [...first, ...list.filter((p) => !first.includes(p))] };
  await answerAll(state);
  await playOutVotes(state);
  await logic.processAction(state, 'host', { type: 'NEXT_PROMPT' });
  assert.equal(state.phase, 'PROMPTING');
  assert.equal(state.gameData.currentRound, 1);
  const second: string[] = state.gameData.prompts;
  assert.deepEqual(second.filter((p) => first.includes(p)), [], `round 2 (${second}) reuses none of round 1 (${first})`);
});
