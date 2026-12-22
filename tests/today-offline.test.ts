import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'fs';
import { localToday } from '../lib/habits/dates';

// Today's one request and the queue of unsent changes (components/offline/outbox.ts), together:
// the request feeds the copies this device keeps, and every tick goes through the queue.

const kept = new Map<string, string>();
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
let path = '/today';
const page = new EventTarget();
Object.defineProperty(page, 'location', { get: () => ({ pathname: path }) });
put('window', page);
put('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
put('navigator', {});
put('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
  key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; },
});

const TODAY = localToday();
const habit = { id: 'h', name: 'Water', emoji: '💧', color: 1, target: 8, kind: 'count', unit: 'glasses', days: [0, 1, 2, 3, 4, 5, 6], createdOn: '2026-01-01' };
const chore = { id: 'c', name: 'Vacuum', due: TODAY, repeat: null, assignee: null, createdOn: '2026-01-01' };
const followUps = ['Call the dentist', 'Book flights'].map((text, index) => ({ date: TODAY, talkId: 't', topic: 'Plans', index, text }));
const parts = () => ({
  habits: { ok: true, data: { data: { habits: [habit], log: { [TODAY]: { h: 3 } } } } },
  chores: { ok: true, data: { data: { chores: [chore], log: [] }, household: { me: 'ann', members: [] } } },
  journal: { ok: true, data: { entry: { text: 'Dear diary', createdAt: 'x', updatedAt: 'x', talks: [{ id: 't', topic: 'Plans', transcript: '', createdAt: 'x' }] }, before: 4 } },
  followUps: { ok: true, data: { todo: followUps } },
  habitCount: { ok: true, data: { due: 1, done: 0 } },
  choresDue: { ok: true, data: { count: 1 } },
  wrote: { ok: true, data: { today: true } },
});
const net = { up: true, asked: [] as string[], sent: [] as { url: string; method?: string; body: any }[] };
put('fetch', async (url: string, init: RequestInit = {}) => {
  const route = url.split('?')[0];
  net.asked.push(route);
  if (!net.up) throw new TypeError('offline');
  if (route === '/api/today/summary') return Response.json({ success: true, account: 'ann', today: TODAY, parts: parts() });
  if (init.body) {
    net.sent.push({ url: route, method: init.method, body: JSON.parse(String(init.body)) });
    return Response.json({ success: true, data: route === '/api/habits' ? { habits: [habit], log: {} } : { chores: [chore], log: [] }, summary: null, todo: followUps });
  }
  return Response.json({ success: true, account: 'ann', data: { habits: [], log: {} }, from: 'route' });
});

async function visit(to: string) {
  const first = await import('../components/today/first-load');
  path = '/elsewhere';
  await first.summaryPart('hidden', 'reset');
  path = to;
  net.asked = [];
  if (to === '/') first.startSummary('home');
  return { first, outbox: await import('../components/offline/outbox'), journal: await import('../components/today/journal'), cards: await import('../components/today/cards'), kept: await import('../components/journal/kept') };
}
const waiting = () => [...kept.keys()].filter((k) => k.startsWith('offline:out:')).length;
const copies = () => [...kept.keys()].filter((k) => k.startsWith('offline:known:'));

test('one request says whose it is and fills the copies this device keeps', async () => {
  const { first, outbox, journal, kept: here } = await visit('/today');
  const [habits, chores, day] = await Promise.all([
    outbox.load('/api/habits', () => first.firstAnswer('habits')), outbox.load('/api/chores', () => first.firstAnswer('chores')),
    journal.fetchToday(TODAY), journal.fetchFollowUps(),
  ]);
  assert.ok(habits && habits !== 'signed-out' && chores && chores !== 'signed-out');
  assert.deepEqual([habits.ok.account, chores.ok.account, outbox.account(), day], ['ann', 'ann', 'ann', true]);
  assert.equal((chores.ok.household as { me: string }).me, 'ann');
  assert.deepEqual(net.asked, ['/api/today/summary']);
  outbox.keep('habits', habits.ok.data);
  outbox.keep('chores', { data: chores.ok.data, household: chores.ok.household });
  assert.deepEqual(journal.todayOnDevice(TODAY), { written: true, text: 'Dear diary', mood: null, streak: 5 });
  assert.deepEqual(here.listOnDevice()?.todo.map((f) => f.text), ['Call the dentist', 'Book flights']);
});

test('a talk’s transcript already here isn’t lost to an answer that leaves it out', async () => {
  const { journal, outbox, kept: here } = await visit('/today');
  const { keepDay } = await import('../lib/offline/views');
  keepDay(outbox.store, 'ann', TODAY, { text: 'Old', createdAt: 'x', updatedAt: 'x', talks: [{ id: 't', topic: 'Plans', transcript: 'All of it', createdAt: 'x' }] });
  await journal.fetchToday(TODAY);
  const { entry } = here.dayOnDevice(TODAY);
  assert.deepEqual([entry?.text, entry?.talks?.[0].transcript], ['Dear diary', 'All of it']);
});

test('with no connection it’s asked for once, and what was here last is shown', async () => {
  net.up = false;
  const { first, outbox, journal, cards } = await visit('/today');
  assert.equal(await outbox.load('/api/habits', () => first.firstAnswer('habits')), null);
  assert.deepEqual(net.asked, ['/api/today/summary'], 'not asked a second time by its own route');
  assert.ok(outbox.known('habits') && outbox.known('chores'));
  assert.equal(await journal.fetchToday(TODAY), null);
  assert.equal(journal.todayOnDevice(TODAY)?.streak, 5);

  // Home's counts come from the same copies.
  await visit('/');
  assert.deepEqual(await cards.loadHabitCount('rooms'), { due: 1, done: 0 });
  assert.equal(await cards.loadChoresDue('rooms'), 1);
  assert.equal(await cards.loadJournalOpen('rooms'), false);
  await assert.rejects(cards.loadQuestion(TODAY, 'rooms'), 'not the same as a day with no question');
});

