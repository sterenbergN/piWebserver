import fs from 'fs';
import path from 'path';
import { readJson, withLock, writeJsonAtomic } from './json-store';
import { saveOnExit, writeJsonSync } from './on-exit';

// The page-view log behind Admin › Overview. It's one JSON file of up to 10,000 visits, and each
// visit used to rewrite all of it. New ones now wait in memory and are added together once a
// minute (and when the server stops). The file stays the record: what's in memory is only what
// it hasn't got yet, so a restored backup isn't written over with old numbers.

export type Visit = { timestamp: string; path: string };
export const MAX_VISITS = 10_000;
export const FLUSH_EVERY_MS = 60_000;

const key = (v: Visit) => `${v.timestamp} ${v.path}`;

export function createVisitLog(file: string, { flushEveryMs = FLUSH_EVERY_MS } = {}) {
  let waiting: Visit[] = [];
  /** Taken out of `waiting` and on their way into the file. Only ever filled while the file's lock is held. */
  let writing: Visit[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void flush().catch(() => { /* logged; tried again below */ }); }, flushEveryMs);
    timer.unref?.();
  };

  function add(visit: Visit) {
    waiting.push(visit);
    if (waiting.length > MAX_VISITS) waiting = waiting.slice(-MAX_VISITS);
    schedule();
  }

  /** Adds what's waiting to the file. If that fails they go back to waiting and it's tried again. */
  const flush = () => withLock(file, async () => {
    if (!waiting.length) return;
    writing = waiting;
    waiting = [];
    try {
      const saved = await readJson<Visit[]>(file, []);
      // The server may have begun to stop since, and saveNow put some of these in the file before it was read.
      const have = new Set(written.length ? saved.slice(-written.length).map(key) : []);
      const adding = writing.filter((v) => !(written.includes(v) && have.has(key(v))));
      await writeJsonAtomic(file, [...saved, ...adding].slice(-MAX_VISITS));
    } catch (error) {
      console.error('Saving the visit log failed; it will be tried again', error);
      waiting = [...writing, ...waiting].slice(-MAX_VISITS);
      schedule();
      throw error;
    } finally {
      writing = [];
    }
  });

  /** Every visit kept, the newest ones included. Under the lock, so none is missed or counted twice. */
  const all = () => withLock(file, async () => {
    const saved = await readJson<Visit[]>(file, []);
    return [...saved, ...waiting].slice(-MAX_VISITS);
  });

  /** What saveNow has written. Checked again as the process ends: a flush it cut into may have put its own version over it. */
  let written: Visit[] = [];

  /** For the way out: no waiting, and safe to run twice or in the middle of a flush. */
  function saveNow() {
    const mine = [...new Set([...written, ...writing, ...waiting])];
    if (!mine.length) return;
    const saved: Visit[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8') || '[]') : [];
    const have = new Set(saved.slice(-mine.length).map(key));
    const missing = mine.filter((v) => !have.has(key(v)));
    if (missing.length) writeJsonSync(file, [...saved, ...missing].slice(-MAX_VISITS));
    written = mine;
    waiting = []; // or the next flush would add them a second time
  }

  return { add, flush, all, saveNow };
}

const store = globalThis as { _visitLog?: ReturnType<typeof createVisitLog> };

export function visitLog() {
  if (!store._visitLog) {
    const log = createVisitLog(path.join(process.cwd(), '.data', 'analytics.json'));
    store._visitLog = log;
    saveOnExit('the visit log', log.saveNow);
  }
  return store._visitLog;
}
