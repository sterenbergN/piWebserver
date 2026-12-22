import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GET as readScreen } from '@/app/api/wall/screen/route';
import type { AgendaItem } from '@/lib/agenda/agenda';
import { leaveHousehold } from '@/lib/chores/households';
import { addDays } from '@/lib/habits/dates';
import { loadWall } from './load';
import { findWall, newWallLink, readWall, turnWallOff } from './store';
import { isDimmed, isQuiet, shiftAt, shouldReload, wallDays } from './wall';

const TODAY = '2026-12-22'; // a Tuesday
const ZONE = 'America/Chicago';
// Half past 8 in the evening in Chicago, which is already the 23rd in UTC.
const NOW = Date.parse('2026-12-23T02:30:00Z');

async function inTempDir(files: Record<string, unknown>, run: () => Promise<void>) {
  const before = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wall-'));
  for (const [file, data] of Object.entries(files)) {
    await fs.mkdir(path.join(dir, '.data', path.dirname(file)), { recursive: true });
    await fs.writeFile(path.join(dir, '.data', file), JSON.stringify(data));
  }
  process.chdir(dir);
  try { await run(); } finally { process.chdir(before); await fs.rm(dir, { recursive: true, force: true }); }
}

const chore = (id: string, name: string, due: string, more = {}) => ({ id, name, emoji: '🧹', color: 1, repeat: { every: 1, unit: 'week' }, due, fromDone: true, effort: 1, assignee: null, notes: 'SECRET note', createdOn: '2026-01-01', ...more });
const HOME = { id: 'home', members: ['me', 'you'] };
const FILES = {
  'workouts/users.json': { users: [{ id: 'me', username: 'Alex' }, { id: 'you', username: 'Sam' }, { id: 'other', username: 'Stranger' }] },
  'chores/households.json': { households: [{ ...HOME, invite: null, createdOn: '2026-01-01' }, { id: 'flat', members: ['other'], invite: null, createdOn: '2026-01-01' }] },
  'chores/home.json': { version: 1, chores: [chore('c1', 'Vacuum', '2026-12-20', { assignee: 'you' }), chore('c2', 'Bins', '2026-12-24'), chore('c3', 'Mop', '2026-12-29')], log: [{ id: 'e1', choreId: 'c3', date: TODAY, by: 'me', due: TODAY }] },
  'chores/flat.json': { version: 1, chores: [chore('x1', 'SECRET other household', TODAY)], log: [] },
  'habits/me.json': { version: 1, habits: [{ id: 'h1', name: 'SECRET habit', emoji: '🧘', color: 3, kind: 'check', target: 1, unit: '', schedule: { type: 'daily' }, createdOn: '2026-12-01' }], log: { [TODAY]: { h1: 1 } } },
  'journal/me.json': { version: 1, entries: { [TODAY]: { text: 'SECRET diary' } } },
};

test('a wall holds the household’s own things and nothing that belongs to one person', () => inTempDir(FILES, async () => {
  const data = await loadWall(HOME, ZONE, NOW);
  assert.equal(data.day, TODAY, 'the day is the household’s, not the server’s');
  assert.deepEqual(data.chores, [
    { title: 'Vacuum', who: 'Sam', late: 2, done: false },
    { title: 'Mop', who: 'Alex', late: 0, done: true },
  ]);
  assert.deepEqual(data.coming, [{ day: '2026-12-24', icon: '🧹', title: 'Bins' }]);
  assert.deepEqual(data.missing, []);
  assert.doesNotMatch(JSON.stringify(data), /SECRET|Stranger/);
  for (const area of data.garden) assert.equal(area.total, 0, 'shapes only, no counts');
}));

