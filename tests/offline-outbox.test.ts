import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyChoresData, normalizeChoresData, seenNow, type ChoresData } from '@/lib/chores/chores';
import { saveChoreChange } from '@/lib/chores/save';
import { choreXp } from '@/lib/chores/stats';
import { addDays, type DateKey } from '@/lib/habits/dates';
import { emptyHabitsData, normalizeHabitsData, type HabitAction, type HabitsData } from '@/lib/habits/habits';
import { saveHabitChange } from '@/lib/habits/save';
import { bothTexts, dayView, entryKey, listView, nextWrite, settledWrite, unsentWrite } from '@/lib/journal/device';
import { saveEntryWrite } from '@/lib/journal/entry-save';
import { textMark, type EntryClash } from '@/lib/journal/entry-write';
import { emptyJournal, summarize, type JournalData } from '@/lib/journal/journal';
import { accountsWaiting, addChange, dropAll, leaseLock, listChanges, readNews, addNews, retryDelay, rewriteChange, sendChanges, type Change, type SenderLock, type Verdict } from '@/lib/offline/outbox';
import { hasChange, rememberChange, sentChange } from '@/lib/offline/request';
import { readAnswer, requestFor } from '@/lib/offline/send';
import { deviceStore, forgetKnown, KNOWN, OUT, readKnown, writeKnown, type KeyValue } from '@/lib/offline/store';
import { choresView, habitsView, keepAnswer, keepDay, knownDay, refusedText } from '@/lib/offline/views';

const TODAY = new Date().toISOString().slice(0, 10);
let n = 0;
const newId = () => `s${++n}`;

function phone(room = Infinity): KeyValue & { map: Map<string, string> } {
  const map = new Map<string, string>();
  const used = (skip: string) => [...map].reduce((sum, [k, v]) => sum + (k === skip ? 0 : v.length), 0);
  return {
    map,
    get: (k) => map.get(k) ?? null,
    set: (k, v) => { if (used(k) + v.length > room) throw new Error('QuotaExceeded'); map.set(k, v); },
    remove: (k) => { map.delete(k); },
    keys: () => [...map.keys()],
  };
}

/** The site, through the same functions its routes use. `lose`: it saves, but the answer never gets back. */
function site(household = ['ann', 'sam']) {
  const s = {
    habits: { ...emptyHabitsData() } as HabitsData,
    chores: { ...emptyChoresData() } as ChoresData,
    journal: emptyJournal() as JournalData,
    signedIn: 'ann' as string | null,
    down: false,
    lose: 0,
    got: [] as string[],
    send: async (change: Change, account: string): Promise<Verdict> => {
      if (s.down) return readAnswer(null);
      await null;
      const body = JSON.parse(requestFor(change, account, TODAY).body);
      s.got.push(change.id);
      const answer = handle(change, body);
      if (s.lose > 0) { s.lose--; return readAnswer(null); }
      return readAnswer(answer);
    },
  };
  const handle = (change: Change, body: Record<string, any>) => {
    if (!s.signedIn) return { status: 401, body: { success: false } };
    try {
      const sent = sentChange(body, s.signedIn);
      if (change.lane === 'habits') return { status: 200, body: { success: true, data: saveHabitChange(s.habits, body.action, sent, newId) } };
      if (change.lane === 'chores') {
        const next = normalizeChoresData(s.chores, sent.today);
        const already = saveChoreChange(next, s.chores, { ...body.action, by: s.signedIn }, sent, newId);
        Object.assign(s.chores, next);
        assert.ok(household.includes(s.signedIn));
        return { status: 200, body: { success: true, data: next, ...(already ? { already } : {}) } };
      }
      const result = saveEntryWrite(s.journal, body, sent, new Date().toISOString());
      if ('clash' in result) return { status: 409, body: { success: false, clash: result.clash } };
      return { status: 200, body: { success: true, summary: result.entry ? summarize(body.date, result.entry) : null } };
    } catch (error) {
      return { status: (error as { status?: number }).status ?? 400, body: { success: false, message: (error as Error).message } };
    }
  };
  return s;
}

