import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readJson, writeJsonAtomic } from '@/lib/json-store';
import { tickGolfHabits } from '@/lib/golf/habits';
import { readOn } from '@/lib/reader/items';
import { readReadingDays, saveProgress } from '@/lib/reader/store';
import { addDays, dayAtOffset } from './dates';
import { HABIT_LINKS } from './habits';
import { habitMeta } from './stats';
import { tickLinkedHabits } from './sync';

const utcToday = () => new Date().toISOString().slice(0, 10);
const habit = (id: string, link: string | undefined, extra = {}) => ({ id, name: id, kind: 'check', target: 1, color: 1, createdOn: '2026-01-01', ...(link ? { link } : {}), ...extra });

async function inTemp(run: (dir: string, file: string) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'habit-sync-'));
  try { await run(dir, path.join(dir, '.data', 'habits', 'u-1.json')); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

test('every link ticks its own habits and no others, once', () => inTemp(async (baseDir, file) => {
  const today = utcToday();
  await writeJsonAtomic(file, { habits: [...HABIT_LINKS.map((link) => habit(`h-${link}`, link)), habit('h-plain', undefined), habit('h-old', 'golf', { archivedOn: '2026-02-01' })], log: {} });
  for (const link of HABIT_LINKS) {
    assert.equal(await tickLinkedHabits('u-1', link, today, { today, baseDir }), true, link);
    assert.equal(await tickLinkedHabits('u-1', link, today, { today, baseDir }), false, `${link} again`);
  }
  assert.deepEqual(Object.keys((await readJson<any>(file, {})).log[today]).sort(), HABIT_LINKS.map((l) => `h-${l}`).sort());
}));

test('someone with no habits never gets a habits file, and a damaged one never fails the save it follows', () => inTemp(async (baseDir, file) => {
  assert.equal(await tickLinkedHabits('u-1', 'food', utcToday(), { baseDir }), false);
  await assert.rejects(fs.access(file));
  assert.equal(await tickLinkedHabits('../u', 'food', utcToday(), { baseDir }), false);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '{ nope');
  const log = console.error;
  console.error = () => {};
  try { assert.equal(await tickLinkedHabits('u-1', 'food', utcToday(), { baseDir }), false); } finally { console.error = log; }
  assert.equal(await fs.readFile(file, 'utf-8'), '{ nope');
}));

// Loading the file as of the workout's day used to drop every tick after it.
test('something saved for an earlier day keeps the ticks made since', () => inTemp(async (baseDir, file) => {
  const today = utcToday();
  const back = addDays(today, -4);
  await writeJsonAtomic(file, { habits: [habit('h-lift', 'workout'), habit('h-read', undefined, { createdOn: addDays(today, -1) })], log: { [today]: { 'h-read': 1, 'h-lift': 1 } } });
  assert.equal(await tickLinkedHabits('u-1', 'workout', back, { baseDir }), true);
  const saved = await readJson<any>(file, {});
  assert.deepEqual(saved.log, { [today]: { 'h-read': 1, 'h-lift': 1 }, [back]: { 'h-lift': 1 } });
  assert.equal(saved.habits[1].createdOn, addDays(today, -1));
}));

test('days: late ones count for a habit already there, days ahead never do', () => inTemp(async (baseDir, file) => {
  const today = utcToday();
  const old = addDays(today, -30);
  await writeJsonAtomic(file, { habits: [habit('h-long', 'golf'), habit('h-new', 'golf', { createdOn: today })], log: {} });
  await tickLinkedHabits('u-1', 'golf', [old, addDays(today, -2), addDays(today, 1), null], { today, baseDir });
  assert.deepEqual((await readJson<any>(file, {})).log, { [old]: { 'h-long': 1 }, [addDays(today, -2)]: { 'h-long': 1, 'h-new': 1 } });
  assert.equal(await tickLinkedHabits('u-1', 'golf', addDays(today, 5), { baseDir }), false);
}));

