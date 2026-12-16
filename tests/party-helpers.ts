// Shared setup for party game tests (tests/party-*.test.ts).
//
// Prompt and room storage are fixed to process.cwd()/.data when their modules load, so a test
// must move to a temp folder first and only then import the game modules:
//
//   let logic: typeof import('../lib/party/games/spyfall').spyfallLogic;
//   test.before(async () => {
//     await useTempDataDir();
//     ({ spyfallLogic: logic } = await import('../lib/party/games/spyfall'));
//   });

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { GameState } from '../lib/party/types';

/** Run the rest of this test file in a fresh temp folder, so no test touches the real .data. */
export async function useTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'party-test-'));
  process.chdir(dir);
  return dir;
}

/** A room in the lobby with `count` connected players p0…p(count-1). */
export function makeState(gameType: GameState['gameType'], count: number): GameState {
  const players: GameState['players'] = {};
  const playerOrder: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = `p${i}`;
    players[id] = { id, name: `Player ${i}`, score: 0, connected: true, avatarColor: '#fff', avatar: '🦊' };
    playerOrder.push(id);
  }
  return { roomCode: 'ABCD', gameType, phase: 'LOBBY', players, playerOrder, hostId: 'host', hostData: {}, playerData: {}, gameData: {}, updatedAt: 0 };
}

/** Mark a player as having left mid-game, the way the engine does. */
export function markLeft(state: GameState, pid: string) {
  state.players[pid].left = true;
  state.players[pid].connected = false;
}
