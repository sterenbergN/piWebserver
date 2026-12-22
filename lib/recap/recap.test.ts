import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { localMoment } from '@/lib/agenda/zone';
import { choreXp } from '@/lib/chores/stats';
import { choresOf } from '@/lib/chores/read';
import { readHabits } from '@/lib/habits/store';
import { completion, freezeState, habitXp } from '@/lib/habits/stats';
import type { HallResult } from '@/lib/party/hall';
import { levelOf, noXp } from '@/lib/progress/sources';
import { workoutXp } from '@/lib/workout/xp';
import { loadRecap } from './load';
import { partyIn } from './party';
import { recapCards, recapsOn, RECAP_LOOKS, spanOf, within } from './recap';

const TODAY = '2026-12-22'; // a Tuesday
const WHEN = { today: TODAY, timeZone: 'America/Chicago' };

async function inTempDir(files: Record<string, unknown>, run: () => Promise<void>) {
  const before = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'recap-'));
  for (const [file, data] of Object.entries(files)) {
    await fs.mkdir(path.join(dir, '.data', path.dirname(file)), { recursive: true });
    await fs.writeFile(path.join(dir, '.data', file), JSON.stringify(data));
  }
  process.chdir(dir);
  try { await run(); } finally { process.chdir(before); await fs.rm(dir, { recursive: true, force: true }); }
}

test('the week is the last full Monday to Sunday, whatever day it is', () => {
  for (const today of ['2026-12-21', TODAY, '2026-12-27']) {
    const { from, to, range } = spanOf('week', today);
    assert.deepEqual([from, to, range], ['2026-12-14', '2026-12-20', 'Dec 14 – Dec 20'], today);
  }
  const overNewYear = spanOf('week', '2027-01-04');
  assert.deepEqual([overNewYear.from, overNewYear.to], ['2026-12-28', '2027-01-03']);
});

test('the year runs to today and says so far until New Year’s Eve, and stays for the first week of January', () => {
  const now = spanOf('year', TODAY);
  assert.deepEqual([now.from, now.to, now.title, now.soFar], ['2026-01-01', TODAY, '2026, your year so far', true]);
  assert.equal(spanOf('year', '2026-12-30').soFar, true);
  assert.equal(spanOf('year', '2026-12-31').title, '2026, your year');
  assert.deepEqual([spanOf('year', '2027-01-07').from, spanOf('year', '2027-01-07').to], ['2026-01-01', '2026-12-31']);
  assert.equal(spanOf('year', '2027-01-08').from, '2027-01-01');
  assert.equal(within(now, '2025-12-31'), false);
  assert.equal(within(now, null), false);
});

test('Today offers the week on Mondays and the year from 20 December to 7 January', () => {
  assert.deepEqual(recapsOn('2026-12-14'), ['week']);
  assert.deepEqual(recapsOn('2026-12-19'), []);
  assert.deepEqual(recapsOn('2026-12-20'), ['year']);
  assert.deepEqual(recapsOn('2026-12-21'), ['year', 'week']);
  assert.deepEqual(recapsOn('2027-01-07'), ['year']);
  assert.deepEqual(recapsOn('2027-01-08'), []);
});

const habit = { id: 'h1', name: 'SECRET habit', emoji: '🧘', color: 3, kind: 'check', target: 1, unit: '', schedule: { type: 'daily' }, createdOn: '2026-12-01' };
const chore = (id: string, name: string) => ({ id, name, emoji: '🧹', color: 1, repeat: { every: 1, unit: 'week' }, due: '2026-12-25', fromDone: true, effort: 1, assignee: null, notes: '', createdOn: '2026-01-01' });
const workout = (id: string, userId: string, timestamp: string, weight: number) => ({ id, userId, timestamp, name: 'Legs', logs: { sq: [{ weight, reps: 5 }, { weight: weight - 20, reps: 8 }] }, liftMeta: { sq: { name: 'Squat' } } });
const FILES = {
  'chores/households.json': { households: [{ id: 'home', members: ['me', 'you'], invite: null, createdOn: '2026-01-01' }] },
  'chores/home.json': { version: 1, chores: [chore('c1', 'Vacuum'), chore('c2', 'Bins')], log: [
    { id: 'e1', choreId: 'c1', date: '2026-12-14', by: 'me', due: null }, { id: 'e2', choreId: 'c1', date: '2026-12-20', by: 'me', due: null },
    { id: 'e3', choreId: 'c2', date: '2026-12-15', by: 'you', due: null }, { id: 'e4', choreId: 'c2', date: '2026-12-16', by: 'me', due: null, skipped: true },
    { id: 'e5', choreId: 'c2', date: '2026-12-21', by: 'me', due: null },
  ] },
  'habits/me.json': { version: 1, habits: [habit], log: { '2026-12-13': { h1: 1 }, '2026-12-14': { h1: 1 }, '2026-12-16': { h1: 1 }, '2026-12-21': { h1: 1 } } },
  'journal/me.json': { version: 1, entries: { '2026-12-15': { text: 'SECRET diary', createdAt: '2026-12-15T20:00:00Z', updatedAt: '2026-12-15T20:00:00Z' } } },
  'workouts/history.json': { history: [
    // Sunday the 13th at 11:30pm in Chicago (Monday in UTC), then Sunday the 20th at 11:30pm (Monday in UTC).
    workout('w1', 'me', '2026-12-14T05:30:00Z', 300), workout('w2', 'me', '2026-12-21T05:30:00Z', 225), workout('w3', 'you', '2026-12-16T18:00:00Z', 500),
  ] },
};

