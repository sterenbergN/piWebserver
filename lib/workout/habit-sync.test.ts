import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWorkoutHabitDate } from './habit-sync';

test('resolveWorkoutHabitDate trusts localDate within 1 day of timestamp and falls back otherwise', () => {
  assert.equal(resolveWorkoutHabitDate('2026-05-10', '2026-05-11T04:00:00.000Z'), '2026-05-10');
  assert.equal(resolveWorkoutHabitDate('2026-05-01', '2026-05-11T04:00:00.000Z'), '2026-05-11');
  assert.equal(resolveWorkoutHabitDate(undefined, '2026-05-11T15:00:00.000Z'), '2026-05-11');
});
