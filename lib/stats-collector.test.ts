import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollector, MAX_POINTS, parseMemUsed, parseThermalZone, parseVcgencmd, SAVE_EVERY_MS, type StatPoint } from './stats-collector';
import { runExitSaves, saveOnExit, writeJsonSync } from './on-exit';

const reading = { temp: 48.3, ramUsed: 1.2, cpuLoad: 7.5 };
const minute = 60_000;

test('readings come straight from the kernel’s files, and nothing readable is null', () => {
  assert.equal(parseThermalZone('48312\n'), 48.3);
  assert.equal(parseThermalZone(''), null);
  assert.equal(parseThermalZone('N/A'), null);
  assert.equal(parseVcgencmd("temp=51.0'C\n"), 51);
  assert.equal(parseVcgencmd('command not found'), null);
  assert.equal(parseMemUsed('MemTotal:        8245692 kB\nMemFree:          401232 kB\nMemAvailable:    6148540 kB\n'), 2);
  assert.equal(parseMemUsed('MemTotal: 8245692 kB\n'), null);
});

test('points are live at once, the file is written every ten minutes', async () => {
  let time = Date.parse('2026-12-22T08:00:00Z');
  const saves: number[] = [];
  const old: StatPoint = { timestamp: '2026-12-22T07:59:00.000Z', temp: 40, ramUsed: 1, cpuLoad: 1 };
  const c = createCollector({ read: async () => reading, load: async () => [old, null, 'junk'], save: async (p) => { saves.push(p.length); }, now: () => time });
  await c.tick();
  assert.deepEqual(c.history(), [old, { timestamp: '2026-12-22T08:00:00.000Z', ...reading }]);
  assert.equal(c.unsaved()?.length, 2, 'kept for the way out');
  for (let i = 0; i < 25; i++) { time += minute; await c.tick(); }
  assert.equal(saves.length, 2, 'twice in 25 minutes');
  assert.equal(SAVE_EVERY_MS, 10 * minute);
  time += 5 * minute;
  await c.tick();
  assert.equal(saves.length, 3);
  assert.equal(c.unsaved(), null, 'nothing left to save right after a save');
});

test('only the last 24 hours are kept, and a file that can’t be read doesn’t stop it', async () => {
  const full = Array.from({ length: MAX_POINTS }, (_, i) => ({ timestamp: new Date(i * minute).toISOString(), ...reading }));
  const c = createCollector({ read: async () => reading, load: async () => full, save: async () => {} });
  await c.tick();
  assert.equal(c.history().length, MAX_POINTS);
  assert.equal(c.history()[0].timestamp, full[1].timestamp);

  const error = console.error;
  console.error = () => {};
  try {
    const damaged = createCollector({ read: async () => reading, load: async () => { throw new Error('damaged'); }, save: async () => {} });
    await damaged.tick();
    assert.equal(damaged.history().length, 1);
  } finally { console.error = error; }
});

test('a save that failed is tried again on the way out', async () => {
  let time = 0;
  const c = createCollector({ read: async () => reading, load: async () => [], save: async () => { throw new Error('disk full'); }, now: () => time });
  time = SAVE_EVERY_MS;
  await assert.rejects(c.tick(), /disk full/);
  assert.equal(c.unsaved()?.length, 1);
});

test('exit saves are synchronous, each on its own, and one listener serves them all', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'on-exit-'));
  const file = path.join(dir, 'sub', 'a.json');
  const before = process.listenerCount('SIGTERM');
  const error = console.error;
  console.error = () => {};
  try {
    saveOnExit('test-broken', () => { throw new Error('no'); });
    saveOnExit('test-good', () => writeJsonSync(file, [1]));
    saveOnExit('test-good', () => writeJsonSync(file, [1, 2]));
    assert.equal(process.listenerCount('SIGTERM'), before + 1);
    runExitSaves();
    fs.rmSync(file);
    // Next.js listens too and ends the process itself: ours only saves, before anything else can run.
    let nextStopped = 0;
    const next = () => { nextStopped++; };
    process.on('SIGTERM', next);
    process.emit('SIGTERM');
    process.removeListener('SIGTERM', next);
    assert.equal(nextStopped, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [1, 2]);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['a.json'], 'no temp file left');
  } finally {
    console.error = error;
    saveOnExit('test-broken', () => {});
    saveOnExit('test-good', () => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
