import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { normalizeChoresData } from '@/lib/chores/chores';
import { normalizeHabitsData } from '@/lib/habits/habits';
import { normalizeKitchen } from '@/lib/recipes/kitchen';
import { householdKitchenFile } from '@/lib/recipes/kitchen-store';
import { normalizePlan } from '@/lib/study/plan';
import { normalizeWishlist } from '@/lib/wishlist/model';
import { buildAgenda, MAX_DAYS, openToday, type AgendaRange } from './agenda';
import { loadAgenda } from './load';
import { clock, isTimeZone, localMoment, readClock } from './zone';

const TODAY = '2026-11-25'; // a Wednesday
const range = (over: Partial<AgendaRange> = {}): AgendaRange => ({ from: TODAY, to: '2026-12-09', today: TODAY, timeZone: 'America/Chicago', userId: 'me', ...over });

const chores = normalizeChoresData({
  chores: [
    { id: 'mine', name: 'Vacuum', due: TODAY, repeat: { every: 1, unit: 'week' }, fromDone: true, assignee: 'me' },
    { id: 'anyone', name: 'Bins', due: '2026-11-23', repeat: { every: 1, unit: 'week' }, fromDone: false, assignee: null },
    { id: 'theirs', name: 'Mow', due: TODAY, repeat: null, assignee: 'sam' },
    { id: 'whenever', name: 'Paint the shed', due: null, repeat: null, assignee: null },
  ],
  log: [
    { id: 'e1', choreId: 'mine', date: '2026-11-18', by: 'me', due: '2026-11-18' },
    { id: 'e2', choreId: 'mine', date: '2026-11-17', by: 'me', due: '2026-11-17', skipped: true },
  ],
}, TODAY);
const choreSource = { data: chores, names: { me: 'Me', sam: 'Sam' } };

test('chores: theirs and anyone’s, the fixed calendar carried on, and a missed one owed only once', () => {
  const items = buildAgenda({ chores: choreSource }, range({ overdue: true }));
  assert.deepEqual(items.map((i) => [i.day, i.title, i.who]), [
    ['2026-11-23', 'Bins', undefined], [TODAY, 'Vacuum', 'Me'], ['2026-11-30', 'Bins', undefined], ['2026-12-07', 'Bins', undefined],
  ]);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  // Without `overdue`, only what falls inside the days asked for.
  assert.ok(!buildAgenda({ chores: choreSource }, range()).some((i) => i.day < TODAY));
  // The whole household's, on request.
  assert.ok(buildAgenda({ chores: choreSource }, range({ household: true })).some((i) => i.title === 'Mow' && i.who === 'Sam'));
});

test('chores done show on the day they were done; skipped ones don’t', () => {
  const items = buildAgenda({ chores: choreSource }, range({ from: '2026-11-15', to: '2026-11-20' }));
  assert.deepEqual(items.map((i) => [i.id, i.day, i.done]), [['chore-done:e1', '2026-11-18', true]]);
});

test('meals land on their day; meal prep and deleted recipes are left out', () => {
  const kitchen = normalizeKitchen({ plans: { '2026-11-23': [
    { id: 'a', recipeId: 'stew', servings: 4, day: 2 }, { id: 'b', recipeId: 'stew', servings: 4, day: null },
    { id: 'c', recipeId: 'gone', servings: 1, day: 3 }, { id: 'd', recipeId: 'tacos', servings: 1, day: 4, cooked: true },
  ] } }, TODAY);
  const items = buildAgenda({ meals: { kitchen, titles: new Map([['stew', 'Beef stew'], ['tacos', 'Tacos']]) } }, range());
  assert.deepEqual(items.map((i) => [i.day, i.title, i.done, i.detail]), [[TODAY, 'Beef stew', false, '4 servings'], ['2026-11-27', 'Tacos', true, '1 serving']]);
});