test('private and personal agenda items are dropped, even if they’re handed in', () => {
  const item = (id: string, kind: AgendaItem['kind'], day = TODAY, more: Partial<AgendaItem> = {}): AgendaItem => ({ id, kind, title: id, day, allDay: true, href: '/', done: false, ...more });
  const kinds = ['exam', 'habit', 'workout', 'wishlist', 'skill'] as unknown as AgendaItem['kind'][];
  const none = wallDays([...kinds.flatMap((k) => [item(`${k}:1`, k), item(`${k}:2`, k, addDays(TODAY, 1))]), item('chore:p', 'chore', TODAY, { private: true })], { chores: [], log: [] }, {}, TODAY);
  assert.deepEqual(none, { dinner: [], chores: [], coming: [] });
});

test('a meal and the chore to cook it are one line, with who’s cooking', () => {
  const base = { allDay: true, href: '/', done: false };
  const meal = (id: string) => ({ week: '2026-12-21', id });
  const items: AgendaItem[] = [
    { ...base, id: 'meal:m1', kind: 'meal', title: 'Stew', day: TODAY },
    { ...base, id: 'chore:k1', kind: 'chore', title: 'Cook Stew', day: TODAY, who: 'Sam' },
    { ...base, id: 'meal:m2', kind: 'meal', title: 'Pie', day: '2026-12-23' },
    { ...base, id: 'chore:d1', kind: 'chore', title: 'Dishes', day: '2026-12-23' },
  ];
  const day = wallDays(items, { log: [], chores: [
    { id: 'k1', meal: meal('m1'), assignee: 'you', repeat: null }, { id: 'd1', assignee: null, repeat: { every: 1, unit: 'day' } },
  ] as never }, { you: 'Sam' }, TODAY);
  assert.deepEqual(day.dinner, [{ title: 'Stew', who: 'Sam', cooked: false }]);
  assert.deepEqual(day.chores, []);
  assert.deepEqual(day.coming.map((c) => c.title), ['Pie'], 'a chore that’s there every day isn’t news');
});

test('the link opens only its own household, and stops the moment it’s replaced, turned off or someone moves out', () => inTempDir(FILES, async () => {
  const open = (key: string) => readScreen(new Request('http://localhost/api/wall/screen', { headers: { 'x-wall-key': key } }));
  assert.equal((await open('')).status, 404);
  assert.equal((await open('a'.repeat(43))).status, 404);

  const first = (await newWallLink('home', ZONE)).token!;
  assert.equal((await findWall(first))?.householdId, 'home');
  const answer = await open(first);
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get('cache-control')!, /no-store/);
  assert.doesNotMatch(await answer.text(), new RegExp(`SECRET|${first}`));

  const second = (await newWallLink('home', 'Not/AZone')).token!;
  assert.equal((await readWall('home')).timeZone, ZONE, 'a zone that makes no sense is ignored');
  assert.equal((await open(first)).status, 404);
  assert.equal((await open(second)).status, 200);

  await turnWallOff('home');
  assert.equal((await open(second)).status, 404);

  const third = (await newWallLink('home', ZONE)).token!;
  await leaveHousehold('you');
  assert.equal((await open(third)).status, 404);
}));

test('it dims at night, reloads only for a new release at a quiet time, and never sits still for long', () => {
  assert.deepEqual([22 * 60 - 1, 22 * 60, 0, 6 * 60 + 29, 6 * 60 + 30].map(isDimmed), [false, true, true, true, false]);
  assert.deepEqual([179, 180, 299, 300].map(isQuiet), [false, true, true, false]);
  assert.equal(shouldReload('a', 'b', 200), true);
  assert.equal(shouldReload('a', 'a', 200), false);
  assert.equal(shouldReload('a', 'b', 720), false);
  assert.equal(shouldReload(null, 'b', 200), false);
  const spots = Array.from({ length: 16 }, (_, i) => shiftAt(i * 3 * 60_000));
  assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, 16);
  // The page keeps 12px clear on every side.
  for (const { x, y } of spots) assert.ok(Math.abs(x) <= 12 && Math.abs(y) <= 12);
});