const free: SenderLock = async (_account, job) => { await job(); return true; };
const flush = (store: KeyValue, account: string, server: ReturnType<typeof site>, extra: Partial<Parameters<typeof sendChanges>[0]> = {}) => sendChanges({
  store, account, send: server.send, lock: free,
  onSent: (change, answer) => keepAnswer(store, account, change, answer, TODAY),
  onRefused: (change, message) => addNews(store, account, refusedText(change, message)),
  ...extra,
});

const habit = (store: KeyValue, account: string, action: HabitAction, day: DateKey = TODAY, label?: string) => addChange(store, account, { lane: 'habits', day, label, body: { action } });
const withHabit = (server: ReturnType<typeof site>, id = 'h1', kind = 'check') => { server.habits.habits.push({ id, name: id, emoji: '✅', color: 1, kind: kind as 'check', target: 1, unit: '', schedule: { type: 'daily' }, createdOn: addDays(TODAY, -40) }); };

test('changes go out in the order they were made, and nothing is left when they’re all in', async () => {
  const [store, server] = [phone(), site()];
  habit(store, 'ann', { type: 'save', habit: { name: 'Read' }, newId: 'read' });
  habit(store, 'ann', { type: 'log', habitId: 'read', date: TODAY, value: 1 });
  habit(store, 'ann', { type: 'save', habit: { name: 'Read more', id: 'read' } });
  assert.deepEqual(await flush(store, 'ann', server), { trouble: null, busy: false });
  assert.equal(server.habits.habits[0].name, 'Read more');
  assert.equal(server.habits.log[TODAY].read, 1);
  assert.deepEqual(listChanges(store, 'ann'), []);
  assert.equal(readKnown<HabitsData>(store, 'ann', 'habits')!.habits[0].name, 'Read more');
});

test('no signal keeps everything; a lost answer is sent again and changes nothing twice', async () => {
  const [store, server] = [phone(), site()];
  server.down = true;
  // Without its id, the second "save" would make a second habit.
  habit(store, 'ann', { type: 'save', habit: { name: 'Read' } });
  assert.equal((await flush(store, 'ann', server)).trouble, 'offline');
  assert.equal(listChanges(store, 'ann').length, 1);
  server.down = false;
  server.lose = 1;
  assert.equal((await flush(store, 'ann', server)).trouble, 'offline');
  assert.equal(server.habits.habits.length, 1);
  assert.equal(listChanges(store, 'ann').length, 1);
  assert.equal((await flush(store, 'ann', server)).trouble, null);
  assert.equal(server.got.length, 2);
  assert.equal(server.got[0], server.got[1]);
  assert.equal(server.habits.habits.length, 1);
});

test('the server’s memory of ids is bounded and leaves the rest of the file alone', () => {
  const stored = { version: 1 } as Record<string, unknown>;
  for (let i = 0; i < 500; i++) rememberChange(stored, `id-${i}`);
  assert.equal((stored.recentChanges as string[]).length, 400);
  assert.ok(hasChange(stored, 'id-499') && !hasChange(stored, 'id-5') && !hasChange(stored, undefined));
  assert.equal(stored.version, 1);
});

test('a refused change is dropped with a message and the ones after it still go', async () => {
  const [store, server] = [phone(), site()];
  withHabit(server);
  habit(store, 'ann', { type: 'log', habitId: 'gone', date: TODAY, value: 1 }, TODAY, 'Stretch');
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: TODAY, value: 1 });
  assert.equal((await flush(store, 'ann', server)).trouble, null);
  assert.equal(server.habits.log[TODAY].h1, 1);
  assert.deepEqual(readNews(store, 'ann').map((x) => x.text), ['“Stretch” wasn’t saved: That habit no longer exists.']);
});