test('study: exams and deadlines on their date, planned work on its day, the leftovers only when asked', () => {
  const plan = normalizePlan({
    deadlines: [
      { id: 'x', title: 'Cardio exam', kind: 'exam', course: 'Cardiology', dueOn: '2026-11-28' },
      { id: 'p', title: 'SOAP note', kind: 'assignment', course: '', dueOn: '2026-11-26' },
      { id: 'g', title: 'Moved away', kind: 'exam', course: '', dueOn: '2026-11-27', gone: true },
    ],
    tasks: [{ id: 't', title: 'Read ch. 4', deadlineId: 'x', pancakes: 5, eaten: 1, plate: { '2026-11-24': 1, [TODAY]: 3 }, createdOn: '2026-11-20' }],
  });
  const seen = (over = {}) => buildAgenda({ study: plan }, range(over)).map((i) => [i.day, i.kind, i.title, i.detail]);
  assert.deepEqual(seen(), [[TODAY, 'study', 'Read ch. 4', '3 pancakes'], ['2026-11-26', 'deadline', 'SOAP note', undefined], ['2026-11-28', 'exam', 'Cardio exam', 'Cardiology']]);
  assert.deepEqual(seen({ overdue: true })[0], ['2026-11-24', 'study', 'Read ch. 4', '1 pancake']);
});

test('habits: due days only, done from the log or from what they’re linked to', () => {
  const data = normalizeHabitsData({
    habits: [
      { id: 'h1', name: 'Stretch', schedule: { type: 'daily' }, createdOn: '2026-11-24' },
      { id: 'h2', name: 'Lift', schedule: { type: 'weekdays', days: [3] }, link: 'workout', createdOn: '2026-11-01' },
      { id: 'h3', name: 'Run', schedule: { type: 'weekly', times: 2 }, createdOn: '2026-11-01' },
      { id: 'h4', name: 'Old', schedule: { type: 'daily' }, createdOn: '2026-11-01', archivedOn: '2026-11-20' },
    ],
    log: { '2026-11-24': { h1: 1 } },
  }, TODAY);
  const items = buildAgenda({ habits: { data, linked: { workout: new Set([TODAY]) } } }, range({ from: '2026-11-23', to: '2026-11-26' }));
  assert.deepEqual(items.map((i) => [i.day, i.title, i.done]), [['2026-11-24', 'Stretch', true], [TODAY, 'Lift', true], [TODAY, 'Stretch', false], ['2026-11-26', 'Stretch', false]]);
});

test('wishlist dates: gift ideas for someone else are marked private', () => {
  const data = normalizeWishlist({ lists: [
    { id: 'a', name: 'My birthday', kind: 'mine', date: '2026-12-01', items: [] },
    { id: 'b', name: 'Ideas', kind: 'for', person: 'Sam', occasion: 'Christmas', date: '2026-12-08', items: [] },
    { id: 'c', name: 'No date', kind: 'mine', items: [] },
  ] }, () => 'n');
  const items = buildAgenda({ wishlist: data }, range());
  assert.deepEqual(items.map((i) => [i.title, i.private]), [['My birthday', undefined], ['Sam: Christmas', true]]);
});

test('workouts land on the day and time it was where they are', () => {
  const [late] = buildAgenda({ workouts: [{ id: 'w', at: '2026-11-26T03:30:00Z', name: 'Push' }, { id: 'bad', at: 'x', name: '' }] }, range());
  assert.deepEqual([late.day, late.time, late.allDay], [TODAY, '21:30', false]);
});

test('a silly range is cut short', () => {
  const data = normalizeHabitsData({ habits: [{ id: 'h', name: 'x', schedule: { type: 'daily' }, createdOn: '2026-01-01' }] }, TODAY);
  assert.equal(buildAgenda({ habits: { data } }, range({ to: '2999-01-01' })).length, MAX_DAYS);
});

test('what’s open today: due today plus what’s left over, nothing done', () => {
  const items = openToday(buildAgenda({ chores: choreSource }, range({ overdue: true })), TODAY);
  assert.deepEqual(items.map((i) => i.title), ['Bins', 'Vacuum']);
});

