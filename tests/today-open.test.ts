import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import type { AgendaItem, AgendaKind } from '../lib/agenda/agenda';
import { normalizeChoresData, seenNow } from '../lib/chores/chores';
import { addDays } from '../lib/habits/dates';
import { allPlaces, navGroups } from '../components/nav-links';
import { countKinds, groupOf, groupOpen, openItems, withoutUnsent, type OpenItem } from '../lib/today-open';
import type { Change } from '../lib/offline/outbox';
import { readChores } from '../lib/chores/store';
import { loadOpen } from '../lib/today-open-load';
import { addTodo, getDay, openTodos, saveRepeat, setDone } from '../lib/worklog/store';
import { data, enterSeededSite, TODAY, WEEK, write, YESTERDAY, ZONE } from './today-seed';

const smoke = readFileSync('scripts/smoke-check.mjs', 'utf-8');
let leave = async () => {};
before(async () => {
  ({ leave } = await enterSeededSite());
  // Tonight's stew has a chore to cook it.
  const file = data('chores', 'home-shared.json');
  const chores = JSON.parse(await fs.readFile(file, 'utf-8'));
  chores.chores.push({ id: 'cook', name: 'Cook Beef stew', due: TODAY, repeat: null, assignee: 'alice', createdOn: '2026-01-01', meal: { week: WEEK, id: 'm1' } });
  await write(file, chores);
  await write(data('study', 'alice', 'plan.json'), {
    deadlines: [
      { id: 'soap', title: 'SOAP note', kind: 'assignment', course: '', dueOn: addDays(TODAY, 4) },
      { id: 'cardio', title: 'Cardio exam', kind: 'exam', course: 'Cardiology', dueOn: addDays(TODAY, 20) },
    ],
    tasks: [{ id: 'draft', title: 'Draft the note', deadlineId: 'soap', pancakes: 3, eaten: 0, plate: { [TODAY]: 1, [addDays(TODAY, 1)]: 1, [addDays(TODAY, 2)]: 1 }, createdOn: TODAY }],
  });
  await write(data('wishlist', 'lists', 'alice.json'), { lists: [
    { id: 'wl1', name: 'ALICE birthday', kind: 'mine', date: addDays(TODAY, 30), items: [] }, { id: 'wl2', name: 'ALICE undated', kind: 'mine', items: [] },
  ] });
});
after(() => leave());

const load = (userId = 'alice') => loadOpen(userId, { today: TODAY, timeZone: ZONE });
const find = (items: OpenItem[], id: string) => items.find((i) => i.id === id);

test('every list is there, once each, in its group', async () => {
  const { items, failed } = await load();
  assert.deepEqual(failed, []);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  const groups = Object.fromEntries(groupOpen(items, TODAY).map((g) => [g.group, g.items.map((i) => i.id).sort()]));
  assert.deepEqual(groups.overdue, ['chore:late']);
  assert.deepEqual(groups.today, ['chore:mine', 'habit:open', 'meal:m1', 'study:draft']);
  assert.deepEqual(groups.later, ['chore:later', 'deadline:cardio', 'wishlist:wl1']);
  assert.ok(groups.none.includes('chore:whenever') && groups.none.includes('note:n1') && groups.none.includes('groceries'));
  assert.equal(groups.none.filter((id) => id.startsWith('followUp:')).length, 4);
  // Done, or somebody else's: not here.
  for (const id of ['habit:done', 'chore:theirs', 'note:n2']) assert.ok(!find(items, id), id);
  const counts = Object.fromEntries(countKinds(items).map((k) => [k.kind, k.count]));
  assert.equal(counts.groceries, 1, 'one line for the list, however long');
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), items.length);
});

test('a meal and its chore are one thing, ticked by the chore', async () => {
  const { items } = await load();
  assert.ok(!find(items, 'chore:cook'));
  assert.deepEqual(find(items, 'meal:m1')?.tick, { type: 'chore', id: 'cook', seen: seenNow((await readChores('alice', TODAY)).data, 'cook') });
});

test('a study block and its deadline are one thing; a deadline with nothing planned stands alone', async () => {
  const { items } = await load();
  assert.ok(!find(items, 'deadline:soap'));
  const block = find(items, 'study:draft')!;
  assert.match(block.detail ?? '', /3 days planned · for SOAP note/);
  assert.equal(block.day, TODAY);
  assert.deepEqual(block.tick, { type: 'study', id: 'draft' });
  assert.equal(items.filter((i) => i.kind === 'study').length, 2);
});

test('someone else’s meal says so and can’t be ticked; a chore that comes round again shows once', () => {
  const chores = normalizeChoresData({ chores: [{ id: 'cook', name: 'Cook', due: TODAY, repeat: null, assignee: 'sam', createdOn: TODAY, meal: { week: WEEK, id: 'm1' } }] }, TODAY);
  const item = (kind: AgendaKind, id: string, day: string): AgendaItem => ({ kind, id: `${kind}:${id}:${day}`, title: id, day, allDay: true, href: '/', done: false });
  const items = openItems({
    chores: { data: chores, me: 'me', names: { sam: 'Sam' } },
    agenda: [item('meal', 'm1', TODAY), item('chore', 'bins', addDays(TODAY, 7)), item('chore', 'bins', TODAY)],
  }, TODAY);
  assert.deepEqual(items.map((i) => [i.id, i.day]), [['meal:m1', TODAY], ['chore:bins', TODAY]]);
  assert.equal(items[0].tick, undefined);
  assert.match(items[0].detail ?? '', /Sam is cooking/);
});

