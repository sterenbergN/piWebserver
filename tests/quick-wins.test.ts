import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { dayProgress, skillsDay, studyDay } from '../lib/today-progress';
import { removeGoal } from '../lib/workout/goals-client';
import { needsReload } from '../components/PageError';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

// On phones Today's two columns become one list, sorted by CSS `order`. Coffee and Skills had
// none, which counts as 0, so they sat above the daily question and the habits.
test('every card on Today has its place in the phone order, with what is due first', () => {
  const css = read('app/today/today.css');
  const phone = css.slice(css.indexOf('@media (max-width: 820px)'), css.indexOf('\n}\n', css.indexOf('@media (max-width: 820px)')));
  const order = new Map<string, number>();
  for (const [, selectors, n] of phone.matchAll(/([^{}]+)\{\s*order:\s*(\d+);\s*\}/g)) {
    for (const [, name] of selectors.matchAll(/\.(td-[\w-]+)/g)) order.set(name, Number(n));
  }
  const source = read('app/today/page.tsx') + read('app/today/DayCards.tsx');
  const cards = new Set([...source.matchAll(/<section className=(?:"|\{`)td-card (td-[\w-]+)/g)].map((m) => m[1]));
  cards.add('td-study');
  // Below the columns, so it's always last.
  cards.delete('td-garden');
  assert.ok(cards.size >= 10, `found the cards (${[...cards].join(', ')})`);
  for (const card of cards) assert.ok(order.has(card), `.${card} has an order on phones`);
  for (const due of ['td-question', 'td-habits', 'td-chores', 'td-skills']) {
    for (const rest of ['td-journal', 'td-workout', 'td-kitchen', 'td-coffee', 'td-reader']) {
      assert.ok(order.get(due)! < order.get(rest)!, `${due} comes before ${rest}`);
    }
  }
});

const nothing = { habits: { due: 0, done: 0 }, chores: { pending: 0, done: 0 } };

// A day of nothing but studying read "0 of 1 done": study, skills and workouts weren't counted.
test('study, skills and a workout count toward the day', () => {
  assert.deepEqual(dayProgress({ ...nothing, journal: { done: false }, study: { left: 0, done: true }, skills: { due: 0, done: true }, workedOut: true }),
    { total: 4, done: 3, left: 'Left: journal' });
  assert.deepEqual(dayProgress({ ...nothing, study: { left: 5, done: false }, skills: { due: 4, done: false } }),
    { total: 2, done: 0, left: 'Left: study, skills review' });
});

test('the parts of the day that always counted still do', () => {
  assert.deepEqual(dayProgress({ question: { done: false }, habits: { due: 3, done: 1 }, chores: { pending: 1, done: 2 }, journal: { done: true } }),
    { total: 8, done: 4, left: 'Left: question, 2 habits, 1 chore' });
  assert.deepEqual(dayProgress(nothing), { total: 0, done: 0, left: '' });
});

test('a day with nothing planned in Study or Skills asks for nothing', () => {
  assert.equal(studyDay({ total: 0, eatenToday: 0, clean: false }, false), null);
  assert.deepEqual(studyDay({ total: 3, eatenToday: 2, clean: false }, false), { left: 3, done: false });
  assert.deepEqual(studyDay({ total: 0, eatenToday: 2, clean: true }, false), { left: 0, done: true });
  assert.deepEqual(studyDay({ total: 0, eatenToday: 0, clean: false }, true), { left: 0, done: true });
  assert.equal(skillsDay({ due: 0, answeredToday: 0 }, 5), null);
  assert.deepEqual(skillsDay({ due: 4, answeredToday: 1 }, 5), { due: 4, done: false });
  assert.deepEqual(skillsDay({ due: 4, answeredToday: 5 }, 5), { due: 4, done: true });
});

// The goal vanished from the screen whatever the server said, and came back on the next visit.
test('a goal that could not be deleted says so', async () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  await removeGoal('g1', answer(200, { success: true }));
  await removeGoal('g1', answer(404, { success: false, message: 'Not found' }));
  await assert.rejects(removeGoal('g1', answer(500, { success: false, message: 'Disk full' })), /Disk full/);
  await assert.rejects(removeGoal('g1', (async () => { throw new TypeError('offline'); }) as typeof fetch), /still there/);
});

test('deleting a goal asks first', () => {
  const page = read('app/workout/page.tsx');
  const body = page.slice(page.indexOf('const deleteGoal ='), page.indexOf('// One-tap starts'));
  assert.ok(body.indexOf('await confirm(') > 0 && body.indexOf('await confirm(') < body.indexOf('removeGoal('));
});

// Pages waited for a stylesheet from Google before showing any text.
// And next/font/google asks at build time, where now and then an address comes back that the build can't
// read (`/l/font?kit=…&skey=…`), so the build failed about one time in three.
test('no stylesheet, page or build loads fonts from Google', () => {
  const files = (dir: string): string[] => fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true })
    .flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.(css|tsx?)$/.test(f.name) ? [`${dir}/${f.name}`] : []));
  for (const file of [...files('app'), ...files('components')]) assert.doesNotMatch(read(file), /fonts\.(googleapis|gstatic)\.com|next\/font\/google/, file);
});

test('an error from before an update offers a reload, any other a retry', () => {
  assert.ok(needsReload(Object.assign(new Error('x'), { name: 'ChunkLoadError' })));
  assert.ok(needsReload(new Error('Failed to load chunk /_next/static/chunks/abc.js')));
  assert.ok(!needsReload(new Error('Cannot read properties of undefined')));
});