test('answers: only the site’s own JSON can drop a change', () => {
  assert.deepEqual(readAnswer({ status: 200, body: null }), { kind: 'again', why: 'offline' }); // a café's sign-in page
  assert.deepEqual(readAnswer({ status: 404, body: null }), { kind: 'again', why: 'offline' });
  assert.deepEqual(readAnswer({ status: 502, body: null }), { kind: 'again', why: 'server' });
  assert.deepEqual(readAnswer({ status: 500, body: { success: false, message: 'Server error' } }), { kind: 'again', why: 'server' });
  assert.deepEqual(readAnswer({ status: 401, body: { success: false } }), { kind: 'signed-out' });
  assert.deepEqual(readAnswer({ status: 400, body: { success: false, message: 'No' } }), { kind: 'refused', message: 'No' });
  assert.deepEqual([1, 2, 3, 20].map(retryDelay), [5_000, 10_000, 20_000, 300_000]);
});

test('trouble with one lane doesn’t hold up the others', async () => {
  const [store, server] = [phone(), site()];
  withHabit(server);
  addChange(store, 'ann', { lane: 'chores', day: TODAY, body: { action: { type: 'save', chore: { name: 'Bins' } } } });
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: TODAY, value: 1 });
  const send = async (c: Change, account: string): Promise<Verdict> => (c.lane === 'chores' ? { kind: 'again', why: 'server' } : server.send(c, account));
  assert.equal((await flush(store, 'ann', server, { send })).trouble, 'server');
  assert.equal(server.habits.log[TODAY].h1, 1);
  assert.deepEqual(listChanges(store, 'ann').map((c) => c.lane), ['chores']);
});

test('accounts: nobody’s changes are sent or shown as anyone else’s', async () => {
  const [store, server] = [phone(), site()];
  withHabit(server);
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: TODAY, value: 1 });
  writeKnown(store, 'ann', 'habits', server.habits);
  // Sam signs in on the same phone while Ann's page is still open: her page's queue is turned away.
  server.signedIn = 'sam';
  assert.equal((await flush(store, 'ann', server)).trouble, 'signed-out');
  assert.equal((await flush(store, 'sam', server)).trouble, null);
  assert.deepEqual(server.habits.log, {});
  assert.deepEqual(listChanges(store, 'sam'), []);
  assert.deepEqual(accountsWaiting(store), ['ann']);
  forgetKnown(store, { allBut: 'sam' });
  assert.equal(readKnown(store, 'ann', 'habits'), null);
  // Signed out keeps them too; back as Ann they go.
  server.signedIn = null;
  assert.equal((await flush(store, 'ann', server)).trouble, 'signed-out');
  server.signedIn = 'ann';
  assert.equal((await flush(store, 'ann', server)).trouble, null);
  assert.equal(server.habits.log[TODAY].h1, 1);
  // A page that has moved to another account stops.
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: TODAY, value: 0 });
  await flush(store, 'ann', server, { current: () => false });
  assert.equal(listChanges(store, 'ann').length, 1);
  dropAll(store, 'ann');
  assert.ok(!store.keys().some((k) => k.startsWith(`${OUT}ann:`)));
});

test('one account’s id at the start of another’s doesn’t mix them up', () => {
  const store = phone();
  habit(store, 'ann2', { type: 'delete', id: 'x' });
  writeKnown(store, 'ann2', 'habits', {});
  forgetKnown(store, { only: 'ann' });
  dropAll(store, 'ann');
  assert.equal(listChanges(store, 'ann2').length, 1);
  assert.ok(readKnown(store, 'ann2', 'habits'));
});

test('two tabs: one sends at a time, and even both at once applies each change once', async () => {
  const [store, server] = [phone(), site()];
  withHabit(server);
  for (const name of ['A', 'B', 'C']) habit(store, 'ann', { type: 'save', habit: { name } });
  const tab = (me: string) => flush(store, 'ann', server, { lock: leaseLock(store, me, { wait: () => new Promise((r) => setTimeout(r, 5)) }) });
  const results = await Promise.all([tab('one'), tab('two')]);
  assert.equal(results.filter((r) => r.busy).length, 1);
  assert.equal(server.got.length, 3);
  assert.equal(server.habits.habits.length, 4);
  // A tab that died with the lease doesn't stop the next for good.
  store.set('offline:lease:ann', JSON.stringify({ by: 'dead', until: Date.now() - 1 }));
  habit(store, 'ann', { type: 'save', habit: { name: 'D' } });
  assert.equal((await tab('two')).busy, false);
  // No lock at all: both send the same things, and the ids sort it out.
  for (const name of ['E', 'F']) habit(store, 'ann', { type: 'save', habit: { name } });
  await Promise.all([flush(store, 'ann', server), flush(store, 'ann', server)]);
  assert.equal(server.habits.habits.length, 7);
  assert.deepEqual(readNews(store, 'ann'), []);
});

