// Arcade scores: signed in they're the account's, signed out they're a guest's name, and the old
// name-only files still count.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import { useTempDataDir } from './party-helpers';

let scores: typeof import('../lib/games/scores');
let dir = '';
const ANA = 'acct-ana-secret';
const LONG = 'acct-long-secret';
const OLD = [{ name: 'Dad', score: 900, date: '2025-01-01T00:00:00.000Z' }, { name: 'Ana', score: 300, date: '2025-01-02T00:00:00.000Z' }];

const named = (file: string) => path.join(dir, 'public', 'uploads', 'leaderboard', file);
const setUsers = (users: { id: string; username: string }[]) => fs.writeFile(path.join(dir, '.data', 'workouts', 'users.json'), JSON.stringify({ users }));

test.before(async () => {
  dir = await useTempDataDir();
  scores = await import('../lib/games/scores');
});
test.beforeEach(async () => {
  await fs.rm(path.join(dir, '.data', 'arcade'), { recursive: true, force: true });
  await fs.rm(path.join(dir, 'public'), { recursive: true, force: true });
  await fs.mkdir(path.join(dir, '.data', 'workouts'), { recursive: true });
  await fs.mkdir(path.dirname(named('x')), { recursive: true });
  await fs.writeFile(named('leaderboard.json'), JSON.stringify(OLD));
  await setUsers([{ id: ANA, username: 'Ana' }, { id: LONG, username: 'A very long username indeed' }]);
});

test('old files are still read, unchanged, and an old entry under a username isn’t the account’s', async () => {
  const board = await scores.loadBoard('snake', ANA);
  assert.deepEqual(board, { leaderboard: OLD, best: 0 });
  assert.deepEqual((await scores.loadBoards(null)).snake.leaderboard, OLD);
  await scores.saveScore({ game: 'snake', score: 500, userId: ANA });
  assert.deepEqual(JSON.parse(await fs.readFile(named('leaderboard.json'), 'utf8')), OLD);
});

test('signed in: saved under the username whatever name is sent, and only your best counts', async () => {
  const first = await scores.saveScore({ game: 'snake', score: 500, userId: ANA, name: 'Dad' });
  assert.deepEqual(first.leaderboard.map((e) => [e.name, e.score, e.you ?? false]), [['Dad', 900, false], ['Ana', 500, true], ['Ana', 300, false]]);
  assert.deepEqual([first.improved, first.record, first.best], [true, false, 500]);
  const worse = await scores.saveScore({ game: 'snake', score: 400, userId: ANA });
  assert.deepEqual([worse.improved, worse.record, worse.best], [false, false, 500]);
  const top = await scores.saveScore({ game: 'snake', score: 1000, userId: ANA });
  assert.deepEqual([top.improved, top.record], [true, true]);
  assert.equal(top.leaderboard.filter((e) => e.you).length, 1);
});

test('your own best is kept when it’s nowhere near the top 10', async () => {
  await fs.writeFile(named('leaderboard-flap.json'), JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, score: 50 + i, date: '2025' }))));
  const saved = await scores.saveScore({ game: 'flap', score: 3, userId: ANA });
  assert.equal(saved.leaderboard.length, 10);
  assert.ok(!saved.leaderboard.some((e) => e.you));
  assert.equal((await scores.loadBoard('flap', ANA)).best, 3);
  assert.equal((await scores.loadBoard('flap', null)).best, 0);
});

test('a guest is marked as one and can’t use an account’s username, however it’s written', async () => {
  const saved = await scores.saveScore({ game: 'snake', score: 700, userId: null, name: ' Zoe ' });
  assert.deepEqual(saved.leaderboard[1], { name: 'Zoe', score: 700, date: saved.leaderboard[1].date, guest: true });
  for (const name of ['Ana', 'ANA', ' a n a ', 'Ａｎａ', 'An\u200Ba', 'Àna', 'A very long username indeed', 'a very long username']) {
    await assert.rejects(scores.saveScore({ game: 'snake', score: 700, userId: null, name }), /belongs to an account/, name);
  }
  for (const name of ['', '   ', '\u200B', undefined, 7]) {
    await assert.rejects(scores.saveScore({ game: 'snake', score: 700, userId: null, name }), /Enter a name/);
  }
  assert.equal((await scores.loadBoard('snake', null)).leaderboard.length, 3);
});

test('a score no real game gives is refused, signed in or not', async () => {
  for (const userId of [ANA, null]) {
    for (const score of [0, -10, 5.5, '500', NaN, 1e12, 501]) {
      await assert.rejects(scores.saveScore({ game: 'snake', score, userId, name: 'Zoe' }), /doesn’t look right/, String(score));
    }
  }
});

test('the first score at a game isn’t a record: there was nobody to beat', async () => {
  assert.equal((await scores.saveScore({ game: 'flap', score: 3, userId: ANA })).record, false);
  assert.equal((await scores.saveScore({ game: 'flap', score: 4, userId: null, name: 'Zoe' })).record, true);
});

test('no account id is ever sent, and a rename shows at once', async () => {
  await scores.saveScore({ game: 'snake', score: 500, userId: ANA });
  assert.doesNotMatch(JSON.stringify([await scores.loadBoard('snake', ANA), await scores.loadBoards(LONG), await scores.saveScore({ game: 'snake', score: 600, userId: ANA })]), /acct-/);
  await setUsers([{ id: ANA, username: 'Annie' }]);
  assert.equal((await scores.loadBoard('snake', ANA)).leaderboard.find((e) => e.you)!.name, 'Annie');
});

test('a deleted account’s bests go, an export has only your own, and backups keep them', async () => {
  await scores.saveScore({ game: 'snake', score: 500, userId: ANA });
  await scores.saveScore({ game: 'flap', score: 9, userId: LONG });
  assert.deepEqual(Object.keys(await scores.ownArcadeBests(ANA)), ['snake']);
  const { collectAccountItems } = await import('../lib/account-export');
  assert.ok((await collectAccountItems(ANA)).some((i) => i.entry === 'arcade-bests.json'));
  const { collectBackupFiles } = await import('../lib/backup');
  assert.ok((await collectBackupFiles(false)).includes('.data/arcade/bests.json'));

  await scores.forgetArcadeScores(ANA);
  assert.doesNotMatch(await fs.readFile(path.join(dir, '.data', 'arcade', 'bests.json'), 'utf8'), new RegExp(ANA));
  assert.deepEqual(await scores.ownArcadeBests(ANA), {});
  assert.equal((await scores.loadBoard('flap', LONG)).best, 9);
});