test('ticks from /open and the follow-ups wait in the queue, show at once, and undo is the opposite change', async () => {
  const { outbox, cards, kept: here } = await visit('/');
  const { tickOff } = await import('../components/today/ticks');
  net.sent = [];
  const seen = { due: TODAY, last: null };
  await tickOff({ type: 'chore', id: 'c', seen }, 'Vacuum');
  await tickOff({ type: 'habit', id: 'h', value: 8, before: 3 }, 'Water');
  const undoFollow = await tickOff({ type: 'followUp', date: TODAY, talkId: 't', index: 0 }, 'Call the dentist');
  await outbox.flush();
  assert.equal(waiting(), 3);
  assert.deepEqual(outbox.changesHere().map((c) => c.label), ['Vacuum', 'Water', 'Call the dentist']);
  assert.deepEqual(here.listOnDevice()?.todo.map((f) => f.text), ['Book flights']);
  assert.deepEqual(await cards.loadHabitCount('a'), { due: 1, done: 1 });
  assert.equal(await cards.loadChoresDue('a'), 0);

  // Back: Home's own answer is from before the ticks, so they still count.
  net.up = true;
  await visit('/');
  assert.equal(await cards.loadChoresDue('b'), 0);
  await outbox.flush();
  assert.equal(waiting(), 0);
  assert.deepEqual(net.sent.map((s) => s.url), ['/api/chores', '/api/habits', '/api/journal']);
  assert.ok(net.sent.every((s) => s.body.account === 'ann' && s.body.change && s.body.madeOn === TODAY));
  assert.deepEqual(net.sent[0].body.action.seen, seen);
  assert.deepEqual([net.sent[2].method, net.sent[2].body.followUp, net.sent[2].body.done], ['PATCH', 0, true]);

  net.sent = [];
  await undoFollow();
  const undoChore = await tickOff({ type: 'chore', id: 'c', seen }, 'Vacuum');
  await undoChore();
  await outbox.flush();
  assert.equal(net.sent[0].body.done, false);
  assert.deepEqual(net.sent[2].body.action, { type: 'undo', entryId: net.sent[1].body.action.entryId });
});

test('what goes straight away says so when it doesn’t save', async () => {
  const { tickOff } = await import('../components/today/ticks');
  net.up = false;
  await assert.rejects(tickOff({ type: 'note', id: 'n' }, 'Milk'), /didn’t save/);
  net.up = true;
});

test('an answer asked for before a change went through isn’t put over it', async () => {
  const { first, outbox } = await visit('/today');
  await first.summaryPart('hidden');
  outbox.add({ lane: 'chores', day: TODAY, body: { action: { type: 'delete', id: 'c' } } });
  await outbox.flush();
  assert.equal(await first.firstAnswer('chores'), undefined);
  assert.ok(await first.firstAnswer('habits'), 'the others still stand');
});

test('signing out takes every copy, and what’s left of the answer isn’t the next person’s', async () => {
  const { first, outbox } = await visit('/today');
  await first.summaryPart('hidden');
  outbox.keep('today-hidden', ['study']);
  assert.ok(copies().some((k) => k.endsWith(':journal-streak')));
  outbox.forgetAccount();
  assert.deepEqual(copies(), []);
  assert.equal(await first.summaryPart('habits', 'after'), null);
});

test('the hooks take their first answer from the page’s, and nothing on these pages writes past the queue', () => {
  assert.match(readFileSync('components/habits/useHabits.ts', 'utf-8'), /loadPage\(.*firstAnswer\('habits'\)\)/);
  assert.match(readFileSync('components/chores/useChores.ts', 'utf-8'), /loadPage\(.*firstAnswer\('chores'\)\)/);
  const files = ['app/today', 'app/open', 'components/today', 'components/home', 'components/habits', 'components/chores']
    .flatMap((dir) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`));
  assert.ok(files.length > 10);
  // The household's own route isn't one of the three.
  const direct = /['"`]\/api\/(habits|chores|journal)['"`][^;]{0,80}(method|action|done)\b|['"](POST|PUT|PATCH)['"], ['"]\/api\/(habits|chores|journal)['"]/;
  assert.match("send('POST', '/api/chores', { action", direct);
  assert.match("fetch('/api/journal', {\n      method: 'PUT'", direct);
  for (const file of files) assert.doesNotMatch(readFileSync(file, 'utf-8'), direct, file);
});

// With no connection the level went by what was on the page alone: "Lv 1", then "Level up!" once back.
test('the level holds with no connection, and is left out when it was never known', async () => {
  const { cards, outbox } = await visit('/today');
  outbox.signedIn('ann');
  net.up = false;
  assert.equal(await cards.loadXp(true, 'habits', 'chores'), null);
  (await import('../components/progress/otherXp')).keepXp({ questions: 40, workouts: 300, study: 5, skills: 0 });
  await visit('/today');
  assert.deepEqual(await cards.loadXp(true, 'habits', 'chores'), { questions: 40, habits: 0, chores: 0, workouts: 300, study: 5, skills: 0 });
  outbox.forgetAccount();
  assert.deepEqual(copies(), []);
  net.up = true;
});