test('a count tapped up again is one change, but never one that’s already on its way', () => {
  const store = phone();
  const tap = (value: number, day = TODAY) => addChange(store, 'ann', { lane: 'habits', day, key: `log:h1:${day}`, body: { action: { type: 'log', habitId: 'h1', date: day, value } } });
  const first = tap(1);
  assert.equal(tap(2).id, first.id);
  store.set(`${OUT}ann:${first.id}`, JSON.stringify({ ...listChanges(store, 'ann')[0], tried: true }));
  assert.notEqual(tap(3).id, first.id);
  assert.deepEqual(listChanges(store, 'ann').map((c) => (c.body.action as { value: number }).value), [2, 3]);
});

test('a tick counts for the day on screen, however late it’s sent, and drops nothing logged since', async () => {
  const [store, server] = [phone(), site()];
  withHabit(server);
  withHabit(server, 'h2');
  const then = addDays(TODAY, -9);
  server.habits.log = { [TODAY]: { h2: 1 }, [addDays(TODAY, -3)]: { h1: 1 } };
  // Nine days late: too old to fill in now, but not on the day it was tapped.
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: then, value: 1 }, then);
  await flush(store, 'ann', server);
  assert.deepEqual(readNews(store, 'ann'), []);
  assert.deepEqual(server.habits.log, { [then]: { h1: 1 }, [TODAY]: { h2: 1 }, [addDays(TODAY, -3)]: { h1: 1 } });
  // Only a queued change may say which day it's from.
  assert.equal(sentChange({ today: TODAY, madeOn: then }, 'ann').madeOn, TODAY);
  assert.equal(sentChange({ today: TODAY, madeOn: addDays(TODAY, -200), change: 'abcdefgh' }, 'ann').madeOn, TODAY);
});

/* ─── Chores: the household's ──────────────────────────────────────────────── */

function home(chore: Record<string, unknown>) {
  const server = site();
  const store = phone();
  server.chores.chores.push(normalizeChoresData({ chores: [{ id: 'c1', name: 'Vacuum', createdOn: '2026-01-01', ...chore }], log: [] }, TODAY).chores[0]);
  writeKnown(store, 'ann', 'chores', { data: server.chores, household: { me: 'ann', members: [{ id: 'ann', name: 'Ann' }, { id: 'sam', name: 'Sam' }] } });
  /** What Ann's phone shows, and a tick made on it. */
  const seen = () => choresView(readKnown<{ data: ChoresData }>(store, 'ann', 'chores')!.data, listChanges(store, 'ann'));
  const tick = (type: 'done' | 'skip', entryId: string, day: DateKey) => addChange(store, 'ann', { lane: 'chores', day, label: 'Vacuum', body: { action: { type, id: 'c1', date: day, entryId, by: 'ann', seen: seenNow(seen(), 'c1') } } });
  const sam = (action: Record<string, unknown>, day = TODAY) => {
    const next = normalizeChoresData(server.chores, TODAY);
    saveChoreChange(next, server.chores, { by: 'sam', ...action } as never, { today: TODAY, madeOn: day }, newId);
    Object.assign(server.chores, next);
  };
  return { server, store, seen, tick, sam };
}