test('the day is the person’s own, not the server’s', () => {
  assert.equal(dayAtOffset('2026-12-22T02:30:00.000Z', 300), '2026-12-21'); // 9:30 pm in New York
  assert.equal(dayAtOffset('2026-12-21T23:30:00.000Z', -600), '2026-12-22'); // the next morning in Sydney
  assert.equal(dayAtOffset(Date.parse('2026-12-22T02:30:00.000Z'), 'x'), '2026-12-22');
  assert.equal(dayAtOffset('nope', 0), null);
});

test('reading counts when the position moves, not when a book is ticked finished', () => {
  const at = { anchor: { page: 3 }, pct: 0.2, at: 5 } as any;
  assert.equal(readOn(undefined, at), true);
  assert.equal(readOn(at, { ...at, at: 9, pct: 0.21 }), true);
  assert.equal(readOn(at, { ...at, at: 9, finishedAt: 9 }), false);
  assert.equal(readOn(undefined, { ...at, pct: 0, finishedAt: 9 }), false);
});

test('a finished round counts for the people who played it, not the scorekeeper', async () => {
  const cwd = process.cwd();
  await inTemp(async (dir) => {
    const day = addDays(utcToday(), -1);
    for (const id of ['u-1', 'u-2', 'keeper']) await writeJsonAtomic(path.join(dir, '.data', 'habits', `${id}.json`), { habits: [habit('h', 'golf')], log: {} });
    const round = { id: 'r', scorerId: 'keeper', date: `${day}T15:00:00.000Z`, finishedAt: null as string | null, players: [{ id: 'a', name: 'A', userId: 'u-1' }, { id: 'b', name: 'B', userId: 'u-2' }, { id: 'c', name: 'C' }] };
    const log = async (id: string) => (await readJson<any>(path.join(dir, '.data', 'habits', `${id}.json`), {})).log;
    process.chdir(dir);
    try {
      await tickGolfHabits(round as any, 0);
      assert.deepEqual(await log('u-1'), {});
      await tickGolfHabits({ ...round, finishedAt: `${day}T19:00:00.000Z` } as any, 0);
    } finally { process.chdir(cwd); }
    assert.deepEqual([await log('u-1'), await log('u-2'), await log('keeper')], [{ [day]: { h: 1 } }, { [day]: { h: 1 } }, {}]);
  });
});

test('a linked habit says where its ticks come from', () => {
  for (const link of HABIT_LINKS) assert.match(habitMeta(habit('h', link, { schedule: { type: 'daily' } }) as any, {}, '2026-12-21', '2026-12-21', new Set()), /auto from \S/);
});

test('the Reader keeps the days a position moved on', async () => {
  const cwd = process.cwd();
  await inTemp(async (dir) => {
    process.chdir(dir);
    try {
      await writeJsonAtomic(path.join(dir, '.data', 'reader', 'u-1', 'library.json'), { books: [{ id: 'b1' }], folders: [], seqs: {} });
      const at = Date.parse('2026-12-22T02:30:00.000Z');
      const place = (over = {}) => ({ book: 'b1', anchor: { page: 3 }, pct: 0.2, at, ...over });
      const now = at + 86_400_000;
      assert.deepEqual(await saveProgress('u-1', [place()], now, 300), ['2026-12-21']);
      // The same reading sent again, then marked finished the next day: nothing new was read.
      assert.deepEqual(await saveProgress('u-1', [place()], now, 300), []);
      assert.deepEqual(await saveProgress('u-1', [place({ at: now, finishedAt: now })], now, 300), []);
      assert.deepEqual(await saveProgress('u-1', [{ ...place({ at: now + 1, pct: 0.5 }), book: 'gone' }], now + 1, 300), []);
      assert.deepEqual(await readReadingDays('u-1'), ['2026-12-21']);
    } finally { process.chdir(cwd); }
  });
});