test('a week counts the person’s own days, only their own things, and matches each section', () => inTempDir(FILES, async () => {
  const { cards, failed } = await loadRecap('me', 'week', WHEN);
  assert.deepEqual(failed, []);
  const of = (id: string) => cards.find((c) => c.id === id);
  assert.equal(of('workouts')?.big, '1', 'late on Sunday is still that week, and the Sunday before is not');
  assert.deepEqual(of('workouts')?.lines, [{ label: 'Squat', value: '225 lb × 5' }, { label: 'Lifted in all', value: `${(225 * 5 + 205 * 8).toLocaleString('en-US')} lb` }]);
  assert.equal(of('chores')?.big, '2', 'not a skip, not someone else’s, not this week’s');
  assert.deepEqual(of('chores')?.lines, [{ label: 'Most often: Vacuum', value: '2 times' }]);
  assert.equal(of('habits')?.big, '2');
  assert.equal(of('journal')?.big, '1');
  assert.doesNotMatch(JSON.stringify(cards), /SECRET/);

  const habits = await readHabits('me', TODAY);
  const { rate } = completion(habits.habits, habits.log, '2026-12-14', '2026-12-20', TODAY, freezeState(habits, TODAY).frozen);
  assert.equal(of('habits')?.lines.some((l) => l.value === `${Math.round(rate! * 100)}%`), rate! >= 0.5);
  const level = levelOf({ ...noXp(), habits: habitXp(habits, TODAY), chores: choreXp(await choresOf('home', TODAY), 'me'), workouts: workoutXp(FILES['workouts/history.json'].history.filter((w) => w.userId === 'me')) });
  assert.equal(of('level')?.big, `Level ${level.level}`);
  assert.equal(of('level')?.lines[0].value, level.xp.toLocaleString('en-US'));
  // The last card says the same numbers again.
  for (const line of of('all')!.lines) assert.ok(cards.some((c) => c.big === line.value), line.label);
}));

test('the year holds everything up to today', () => inTempDir(FILES, async () => {
  const { cards } = await loadRecap('me', 'year', WHEN);
  const of = (id: string) => cards.find((c) => c.id === id)?.big;
  assert.deepEqual([of('workouts'), of('chores'), of('habits')], ['2', '3', '4']);
  assert.equal(cards.find((c) => c.id === 'workouts')?.lines[0].value, '300 lb × 5', 'the heaviest set of the year');
}));

test('a new account gets one kind card, never zeros', () => inTempDir({}, async () => {
  for (const kind of ['week', 'year'] as const) {
    const { cards, failed } = await loadRecap('new', kind, WHEN);
    assert.deepEqual(failed, []);
    assert.deepEqual(cards.map((c) => c.id), ['quiet']);
  }
}));

test('a part with nothing in it has no card, and party results slot in when there are some', () => {
  const span = spanOf('year', localMoment(Date.parse('2026-12-23T03:00:00Z'), 'America/Chicago').day);
  const cards = recapCards({ workouts: { count: 0, sets: 0, volume: 0, lifts: [] }, coffee: { brews: 0, grams: 0 }, party: { games: 3, wins: 1 }, level: { level: 1, title: 'Seedling', xp: 0, from: [] } }, span);
  assert.deepEqual(cards.map((c) => c.id), ['cover', 'party']);
  assert.doesNotMatch(JSON.stringify(cards), /"0"/);
});

test('white words can be read on both ends of every card, and so can its accent colour', () => {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const [id, { from, to, accent }] of Object.entries(RECAP_LOOKS)) {
    for (const end of [from, to]) for (const ink of ['#ffffff', accent]) assert.ok((light(ink) + 0.05) / (light(end) + 0.05) >= 4.5, `${id}: ${ink} on ${end}`);
  }
});

test('party games: this account’s own, on the days in the recap, wins as the hall of fame counts them', () => {
  const span = spanOf('week', '2026-12-22'); // Dec 14 to 20
  const game = (at: string, players: [string, number][], name: HallResult['game'] = 'quip-clash'): HallResult =>
    ({ id: at, at: Date.parse(at), game: name, players: players.map(([id, place]) => ({ id, place, points: 100 - place })), awards: [] });
  const results = [
    game('2026-12-14T03:00:00Z', [['me', 1], ['you', 2]]), // still the 13th in Chicago
    game('2026-12-19T03:00:00Z', [['me', 1], ['you', 2]]),
    game('2026-12-20T03:00:00Z', [['you', 1], ['me', 2]]),
    game('2026-12-20T04:00:00Z', [['me', 1], ['you', 1]], 'spyfall'), // all tied: nobody won
    game('2026-12-20T05:00:00Z', [['you', 1], ['them', 2]]),
  ];
  assert.deepEqual(partyIn(results, 'me', span, 'America/Chicago'), { games: 3, wins: 1, favourite: 'Quip Clash' });
  assert.equal(partyIn(results, 'nobody', span, 'America/Chicago'), undefined);
});

// The site's `p` rule beat the card's white: dark words on a dark card in the light theme.
test('every word on a card takes the card’s colour, whatever the theme', () => {
  const css = readFileSync('components/recap/recap.css', 'utf-8');
  assert.match(css, /\.rk-card p \{[^}]*color: inherit/);
});