test('a chore someone else did meanwhile is done once, with no XP twice and the schedule moved once', async () => {
  const then = addDays(TODAY, -1);
  for (const fromDone of [true, false]) {
    const { server, store, tick, sam } = home({ repeat: { every: 1, unit: 'week' }, due: then, fromDone });
    tick('done', 'a1', then);
    sam({ type: 'done', id: 'c1', date: then, entryId: 's1' }, then);
    const due = server.chores.chores[0].due;
    await flush(store, 'ann', server);
    assert.deepEqual(server.chores.log.map((e) => e.id), ['s1']);
    assert.equal(server.chores.chores[0].due, due);
    assert.equal(choreXp(server.chores, 'ann'), 0);
    assert.deepEqual(readNews(store, 'ann').map((x) => x.text), ['Sam had already done “Vacuum”, so it counts once.']);
  }
});

test('done early the due date can come out the same, and it still counts once', async () => {
  const { server, store, tick, sam } = home({ repeat: { every: 1, unit: 'week' }, due: addDays(TODAY, 7) });
  tick('done', 'a1', TODAY);
  sam({ type: 'done', id: 'c1', date: TODAY, entryId: 's1' });
  assert.equal(server.chores.chores[0].due, addDays(TODAY, 7));
  await flush(store, 'ann', server);
  assert.deepEqual(server.chores.log.map((e) => e.id), ['s1']);
});

test('done twice on purpose still counts twice, and a skip gives way to it being done', async () => {
  const a = home({ repeat: { every: 1, unit: 'day' }, due: addDays(TODAY, -1) });
  a.tick('done', 'a1', addDays(TODAY, -1));
  a.tick('done', 'a2', TODAY);
  await flush(a.store, 'ann', a.server);
  assert.deepEqual(a.server.chores.log.map((e) => e.id), ['a1', 'a2']);
  // Put back to today after being done today, then done again.
  a.sam({ type: 'save', chore: { ...a.server.chores.chores[0], due: TODAY } });
  writeKnown(a.store, 'ann', 'chores', { data: a.server.chores, household: null });
  a.tick('done', 'a3', TODAY);
  await flush(a.store, 'ann', a.server);
  assert.equal(a.server.chores.log.length, 3);

  const b = home({ repeat: { every: 1, unit: 'week' }, due: TODAY, fromDone: false });
  b.tick('done', 'a1', TODAY);
  b.sam({ type: 'skip', id: 'c1', date: TODAY, entryId: 's1' });
  await flush(b.store, 'ann', b.server);
  assert.deepEqual(b.server.chores.log.map((e) => [e.id, !!e.skipped]), [['a1', false]]);
  assert.equal(b.server.chores.chores[0].due, addDays(TODAY, 7));
});

test('a one-off done or removed meanwhile ends quietly, and never comes back', async () => {
  const a = home({ repeat: null, due: TODAY });
  a.tick('done', 'a1', TODAY);
  a.sam({ type: 'done', id: 'c1', date: TODAY, entryId: 's1' });
  await flush(a.store, 'ann', a.server);
  assert.deepEqual(a.server.chores.log.map((e) => e.by), ['sam']);
  assert.match(readNews(a.store, 'ann')[0].text, /^Sam had already done/);

  const b = home({ repeat: { every: 1, unit: 'week' }, due: TODAY });
  b.tick('done', 'a1', TODAY);
  addChange(b.store, 'ann', { lane: 'chores', day: TODAY, label: 'Vacuum', body: { action: { type: 'save', chore: { id: 'c1', name: 'Hoover' } } } });
  b.sam({ type: 'delete', id: 'c1' });
  await flush(b.store, 'ann', b.server);
  assert.deepEqual([b.server.chores.chores, b.server.chores.log], [[], []]);
  assert.equal(readNews(b.store, 'ann')[0].text, '“Vacuum” wasn’t saved: That chore no longer exists.');
});

test('an edit made with no signal changes only what was edited', async () => {
  const { server, store, seen, sam } = home({ repeat: { every: 1, unit: 'week' }, due: TODAY });
  const was = seen().chores[0];
  addChange(store, 'ann', { lane: 'chores', day: TODAY, body: { action: { type: 'save', chore: { ...was, name: 'Hoover' }, was } } });
  sam({ type: 'done', id: 'c1', date: TODAY, entryId: 's1' });
  await flush(store, 'ann', server);
  // The old due date came with the edit, and used to make it due again.
  assert.equal(server.chores.chores[0].name, 'Hoover');
  assert.equal(server.chores.chores[0].due, addDays(TODAY, 7));
});

