import test, { beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'fs';

// The page's one request, and who gets what from it.

type Answer = { status?: number; body?: unknown; fail?: boolean };
let asked: string[] = [];
let answers: Record<string, Answer> = {};
let path = '/today';
let clock = 1_000_000;

const g = globalThis as Record<string, unknown>;
const page = Object.assign(new EventTarget(), {});
Object.defineProperty(page, 'location', { get: () => ({ pathname: path }) });
g.window = page;
g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const kept = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
  key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; },
};
g.fetch = async (url: string) => {
  asked.push(url.split('?')[0]);
  const answer = answers[url.split('?')[0]] ?? { body: { success: true, from: 'route' } };
  if (answer.fail) throw new TypeError('offline');
  return Response.json(answer.body ?? {}, { status: answer.status ?? 200 });
};
const realNow = Date.now;
Date.now = () => clock;
process.on('exit', () => { Date.now = realNow; });

const SUMMARY = '/api/today/summary';
const summary = (parts: Record<string, unknown>) => ({ body: { success: true, account: 'ann', today: '2026-12-22', parts } });
/** A fresh copy of the module's state: moving to another page lets go of the last answer. */
async function visit(to: string) {
  const load = await import('../components/today/first-load');
  path = '/elsewhere';
  await load.summaryPart('hidden', 'reset');
  path = to;
  clock += 60_000;
  asked = [];
  return load;
}
beforeEach(() => { answers = {}; });

test('everyone on the page shares one request, and each is handed their part once', async () => {
  answers[SUMMARY] = summary({ habits: { ok: true, data: { data: { habits: [] } } }, tickets: { ok: true, data: { unread: 2 } } });
  const { firstFetch, summaryPart } = await visit('/today');
  const [habits, footer, card] = await Promise.all([firstFetch('habits', '/api/habits?today=x'), summaryPart('tickets', 'footer'), summaryPart('tickets', 'card')]);
  assert.deepEqual(await habits.json(), { success: true, data: { habits: [] } });
  assert.deepEqual([footer, card], [{ unread: 2 }, { unread: 2 }]);
  assert.deepEqual(asked, [SUMMARY]);
  // React runs effects twice in development: the second run gets the same answer.
  assert.ok((await firstFetch('habits', '/api/habits')).ok);
  assert.deepEqual(asked, [SUMMARY]);
  // Later it's a refresh, after a change or on coming back: that has to be a real one.
  clock += 500;
  assert.equal((await (await firstFetch('habits', '/api/habits')).json()).from, 'route');
  assert.equal(await summaryPart('tickets', 'card'), null);
  assert.deepEqual(asked, [SUMMARY, '/api/habits']);
});

test('a part that failed, or isn’t there, asks its own route', async () => {
  answers[SUMMARY] = summary({ chores: { ok: false }, study: { ok: true, data: { reviewsDue: 1 } } });
  const { firstFetch } = await visit('/today');
  assert.equal((await (await firstFetch('chores', '/api/chores')).json()).from, 'route');
  assert.equal((await (await firstFetch('notes', '/api/quick-notes')).json()).from, 'route');
  assert.equal((await (await firstFetch('study', '/api/study/plan')).json()).reviewsDue, 1);
  assert.deepEqual(asked, [SUMMARY, '/api/chores', '/api/quick-notes']);
});

test('no answer at all: every card is on its own, as before', async () => {
  answers[SUMMARY] = { fail: true };
  const { firstFetch, summaryHasAccount } = await visit('/today');
  assert.equal((await (await firstFetch('habits', '/api/habits')).json()).from, 'route');
  assert.equal(await summaryHasAccount(), false);
});

test('signed out: account-only parts say so without asking, the rest ask', async () => {
  answers[SUMMARY] = { status: 401, body: { success: false } };
  const { firstFetch, summaryHasAccount } = await visit('/today');
  assert.equal((await firstFetch('habits', '/api/habits')).status, 401);
  assert.equal((await firstFetch('kitchen', '/api/recipes/kitchen')).status, 200);
  assert.equal(await summaryHasAccount(), false);
  assert.deepEqual(asked, [SUMMARY, '/api/recipes/kitchen']);
});

test('an old answer isn’t used, other pages never start one, and Home waits to be told', async () => {
  answers[SUMMARY] = summary({ habits: { ok: true, data: {} }, jots: { ok: true, data: { open: 3 } } });
  let load = await visit('/today');
  await load.summaryPart('jots');
  clock += 30_000;
  assert.equal(await load.summaryPart('habits'), null);
  assert.deepEqual(asked, [SUMMARY]);

  load = await visit('/habits');
  await load.firstFetch('habits', '/api/habits');
  assert.deepEqual(asked, ['/api/habits']);

  load = await visit('/');
  assert.equal(await load.summaryPart('jots', 'visitor'), null);
  assert.deepEqual(asked, []);
  load.startSummary('home');
  load.startSummary('home');
  assert.deepEqual(await load.summaryPart('jots', 'rooms'), { open: 3 });
  assert.deepEqual(asked, [SUMMARY]);
});

test('the same route asked for twice at once is asked once', async () => {
  const { sharedJson } = await visit('/habits');
  await Promise.all([sharedJson('/api/recipes'), sharedJson('/api/recipes')]);
  assert.deepEqual(asked, ['/api/recipes']);
  await sharedJson('/api/recipes');
  assert.equal(asked.length, 2);
});

test('linked habits look back once a day, once the page has settled', () => {
  const hook = readFileSync('components/habits/useHabits.ts', 'utf-8');
  assert.match(hook, /mode !== 'device' && !catchUp\) return/);
  assert.match(hook, /useCatchUpDue\(mode === 'account', today, linksKey\)/);
});
