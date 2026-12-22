import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emptyKitchen } from '@/lib/recipes/kitchen';
import { cookedNow, toSettle } from '@/lib/recipes/cooked';
import { loadCooked } from '@/lib/recipes/cooked-store';
import { emptyHabitsData } from '@/lib/habits/habits';
import { plantState } from '@/lib/habits/stats';
import { addCounts, areaWords, GARDEN_ABOUT, GARDEN_KINDS, growArea, seasonOf, skyAt } from './garden';
import { habitDays, loadGarden, plantsOf } from './load';

const TODAY = '2026-12-22';
const WHEN = { today: TODAY, timeZone: 'America/Chicago' };

async function inTempDir(files: Record<string, unknown>, run: () => Promise<void>) {
  const before = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'garden-'));
  for (const [file, data] of Object.entries(files)) {
    await fs.mkdir(path.join(dir, '.data', path.dirname(file)), { recursive: true });
    await fs.writeFile(path.join(dir, '.data', file), typeof data === 'string' ? data : JSON.stringify(data));
  }
  process.chdir(dir);
  try { await run(); } finally { process.chdir(before); await fs.rm(dir, { recursive: true, force: true }); }
}

const habit = (id: string, name: string) => ({ id, name, emoji: '🧘', color: 3, kind: 'check', target: 1, unit: '', schedule: { type: 'daily' }, createdOn: '2026-12-01' });
const chore = (id: string, name: string, more = {}) => ({ id, name, emoji: '🧹', color: 1, repeat: { every: 1, unit: 'week' }, due: '2026-12-25', fromDone: true, effort: 1, assignee: null, notes: '', createdOn: '2026-01-01', ...more });
const workout = (userId: string, timestamp: string) => ({ id: `${userId}${timestamp}`, userId, timestamp, name: 'Secret leg day', logs: { squat: [{ weight: 100, reps: 5 }] } });

const FILES = {
  'chores/households.json': { households: [{ id: 'home', members: ['me', 'you'], invite: null, createdOn: '2026-01-01' }, { id: 'flat', members: ['alone'], invite: null, createdOn: '2026-01-01' }] },
  'chores/home.json': { version: 1, chores: [chore('c1', 'Vacuum')], log: [
    { id: 'e1', choreId: 'c1', date: '2026-12-01', by: 'me', due: null }, { id: 'e2', choreId: 'c1', date: '2026-12-08', by: 'you', due: null },
    { id: 'e3', choreId: 'c1', date: '2026-12-15', by: 'you', due: null }, { id: 'e4', choreId: 'c1', date: '2026-12-16', by: 'you', due: null, skipped: true },
  ] },
  'habits/me.json': { version: 1, habits: [habit('h1', 'Stretch')], log: { '2026-12-20': { h1: 1 }, '2026-12-21': { h1: 1 } } },
  'habits/you.json': { version: 1, habits: [habit('h2', 'Quit smoking')], log: { '2026-12-21': { h2: 1 } } },
  'study/you/progress.json': { attempts: [], misses: {}, reviewDays: ['2026-12-10', '2026-12-11'], gameAnswers: {} },
  // 11:30 in the evening in Chicago on the 1st is the 2nd in UTC.
  'workouts/history.json': { history: [workout('me', '2026-10-02T04:30:00Z'), workout('you', '2026-12-20T18:00:00Z'), workout('alone', '2026-12-20T18:00:00Z')] },
};

test('a part grows from what was really done, only ever gets bigger, and rests rather than withers', () => {
  for (const kind of GARDEN_KINDS) {
    const { at } = GARDEN_ABOUT[kind];
    assert.equal(at.length, 7, kind);
    assert.deepEqual([...at].sort((a, b) => a - b), at, kind);
    let stage = 0;
    for (let total = 0; total <= at[6] + 1; total++) {
      const area = growArea(kind, { total, last: total ? TODAY : null }, TODAY);
      assert.ok(area.stage >= stage && area.stage <= 6);
      stage = area.stage;
    }
    assert.equal(stage, 6);
  }
  const old = growArea('workouts', { total: 20, last: '2026-05-01' }, TODAY);
  assert.equal(old.stage, growArea('workouts', { total: 20, last: TODAY }, TODAY).stage);
  assert.ok(old.resting && !growArea('workouts', { total: 20, last: '2026-12-09' }, TODAY).resting);
  assert.ok(!growArea('workouts', { total: 0, last: null }, TODAY).resting, 'nothing planted isn’t resting');
  assert.match(areaWords(old).is, /20 workouts.*resting/);
  assert.match(areaWords(growArea('study', { total: 1, last: TODAY }, TODAY)).is, /1 day of study\./);
  assert.match(areaWords(growArea('study', { total: 14, last: TODAY }, TODAY)).grows, /1 more/);
});

test('seasons follow the date, and the light follows the clock', () => {
  assert.deepEqual(['2026-12-01', '2026-02-28', '2026-03-01', '2026-06-01', '2026-08-31', '2026-09-01', '2026-11-30'].map(seasonOf), ['winter', 'winter', 'spring', 'summer', 'summer', 'autumn', 'autumn']);
  assert.deepEqual([3 * 60, 7 * 60 + 30, 12 * 60, 16 * 60 + 30, 22 * 60].map((m) => skyAt(m, 'winter')), ['night', 'dawn', 'day', 'dusk', 'night']);
  assert.equal(skyAt(18 * 60, 'winter'), 'night');
  assert.equal(skyAt(18 * 60, 'summer'), 'day');
});