test('what’s shown is the server’s last word with the unsent changes on top', () => {
  const store = phone();
  const known = normalizeHabitsData({ habits: [{ id: 'h1', name: 'Read' }], log: {} }, TODAY);
  habit(store, 'ann', { type: 'log', habitId: 'h1', date: TODAY, value: 1 });
  habit(store, 'ann', { type: 'log', habitId: 'gone', date: TODAY, value: 1 });
  assert.deepEqual(habitsView(known, listChanges(store, 'ann')).log, { [TODAY]: { h1: 1 } });
  assert.deepEqual(known.log, {});
});

/* ─── Journal ──────────────────────────────────────────────────────────────── */

const type = (store: KeyValue, text: string, ripeAt = 0) => rewriteChange(store, 'ann', entryKey(TODAY), (before) => nextWrite(before, TODAY, { text }, knownDay(store, 'ann', TODAY)?.text ?? '', TODAY, ripeAt));
const entryNow = (server: ReturnType<typeof site>) => server.journal.entries[TODAY]?.text;

test('journal: every keystroke is kept, only the last is sent, and it waits until typing stops', async () => {
  const [store, server] = [phone(), site()];
  for (const text of ['D', 'De', 'Dear diary']) type(store, text, 5_000);
  assert.equal(listChanges(store, 'ann').length, 1);
  await flush(store, 'ann', server, { now: () => 1_000 });
  assert.equal(server.got.length, 0);
  await flush(store, 'ann', server, { now: () => 5_000 });
  assert.equal(entryNow(server), 'Dear diary');
  assert.equal(knownDay(store, 'ann', TODAY)!.text, 'Dear diary');
});

test('journal: typing on while the last version is on its way, answer lost or not, is no clash', async () => {
  const [store, server] = [phone(), site()];
  type(store, 'One');
  // More typed before the answer to the first comes back.
  const send = async (c: Change, account: string) => { const v = await server.send(c, account); if (c.body.text === 'One') type(store, 'One two'); return v; };
  await flush(store, 'ann', server, { send });
  assert.equal(entryNow(server), 'One two');
  server.lose = 1;
  type(store, 'One two three');
  await flush(store, 'ann', server);
  type(store, 'One two three four');
  assert.equal((await flush(store, 'ann', server)).trouble, null);
  assert.equal(entryNow(server), 'One two three four');
  assert.deepEqual(listChanges(store, 'ann'), []);
});

test('journal: written on another device since, both are kept until they choose', async () => {
  const [store, server] = [phone(), site()];
  type(store, 'Morning.');
  await flush(store, 'ann', server);
  type(store, 'Morning. On the phone.');
  saveEntryWrite(server.journal, { date: TODAY, text: 'Morning. At the desk.', mood: 4 }, { today: TODAY, madeOn: TODAY }, 'now');
  habit(store, 'ann', { type: 'delete', id: 'x' }); // something after it still goes
  assert.equal((await flush(store, 'ann', server)).trouble, null);
  assert.equal(entryNow(server), 'Morning. At the desk.');
  const held = unsentWrite(listChanges(store, 'ann'), TODAY)!;
  assert.equal(listChanges(store, 'ann').length, 1);
  assert.deepEqual(dayView(knownDay(store, 'ann', TODAY), [held], TODAY).clash, { text: 'Morning. At the desk.', mood: 4 });
  // Carrying on typing keeps the question open and sends nothing.
  type(store, 'Morning. On the phone. More.');
  await flush(store, 'ann', server);
  assert.equal(entryNow(server), 'Morning. At the desk.');
  const { clash, entry } = dayView(knownDay(store, 'ann', TODAY), listChanges(store, 'ann'), TODAY);
  const both = bothTexts((clash as EntryClash).text, entry!.text);
  rewriteChange(store, 'ann', entryKey(TODAY), (before) => settledWrite(before!, both));
  await flush(store, 'ann', server);
  assert.equal(entryNow(server), 'Morning. At the desk.\n\n---\n\nMorning. On the phone. More.');
  assert.equal(server.journal.entries[TODAY].mood, 4);
  assert.deepEqual(listChanges(store, 'ann'), []);
});

