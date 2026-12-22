import test from 'node:test';
import assert from 'node:assert/strict';
import { workoutXp, WORKOUT_XP, type XpWorkout } from './xp';

const sets = (n: number, weight = 100, reps = 8) => Array.from({ length: n }, () => ({ weight, reps }));
const workout = (day: string, logs: XpWorkout['logs'], over: Partial<XpWorkout> = {}): XpWorkout => ({ timestamp: `${day}T15:00:00.000Z`, logs, liftMeta: { bench: { exercise: 'Bench press' }, squat: { exercise: 'Squat' } }, gymId: 'g1', ...over });

test('a session is worth its sets and a bit more, up to a limit', () => {
  assert.equal(workoutXp([]), 0);
  assert.equal(workoutXp([workout('2026-12-01', { bench: sets(4), squat: sets(4) })]), 10 + 16);
  assert.equal(workoutXp([workout('2026-12-01', { bench: sets(40) })]), 10 + 30);
});

test('a very short session earns little, an empty one nothing', () => {
  assert.equal(workoutXp([workout('2026-12-01', { bench: sets(2) })]), 4);
  assert.equal(workoutXp([workout('2026-12-01', {}), workout('2026-12-02', { bench: sets(12, 100, 0) })]), 0);
  assert.equal(workoutXp([{ logs: { bench: sets(9) } }, { timestamp: 'nope', logs: { bench: sets(9) } }]), 0);
});

test('a day can only earn so much', () => {
  const day = [workout('2026-12-01', { bench: sets(15) }), workout('2026-12-01', { squat: sets(15) }), workout('2026-12-01', { squat: sets(15) })];
  assert.equal(workoutXp(day), WORKOUT_XP.dayCap);
  assert.equal(workoutXp([...day, workout('2026-12-02', { bench: sets(2) })]), WORKOUT_XP.dayCap + 4);
});

test('a personal record earns a little extra: not the first time, a tie, a deload or another gym’s machine', () => {
  const first = workout('2026-12-01', { bench: sets(4) });
  const base = workoutXp([first]);
  const second = (over: Partial<XpWorkout>, weight = 110) => workoutXp([workout('2026-12-03', { bench: sets(4, weight) }, over), first]) - 2 * base;
  assert.equal(second({}), WORKOUT_XP.record);
  assert.equal(second({}, 100), 0);
  assert.equal(second({ isDeload: true }), 0);
  assert.equal(second({ gymId: 'g2' }), 0);
  // The same lift under two ids in one session is still one record.
  const twice = workout('2026-12-03', { bench: sets(4, 110), again: sets(4, 111) }, { liftMeta: { bench: { exercise: 'Bench press' }, again: { exercise: 'Bench press' } } });
  assert.equal(workoutXp([first, twice]), base + 10 + 16 + WORKOUT_XP.record);
});