test('sums keep the latest day and add up', () => {
  assert.deepEqual(addCounts([{ study: { total: 2, last: '2026-12-01' } }, { study: { total: 3, last: null }, meals: { total: 1, last: TODAY } }]), { study: { total: 5, last: '2026-12-01' }, meals: { total: 1, last: TODAY } });
});

test('your garden has your own records; the household’s has sums, and nobody’s names for anything', () => inTempDir(FILES, async () => {
  const mine = await loadGarden('me', WHEN);
  const total = (areas: { kind: string; total: number }[]) => Object.fromEntries(areas.map((a) => [a.kind, a.total]));
  assert.deepEqual(mine.failed, []);
  assert.deepEqual(mine.plants.map((p) => [p.name, p.total]), [['Stretch', 2]]);
  assert.deepEqual(total(mine.areas), { chores: 1, study: 0, skills: 0, workouts: 1, reading: 0, meals: 0, questions: 0 });
  assert.deepEqual(total(mine.household!.areas), { habits: 3, chores: 3, study: 2, skills: 0, workouts: 2, reading: 0, meals: 0, questions: 0 });
  assert.equal(mine.household!.members, 2);
  const text = JSON.stringify(mine);
  for (const secret of ['Quit smoking', 'Secret leg day', 'Vacuum', 'h2', 'you']) assert.ok(!text.includes(secret), secret);
  assert.ok(!JSON.stringify(mine.household).includes('Stretch'));
  assert.deepEqual(Object.keys(mine.household!.areas[0]).sort(), ['kind', 'nextAt', 'resting', 'stage', 'stageAt', 'total']);

  const alone = await loadGarden('alone', WHEN);
  assert.equal(alone.household, null);
  assert.equal(total(alone.areas).workouts, 1);
}));

test('a new account gets bare soil, not an error; a damaged file costs only its own part', () => inTempDir({ ...FILES, 'study/me/progress.json': '{ broken' }, async () => {
  const fresh = await loadGarden('new-person', WHEN);
  assert.deepEqual([fresh.plants, fresh.household, fresh.failed], [[], null, []]);
  assert.ok(fresh.areas.length === 7 && fresh.areas.every((a) => a.stage === 0));
  const mine = await loadGarden('me', WHEN);
  assert.deepEqual(mine.failed, ['study']);
  assert.ok(!mine.areas.some((a) => a.kind === 'study') && mine.areas.some((a) => a.kind === 'workouts'));
  assert.ok(!mine.household!.areas.some((a) => a.kind === 'study'), 'a sum with someone missing isn’t shown');
}));

test('a habit’s plant is the one Habits draws', () => {
  const data = { ...emptyHabitsData(), habits: [habit('h1', 'Stretch') as never], log: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, { h1: 1 }])) };
  const [plant] = plantsOf(data, TODAY);
  const there = plantState(data.habits[0], data.log, TODAY, new Set());
  assert.deepEqual([plant.stage, plant.color, plant.total], [there.stage, 3, 20]);
  assert.equal(habitDays(data).length, 20);
});

test('a planned meal, its cook and its chore are one meal; unticked and skipped ones aren’t any', () => {
  const kitchen = { ...emptyKitchen(), plans: { '2026-12-14': [
    { id: 'a', recipeId: 'stew', servings: 2, day: 0, cooked: true }, { id: 'b', recipeId: 'tacos', servings: 2, day: 1 }, { id: 'c', recipeId: 'soup', servings: 2, day: null, cooked: true },
  ] }, log: [
    { id: 'k1', kind: 'cook' as const, at: '2026-12-15', recipeId: 'stew', entry: { week: '2026-12-14', id: 'a' } },
    { id: 'k2', kind: 'cook' as const, at: '2026-12-16', recipeId: 'eggs' }, { id: 'k3', kind: 'put-away' as const, at: '2026-12-16' },
    { id: 'k4', kind: 'cook' as const, at: '2026-12-16', recipeId: 'tacos', entry: { week: '2026-12-14', id: 'b' } },
  ] };
  const chores = { chores: [chore('m1', 'Cook: stew', { meal: { week: '2026-12-14', id: 'a' } }), chore('m2', 'Cook: old', { meal: { week: '2026-03-02', id: 'z' } })] as never[], log: [
    { id: '1', choreId: 'm1', date: '2026-12-14', by: 'me', due: null }, { id: '2', choreId: 'm2', date: '2026-03-03', by: 'me', due: null },
  ] };
  const now = cookedNow(kitchen, chores, TODAY);
  assert.deepEqual(Object.fromEntries(Object.entries(now).map(([k, m]) => [k, m.on])), { 'plan-a': '2026-12-15', 'plan-c': '2026-12-14', 'plan-z': '2026-03-03', 'cook-k2': '2026-12-16' });
  assert.deepEqual(Object.keys(toSettle({}, now, TODAY)), ['plan-z']);
});

test('a meal is still counted after the kitchen has forgotten it', () => inTempDir({
  'chores/households.json': FILES['chores/households.json'],
  'recipes/kitchen/household-home.json': { ...emptyKitchen(), plans: { '2026-08-03': [{ id: 'a', recipeId: 'stew', servings: 2, day: 2, cooked: true }] } },
}, async () => {
  const who = { householdId: 'home', userId: 'me' };
  assert.deepEqual(await loadCooked(who, '2026-10-01'), [{ on: '2026-08-05', recipeId: 'stew' }]);
  // Seven months on, the plan is past the 26 weeks the kitchen keeps.
  assert.deepEqual(await loadCooked(who, '2027-05-01'), [{ on: '2026-08-05', recipeId: 'stew' }]);
}));
