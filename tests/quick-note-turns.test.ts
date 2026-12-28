import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { habitFrom, turnInto } from '../components/quick-notes/turnInto';
import { applyChoreAction, emptyChoresData } from '../lib/chores/chores';
import { applyHabitAction, emptyHabitsData } from '../lib/habits/habits';
import { localToday } from '../lib/habits/dates';
import type { QuickNote } from '../lib/quick-notes/quick-notes';
import { applyKitchenAction, emptyKitchen, normalizeKitchen, type KitchenAction } from '../lib/recipes/kitchen';
import { addTodo, getDay, removeItem } from '../lib/worklog/store';

// Turning a quick note into something, against the features' own logic behind a stand-in fetch.

const USER = 'noter';
const today = localToday();
let chores = emptyChoresData();
let habits = emptyHabitsData();
let kitchen = emptyKitchen();
let down = false;
let id = 0;
const newId = () => `made-${++id}`;
const say = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const realFetch = globalThis.fetch;
const root = process.cwd();
let dir = '';
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'note-turns-'));
  process.chdir(dir);
  (globalThis as { window?: unknown }).window = new EventTarget();
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (down) return say({ success: false, message: 'The list is full.' }, 400);
    const body = JSON.parse(String(init.body));
    if (url === '/api/chores') { chores = applyChoreAction(chores, body.action, body.today, newId); return say({ success: true, data: chores }); }
    if (url === '/api/habits') { habits = applyHabitAction(habits, body.action, body.today, newId); return say({ success: true, data: habits }); }
    if (url === '/api/recipes/kitchen') {
      for (const action of body.actions as KitchenAction[]) kitchen = normalizeKitchen(applyKitchenAction(kitchen, action));
      return say({ success: true, kitchen });
    }
    if (url === '/api/worklog') {
      if (body.action === 'add-todo') await addTodo(USER, body.date, body.text);
      else if (body.action === 'remove') await removeItem(USER, body.date, body.ref);
      else throw new Error(`unexpected ${body.action}`);
      return say({ success: true, day: await getDay(USER, body.date) });
    }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  process.chdir(root);
  await fs.rm(dir, { recursive: true, force: true });
});

const note = (text: string): QuickNote => ({ id: 'n1', text, createdAt: new Date().toISOString() });

test('a chore is made with its day, and undo takes it away again', async () => {
  const made = await turnInto('chore', note('wash the car tomorrow'));
  assert.deepEqual(chores.chores.map((c) => c.name), ['Wash the car']);
  assert.equal(made.path, `/chores#at-${chores.chores[0].id}`);
  assert.equal(made.text, 'Now a chore: Wash the car, due tomorrow');
  await made.remove!();
  assert.equal(chores.chores.length, 0);
});

test('undo on the grocery list only takes off what the note added', async () => {
  kitchen = normalizeKitchen(applyKitchenAction(kitchen, { type: 'list-item', id: 'old', text: 'Milk' }));
  const made = await turnInto('grocery', note('milk\nbuy eggs'));
  assert.deepEqual(kitchen.listItems.map((i) => i.text), ['Milk', 'eggs']);
  assert.match(made.text, /eggs \(1 already there\)/);
  await made.remove!();
  assert.deepEqual(kitchen.listItems.map((i) => i.id), ['old']);
  const again = await turnInto('grocery', note('milk'));
  assert.equal(again.remove, undefined, 'nothing new, so nothing to take back');
  assert.match(again.text, /^Already on/);
});

test('a work log to-do goes on today’s page, and undo takes that line off', async () => {
  await addTodo(USER, today, 'Email Sam');
  await addTodo(USER, today, 'Order parts');
  const made = await turnInto('worklog', note('Email Sam'));
  assert.equal(made.path, `/worklog?date=${today}`);
  assert.deepEqual((await getDay(USER, today)).todos.map((t) => t.text), ['Email Sam', 'Order parts', 'Email Sam']);
  await made.remove!();
  assert.deepEqual((await getDay(USER, today)).todos.map((t) => t.text), ['Email Sam', 'Order parts']);
  // One that matters: its "!" is in the margin, not in the words, and undo still finds it.
  const urgent = await turnInto('worklog', note('!! Call Lee'));
  assert.deepEqual((await getDay(USER, today)).todos.map((t) => [t.text, t.priority]).pop(), ['Call Lee', 2]);
  await urgent.remove!();
  assert.deepEqual((await getDay(USER, today)).todos.map((t) => t.text), ['Email Sam', 'Order parts']);
});

test('a habit is saved as the editor left it, and can be undone', async () => {
  const made = await habitFrom({ name: 'Stretch', kind: 'check', schedule: { type: 'daily' } });
  assert.deepEqual(habits.habits.map((h) => h.name), ['Stretch']);
  await made.remove!();
  assert.equal(habits.habits.length, 0);
});

test('when making it fails, it says why', async () => {
  down = true;
  try {
    for (const kind of ['chore', 'grocery', 'worklog'] as const) await assert.rejects(turnInto(kind, note('x')), /The list is full/);
  } finally { down = false; }
});
