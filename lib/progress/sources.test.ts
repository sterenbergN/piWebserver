import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { levelOf, noXp, totalXp, XP_SOURCES } from './sources';

test('the level counts every source', () => {
  const each = noXp();
  XP_SOURCES.forEach((s, i) => { each[s.key] = 10 ** i; });
  assert.equal(totalXp(each), 111111);
  assert.equal(levelOf(noXp()).level, 1);
  assert.equal(levelOf({ ...noXp(), workouts: 100 }).level, 2);
});

// A page adding sources up by hand is how they came to disagree.
test('no page works the level out by itself', () => {
  for (const file of ['app/today/page.tsx', 'app/daily/page.tsx', 'app/habits/page.tsx', 'app/chores/page.tsx', 'components/home/HomeWidgets.tsx', 'components/progress/LevelInfo.tsx', 'app/api/daily/leaderboard/route.ts']) {
    const source = fs.readFileSync(file, 'utf-8');
    assert.match(source, /levelOf\(/, file);
    assert.doesNotMatch(source, /levelFromXp/, file);
  }
});