test('journal: writing on a day this device never saw asks too, and a mood alone never touches the words', async () => {
  const [store, server] = [phone(), site()];
  saveEntryWrite(server.journal, { date: TODAY, text: 'From the desk', mood: null }, { today: TODAY, madeOn: TODAY }, 'now');
  rewriteChange(store, 'ann', entryKey(TODAY), (before) => nextWrite(before, TODAY, { mood: 5 }, '', TODAY, 0));
  await flush(store, 'ann', server);
  assert.deepEqual([entryNow(server), server.journal.entries[TODAY].mood], ['From the desk', 5]);
  assert.equal(knownDay(store, 'ann', TODAY), undefined);
  type(store, 'From the phone');
  await flush(store, 'ann', server);
  assert.equal(entryNow(server), 'From the desk');
  assert.equal(listChanges(store, 'ann')[0].held?.why, 'clash');
});

test('journal: writing that’s refused is held with the reason, not dropped, and goes once it’s changed', async () => {
  const [store, server] = [phone(), site()];
  type(store, 'x'.repeat(50_001));
  await flush(store, 'ann', server);
  const view = dayView(undefined, listChanges(store, 'ann'), TODAY);
  assert.match(view.refused!, /limited to/);
  assert.equal(view.entry!.text.length, 50_001);
  type(store, 'Shorter');
  await flush(store, 'ann', server);
  assert.equal(entryNow(server), 'Shorter');
});

test('journal: marks tell texts apart, and the list shows unsent days', () => {
  assert.equal(textMark('abc'), textMark('abc'));
  assert.equal(new Set(['', 'a', 'b', 'ab', 'ba', 'a\n', 'A'].map(textMark)).size, 7);
  const store = phone();
  // A send finishing just after a first space or new line used to take it out from under the caret.
  type(store, '\n');
  assert.equal(dayView(undefined, listChanges(store, 'ann'), TODAY).text, '\n');
  type(store, 'Three whole words');
  const view = listView({ entries: [], todo: [], questions: [] }, listChanges(store, 'ann'), () => undefined);
  assert.deepEqual(view.entries.map((e) => [e.date, e.words]), [[TODAY, 3]]);
});

test('journal: a follow-up ticked and unticked with no signal is still to do', () => {
  const store = phone();
  const known = { entries: [], questions: [], todo: [{ date: TODAY, talkId: 't1', topic: 'Home', index: 0, text: 'Call the plumber' }] };
  const mark = (done: boolean) => addChange(store, 'ann', { lane: 'journal', day: TODAY, label: 'Follow-up', body: { op: 'tick', date: TODAY, talkId: 't1', followUp: 0, done } });
  const left = () => listView(known, listChanges(store, 'ann'), () => undefined).todo.length;
  mark(true);
  assert.equal(left(), 0);
  mark(false);
  assert.equal(left(), 1);
});

test('storage: a full phone gives up its copies first, then holds changes in memory and says so', () => {
  const real = phone(700);
  const store = deviceStore(real);
  writeKnown(store, 'ann', 'habits', 'k'.repeat(500));
  type(store, 'y'.repeat(300));
  assert.ok(!real.keys().some((k) => k.startsWith(KNOWN)));
  assert.equal(readKnown<string>(store, 'ann', 'habits')!.length, 500);
  assert.equal(store.spilled(), false);
  type(store, 'z'.repeat(900));
  assert.equal(store.spilled(), true);
  assert.equal(listChanges(store, 'ann')[0].body.text, 'z'.repeat(900));
});

test('storage: only so many days of writing stay on the device', () => {
  const store = phone();
  for (let i = 39; i >= 0; i--) keepDay(store, 'ann', addDays(TODAY, -i), null);
  assert.equal(store.keys().length, 30);
  assert.equal(knownDay(store, 'ann', TODAY), null);
  assert.equal(knownDay(store, 'ann', addDays(TODAY, -39)), undefined);
});
