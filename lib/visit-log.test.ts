import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVisitLog, MAX_VISITS, type Visit } from './visit-log';

const visit = (n: number): Visit => ({ timestamp: new Date(Date.UTC(2026, 11, 22) + n).toISOString(), path: `/p${n}` });

async function withFile(run: (file: string, saved: () => Visit[]) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visits-'));
  const file = path.join(dir, 'analytics.json');
  try { await run(file, () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [])); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('visits wait in memory, count at once, and reach the file together', () => withFile(async (file, saved) => {
  const log = createVisitLog(file);
  log.add(visit(1));
  log.add(visit(2));
  assert.deepEqual(saved(), [], 'no write per visit');
  assert.deepEqual(await log.all(), [visit(1), visit(2)]);
  await log.flush();
  assert.deepEqual(saved(), [visit(1), visit(2)]);
  log.add(visit(3));
  assert.deepEqual(await log.all(), [visit(1), visit(2), visit(3)]);
}));

test('reading while saving neither misses nor repeats a visit', () => withFile(async (file) => {
  const log = createVisitLog(file);
  for (let round = 0; round < 10; round++) {
    log.add(visit(round * 2));
    const flushing = log.flush();
    log.add(visit(round * 2 + 1));
    const [seen] = await Promise.all([log.all(), flushing]);
    assert.equal(seen.length, round * 2 + 2);
    assert.equal(new Set(seen.map((v) => v.path)).size, seen.length);
  }
}));

test('it saves by itself, and keeps the newest 10,000', () => withFile(async (file, saved) => {
  fs.writeFileSync(file, JSON.stringify(Array.from({ length: MAX_VISITS }, (_, i) => visit(i))));
  const log = createVisitLog(file, { flushEveryMs: 5 });
  log.add(visit(MAX_VISITS));
  assert.equal((await log.all()).length, MAX_VISITS);
  const hold = setInterval(() => {}, 50); // the log's own timer doesn't keep the process up
  for (let i = 0; i < 200 && saved().at(-1)?.path !== `/p${MAX_VISITS}`; i++) await new Promise((r) => setTimeout(r, 10));
  clearInterval(hold);
  assert.equal(saved().length, MAX_VISITS);
  assert.equal(saved()[0].path, '/p1');
  assert.equal(saved().at(-1)?.path, `/p${MAX_VISITS}`);
}));

test('a save on the way out loses nothing and repeats nothing, even in the middle of another', () => withFile(async (file, saved) => {
  const log = createVisitLog(file);
  log.add(visit(1));
  log.add(visit(1)); // the same page in the same millisecond is still two visits
  log.saveNow();
  log.saveNow();
  assert.equal(saved().length, 2);
  await log.flush();
  assert.equal(saved().length, 2, 'the server can take a while to stop, and flush once more');

  const other = path.join(path.dirname(file), 'other.json');
  const busy = createVisitLog(other);
  busy.add(visit(5));
  const flushing = busy.flush();
  await Promise.resolve();
  await Promise.resolve();
  busy.add(visit(6));
  busy.saveNow();
  assert.deepEqual(JSON.parse(fs.readFileSync(other, 'utf8')), [visit(5), visit(6)]);
  await flushing;
  busy.saveNow(); // the process ending runs it again, after the flush wrote its own version
  assert.deepEqual(JSON.parse(fs.readFileSync(other, 'utf8')).map((v: Visit) => v.path), ['/p5', '/p6']);
}));

// The build failed on this: on Linux the save under way read the file after the shutdown save had
// written it, and added its visit again. Windows reads first, so it never showed on the dev PC.
for (const order of ['before', 'after'] as const) {
  test(`stopping in the middle of a save that reads the file just ${order} it keeps each visit once`, (t) => withFile(async (file, saved) => {
    fs.writeFileSync(file, JSON.stringify([visit(1)]));
    const log = createVisitLog(file);
    log.add(visit(5));
    log.add(visit(5)); // still two visits
    const readFile = fsp.readFile;
    let stopped = () => {};
    const stop = new Promise<void>((r) => { stopped = r; });
    let reading = () => {};
    const started = new Promise<void>((r) => { reading = r; });
    t.mock.method(fsp, 'readFile', async (...args: Parameters<typeof readFile>) => {
      const early = order === 'before' ? await readFile(...args) : null;
      reading();
      await stop;
      return early ?? readFile(...args);
    });
    const flushing = log.flush();
    await started;
    log.add(visit(6));
    log.saveNow();
    stopped();
    await flushing;
    log.saveNow(); // as the process ends
    assert.deepEqual(saved().map((v) => v.path), ['/p1', '/p5', '/p5', '/p6']);
  }));
}

test('a damaged file is left alone, and the visits are kept', () => withFile(async (file) => {
  fs.writeFileSync(file, '[{"timestamp":');
  const log = createVisitLog(file);
  log.add(visit(1));
  const error = console.error;
  console.error = () => {};
  try { await assert.rejects(log.flush()); } finally { console.error = error; }
  assert.equal(fs.readFileSync(file, 'utf8'), '[{"timestamp":');
  fs.writeFileSync(file, '[]');
  assert.deepEqual(await log.all(), [visit(1)]);
}));