test('time zones: local day and minutes, daylight saving included', () => {
  assert.deepEqual(localMoment(Date.parse('2026-03-08T07:59:00Z'), 'America/Chicago'), { day: '2026-03-08', minutes: 119 });
  assert.deepEqual(localMoment(Date.parse('2026-03-08T08:00:00Z'), 'America/Chicago'), { day: '2026-03-08', minutes: 180 });
  assert.deepEqual(localMoment(Date.parse('2026-11-25T18:30:00Z'), 'Asia/Kolkata'), { day: '2026-11-26', minutes: 0 });
  assert.ok(isTimeZone('Europe/Paris') && isTimeZone('UTC'));
  for (const bad of ['Mars/Base', '+02:00', '', null, 'a'.repeat(80)]) assert.equal(isTimeZone(bad), false);
  assert.equal(readClock('08:05'), 485);
  assert.equal(clock(485), '08:05');
  assert.equal(readClock('24:00'), null);
});

test('loading: an account gets its own and its household’s, never another’s, and a damaged file costs only its own kind', async () => {
  const cwd = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agenda-'));
  const quiet = console.error;
  console.error = () => {};
  process.chdir(dir);
  try {
    const write = async (file: string, data: unknown) => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
    };
    await write('.data/workouts/users.json', { users: ['ann', 'bob', 'cat'].map((id) => ({ id, username: id.toUpperCase() })) });
    await write('.data/chores/households.json', { households: [{ id: 'h1', members: ['ann', 'cat'], invite: null, createdOn: '' }, { id: 'h2', members: ['bob'], invite: null, createdOn: '' }] });
    await write('.data/chores/h1.json', { chores: [{ id: 'c', name: 'ANN-CAT chore', due: TODAY, repeat: null }], log: [] });
    await write('.data/chores/h2.json', { chores: [{ id: 'c', name: 'BOB chore', due: TODAY, repeat: null }], log: [] });
    await write(householdKitchenFile('h1'), { plans: { '2026-11-23': [{ id: 'm', recipeId: 'r', servings: 2, day: 2 }] } });
    await write('.data/recipes/recipes.json', { recipes: [{ id: 'r', title: 'Soup' }] });
    for (const id of ['ann', 'bob', 'cat']) {
      await write(`.data/habits/${id}.json`, { habits: [{ id: 'h', name: `${id} habit`, schedule: { type: 'daily' }, link: 'journal', createdOn: '2026-11-01' }] });
      await write(`.data/study/${id}/plan.json`, { deadlines: [{ id: 'd', title: `${id} exam`, kind: 'exam', course: '', dueOn: TODAY }] });
    }
    await write('.data/journal/ann.json', { entries: { [TODAY]: { text: 'SECRET words' } } });
    await write('.data/wishlist/lists/ann.json', '{ broken');

    const load = (id: string) => loadAgenda(id, { from: TODAY, to: TODAY, today: TODAY, timeZone: 'UTC' });
    const ann = await load('ann');
    assert.deepEqual(ann.items.map((i) => i.title), ['ann exam', 'ANN-CAT chore', 'Soup', 'ann habit']);
    assert.equal(ann.items.at(-1)!.done, true, 'the linked journal habit counts, though nobody opened Habits');
    assert.ok(!JSON.stringify(ann).includes('SECRET'));
    assert.deepEqual(ann.failed, ['wishlist']);
    assert.deepEqual((await load('bob')).items.map((i) => i.title), ['bob exam', 'BOB chore', 'bob habit']);
    const only = await loadAgenda('ann', { from: TODAY, to: TODAY, today: TODAY, timeZone: 'UTC', kinds: ['exam'] });
    assert.deepEqual([only.items.length, only.failed.length], [1, 0]);
    await assert.rejects(() => load('../bob'));
    assert.deepEqual(await fs.readdir('.data/chores').then((f) => f.sort()), ['h1.json', 'h2.json', 'households.json']);
    assert.deepEqual((await load('nobody')).items, []);
  } finally {
    process.chdir(cwd);
    console.error = quiet;
  }
});