test('groups go by the day', () => {
  assert.deepEqual([YESTERDAY, TODAY, addDays(TODAY, 6), addDays(TODAY, 7), null].map((d) => groupOf(d, TODAY)), ['overdue', 'today', 'week', 'later', 'none']);
});

test('one list that can’t be read says so and leaves the rest', async () => {
  const file = data('journal', 'alice.json');
  const kept = await fs.readFile(file, 'utf-8');
  await write(file, '{"entries"');
  try {
    const { items, failed } = await load();
    assert.deepEqual(failed, ['followUp']);
    assert.ok(find(items, 'chore:mine') && find(items, 'note:n1'));
  } finally {
    await fs.writeFile(file, kept);
  }
});

test('only your own', async () => {
  assert.doesNotMatch(JSON.stringify(await load()), /BOB|CAROL/);
  assert.doesNotMatch(JSON.stringify(await load('bob')), /ALICE|CAROL|HOUSE/);
  await assert.rejects(loadOpen('../alice', { today: TODAY, timeZone: ZONE }));
});

test('work log to-dos: what’s left on recent days, once, and not what was done since', async () => {
  const before = addDays(TODAY, -3);
  await addTodo('carol', before, 'Quote for Acme');
  await addTodo('carol', before, 'Order parts');
  await addTodo('carol', before, 'Call Lee');
  await addTodo('carol', addDays(TODAY, -40), 'Ancient history');
  await addTodo('carol', TODAY, 'order parts');
  await addTodo('carol', TODAY, 'Call Lee');
  await setDone('carol', TODAY, (await getDay('carol', TODAY)).todos[1].ref, true);
  const open = await openTodos('carol', TODAY);
  assert.deepEqual(open.map((t) => [t.date, t.text]), [[TODAY, 'order parts'], [before, 'Quote for Acme']]);

  // Ticked by its row, then taken back.
  const { items } = await loadOpen('carol', { today: TODAY, timeZone: ZONE });
  const row = items.find((i) => i.title === 'Quote for Acme')!;
  assert.equal(row.tick?.type, 'worklog');
  const { date, ref } = open[1];
  await setDone('carol', date, ref, true);
  assert.equal((await openTodos('carol', TODAY)).length, 1);
  await setDone('carol', date, ref, false);
  assert.equal((await openTodos('carol', TODAY)).length, 2);

  // What waits for when there's time is here with no date, unless it's on a page already.
  await saveRepeat('carol', 'WinCC OA training', 'whenever');
  await saveRepeat('carol', 'Order parts', 'whenever');
  await saveRepeat('carol', 'Engineering question', 'daily');
  const after = (await loadOpen('carol', { today: TODAY, timeZone: ZONE })).items.filter((i) => i.kind === 'worklog');
  assert.deepEqual(after.map((i) => [i.title, i.day, i.tick?.type]), [['Quote for Acme', before, 'worklog'], ['order parts', TODAY, 'worklog'], ['WinCC OA training', null, undefined]]);
});

test('what this device ticked and hasn’t sent is off the list; what it took back is on it', async () => {
  const { items } = await load();
  const f = items.find((i) => i.tick?.type === 'followUp')!;
  const { talkId, index } = f.tick as { talkId: string; index: number };
  const body = (lane: Change['lane'], b: Record<string, unknown>, seq: number): Change => ({ id: `change-${seq}`, lane, seq, day: TODAY, body: b });
  const done = [
    body('chores', { action: { type: 'done', id: 'mine', date: TODAY, entryId: 'e1' } }, 1),
    body('habits', { action: { type: 'log', habitId: 'open', date: TODAY, value: 99 } }, 2),
    body('journal', { op: 'tick', date: TODAY, talkId, followUp: index, done: true }, 3),
  ];
  const gone = items.filter((i) => !withoutUnsent(items, done, TODAY).includes(i)).map((i) => i.id).sort();
  assert.deepEqual(gone, ['chore:mine', f.id, 'habit:open'].sort());
  const back = [
    body('chores', { action: { type: 'undo', entryId: 'e1' } }, 4),
    body('habits', { action: { type: 'log', habitId: 'open', date: TODAY, value: 0 } }, 5),
    body('journal', { op: 'tick', date: TODAY, talkId, followUp: index, done: false }, 6),
  ];
  assert.deepEqual(withoutUnsent(items, [...done, ...back], TODAY), items);
  // Yesterday's habit, or a mood, is no tick of these.
  assert.deepEqual(withoutUnsent(items, [body('habits', { action: { type: 'log', habitId: 'open', date: YESTERDAY, value: 99 } }, 7), body('journal', { op: 'write', date: TODAY, mood: 3 }, 8)], TODAY), items);
});

test('the page is in the menu, for accounts, and in the install check', () => {
  assert.equal(allPlaces(navGroups(false)).find((c) => c.href === '/open')?.account, true);
  assert.match(smoke, /'\/open'/);
});
