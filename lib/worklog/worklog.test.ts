import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { packPoints } from '@/lib/notes/geometry';
import { findLines, lineKey } from '@/lib/notes/handwriting';
import { readPageFile, saveInkText, syncPage } from '@/lib/notes/store';
import { templateMarks } from '@/lib/notes/templates';
import { splitWorklogInk } from './ink';
import { sectionAt, todoBoxCentre, worklogLayout } from './layout';
import { parseClock, parseDay, type DayPage, type DayStroke } from './parse';
import { addLog, addTodo, carryOver, fixText, getDay, openDay, setDone } from './store';
import { clockOn, dayMarkdown, timeline } from './timeline';

const layout = worklogLayout();
const T0 = new Date(2026, 11, 17, 9, 0).getTime();
const min = (n: number) => T0 + n * 60_000;

/** A word of handwriting: a zigzag `w` wide and a letter tall, sitting on `baseline`. */
function word(id: string, x: number, baseline: number, w: number, createdAt: number): DayStroke {
  const pts: number[] = [];
  for (let i = 0; i <= 12; i++) pts.push(x + (w * i) / 12, baseline - (i % 2 ? 12 : 1), 0.5);
  return { id, pts, width: 1.4, createdAt };
}
const flat = (id: string, x: number, y: number, w: number, createdAt: number): DayStroke => ({ id, pts: [x, y, 0.5, x + w / 2, y + 0.6, 0.5, x + w, y + 0.2, 0.5], width: 1.4, createdAt });
const tick = (id: string, row: number, createdAt: number): DayStroke => {
  const c = todoBoxCentre(layout, row);
  return { id, pts: [c.x - 4, c.y, 0.5, c.x - 1, c.y + 3, 0.5, c.x + 5, c.y - 5, 0.5], width: 1.4, createdAt };
};
const todoBaseline = (row: number) => layout.todo.top + layout.todo.rowH * (row + 1) - 4;
const logBaseline = (row: number) => layout.log.top + layout.log.rowH * (row + 1) - 4;

/** The page as the reader would leave it: each piece of writing read as `texts` says, by its first stroke's id. */
function readPage(id: string, strokes: DayStroke[], texts: Record<string, string>, typed: DayPage['texts'] = []): DayPage {
  const { words } = splitWorklogInk(strokes, layout);
  const stamps = new Map(strokes.map((s) => [s.id, s.createdAt]));
  const lines = findLines(words).map((line) => ({ text: texts[line.ids.find((i) => texts[i] !== undefined) ?? ''] ?? '', box: line.box, key: lineKey(line, stamps) }));
  return { id, w: layout.w, h: layout.h, strokes, lines, texts: typed };
}

test('times at the start of a line are read, and plain numbers are left as words', () => {
  assert.deepEqual(parseClock('9:30 standup'), { clock: { h: 9, m: 30 }, rest: 'standup' });
  assert.deepEqual(parseClock('2pm call with Sam'), { clock: { h: 2, m: 0, pm: true }, rest: 'call with Sam' });
  assert.deepEqual(parseClock('14:05 - deploy'), { clock: { h: 14, m: 5 }, rest: 'deploy' });
  assert.deepEqual(parseClock('9:30-10:15 design review'), { clock: { h: 9, m: 30 }, until: { h: 10, m: 15 }, rest: 'design review' });
  assert.deepEqual(parseClock('9.45 emails'), { clock: { h: 9, m: 45 }, rest: 'emails' });
  assert.equal(parseClock('3 emails to answer'), null);
  assert.equal(parseClock('Fix login bug'), null);
  assert.equal(parseClock('25:00 nonsense'), null);
  // The time column: the reader drops colons, and a bare hour is a time there.
  assert.deepEqual(parseClock('930 standup', true), { clock: { h: 9, m: 30 }, rest: 'standup' });
  assert.deepEqual(parseClock('3 emails', true), { clock: { h: 3, m: 0 }, rest: 'emails' });
});

test('ticks and strike-throughs are kept away from the reader, and words reach it', () => {
  const strokes = [word('w1', 60, todoBaseline(0), 80, min(0)), tick('t1', 0, min(5)), flat('f1', 55, todoBaseline(0) - 6, 90, min(6))];
  const split = splitWorklogInk(strokes, layout);
  assert.deepEqual(split.words.map((s) => s.id), ['w1']);
  assert.deepEqual(split.ticks.map((s) => s.id), ['t1']);
  assert.deepEqual(split.flats.map((s) => s.id), ['f1']);
  // A zigzag the same width isn't flat, however low it is.
  assert.equal(splitWorklogInk([word('w2', 60, logBaseline(0), 80, 0)], layout).words.length, 1);
});

test('the paper has a tick box on every to-do line and a time column down the log', () => {
  const marks = templateMarks('worklog', layout.w, layout.h);
  assert.equal(marks.boxes.length, layout.todo.rows);
  assert.ok(marks.lines.some(([x1, y1, x2, y2, heavy]) => x1 === layout.log.gutter && x2 === layout.log.gutter && y1 === layout.log.top && y2 > y1 && heavy === 2));
  assert.deepEqual(marks.labels.map((l) => l.text).slice(0, 2), ['TO DO', 'LOG']);
  for (let row = 0; row < layout.todo.rows; row++) assert.equal(sectionAt(layout, todoBaseline(row) - 6), 'todo');
  for (let row = 0; row < layout.log.rows; row++) assert.equal(sectionAt(layout, logBaseline(row) - 6), 'log');
});

test('a page reads as to-dos (ticked, struck or open) and a log with times', () => {
  const strokes = [
    word('a', 60, todoBaseline(0), 90, min(0)), tick('a-tick', 0, min(120)),
    word('b', 60, todoBaseline(1), 70, min(1)), flat('b-strike', 56, todoBaseline(1) - 6, 80, min(200)),
    word('c', 60, todoBaseline(2), 60, min(2)),
    // An underline isn't a strike-through.
    flat('c-under', 58, todoBaseline(2) + 3, 66, min(3)),
    // "9:30" in the time column, then the words beside it.
    word('t1', 30, logBaseline(0), 30, min(30)), word('l1', 95, logBaseline(0), 120, min(30.2)),
    // Written at 10:40 with no time: the time it was written is its time.
    word('l2', 95, logBaseline(1), 100, min(100)),
    // Carried on straight after, on the next line.
    word('l2b', 95, logBaseline(2), 60, min(100.3)),
    // Struck out.
    word('l3', 95, logBaseline(4), 100, min(150)), flat('l3-strike', 92, logBaseline(4) - 6, 110, min(151)),
  ];
  const page = readPage('p1', strokes, { a: 'Email Sam', b: 'Order parts', c: 'Review PR', t1: '9:30', l1: 'standup', l2: 'fixed the login', l2b: 'bug for Ana', l3: 'oops' },
    [{ id: 'head', x: 24, y: 22, w: 560, h: 26, text: 'Wednesday, December 17', size: 20, createdAt: min(0) }]);
  const day = parseDay([page]);

  assert.deepEqual(day.todos.map((t) => [t.text, t.done]), [['Email Sam', true], ['Order parts', true], ['Review PR', false]]);
  assert.equal(day.todos[0].doneAt, min(120));
  assert.deepEqual(day.todos[1].doneBy, ['b-strike']);
  assert.deepEqual(day.log.map((e) => [e.text, e.clock ?? null, e.struck]), [
    ['standup', { h: 9, m: 30 }, false],
    ['fixed the login bug for Ana', null, false],
    ['oops', null, true],
  ]);
  assert.equal(day.log[1].at, min(100));
  assert.equal(day.log[1].refs.length, 2);
});

test('a typed text box counts the same as writing', () => {
  const page = readPage('p1', [], {}, [
    { id: 'x', x: layout.todo.textX, y: todoBaseline(0) - 14, w: 500, h: 17, text: 'Call the vendor', size: 13, createdAt: min(0) },
    { id: 'y', x: layout.log.textX, y: logBaseline(0) - 14, w: 500, h: 17, text: '10:05  Called the vendor', size: 13, createdAt: min(65) },
  ]);
  const day = parseDay([page]);
  assert.deepEqual(day.todos.map((t) => t.text), ['Call the vendor']);
  assert.deepEqual(day.log.map((e) => [e.text, e.clock]), [['Called the vendor', { h: 10, m: 5 }]]);
});

test('the timeline picks am or pm by when it was written, and runs each entry to the next', () => {
  const date = '2026-12-17';
  const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m).getTime();
  assert.equal(clockOn(date, { h: 2, m: 15 }, at(14, 20)), at(14, 15));
  assert.equal(clockOn(date, { h: 9, m: 0 }, at(9, 5)), at(9));
  assert.equal(clockOn(date, { h: 12, m: 30, pm: true }, at(8)), at(12, 30));
  assert.equal(clockOn(date, { h: 12, m: 30, pm: false }, at(8)), at(0, 30));

  const entry = (text: string, at: number, extra = {}) => ({ ref: { page: 'p', text, line: 0 }, refs: [], text, at, struck: false, page: 'p', y: 0, ...extra });
  const entries = timeline(date, [
    entry('standup', at(9, 31), { clock: { h: 9, m: 30 } }),
    entry('login bug', at(9, 45)),
    entry('mistake', at(10), { struck: true }),
    entry('review', at(10, 30), { until: { h: 11, m: 0 }, clock: { h: 10, m: 30 } }),
    entry('home', at(17)),
  ]);
  assert.deepEqual(entries.map((e) => e.minutes), [15, 45, null, 30, null]);

  const md = dayMarkdown(date, [
    { ref: { page: 'p', ink: 'k' }, refs: [], text: 'Email Sam', done: true, at: 0, doneBy: [], page: 'p', y: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
    { ref: { page: 'p', ink: 'j' }, refs: [], text: 'Order parts', done: false, at: 0, doneBy: [], page: 'p', y: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
  ], entries, (ms) => `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`);
  assert.match(md, /- \[x\] Email Sam\n- \[ \] Order parts/);
  assert.match(md, /- 9:30: standup \(15m\)\n- 9:45: login bug \(45m\)\n- 10:30: review \(30m\)\n- 17:00: home/);
  assert.doesNotMatch(md, /mistake/);
  assert.match(md, /Logged: 1h 30m/);
});

// ── On the server ────────────────────────────────────────────────────────────

const original = process.cwd();
let dir = '';
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'worklog-'));
  process.chdir(dir);
});
after(async () => {
  process.chdir(original);
  await fs.rm(dir, { recursive: true, force: true });
});

const USER = 'worklog-tester';
const DAY1 = '2026-12-16';
const DAY2 = '2026-12-17';

test('a day gets its page in the work log, typed to-dos go on the next free lines, and ticks land in the box', async () => {
  const { notebook, page } = await openDay(USER, DAY1);
  assert.equal(page.day, DAY1);
  assert.equal(page.template, 'worklog');
  assert.equal((await openDay(USER, DAY1)).page.id, page.id, 'the same day opens the same page');

  await addTodo(USER, DAY1, 'Email Sam');
  await addTodo(USER, DAY1, '  Order   parts ');
  await addLog(USER, DAY1, 'Standup', '9:30');
  let day = await getDay(USER, DAY1);
  assert.equal(day.notebook, notebook);
  assert.deepEqual(day.todos.map((t) => [t.text, t.done]), [['Email Sam', false], ['Order parts', false]]);
  assert.deepEqual(day.log.map((e) => [e.text, e.clock]), [['Standup', { h: 9, m: 30 }]]);
  const elements = (await readPageFile(USER, notebook, page.id)).elements.filter((e) => e.kind === 'text');
  const [heading, first, second] = elements.sort((a, b) => (a as { y: number }).y - (b as { y: number }).y) as { y: number; text: string }[];
  assert.equal(heading.text, 'Wednesday, December 16');
  assert.ok(second.y - first.y === layout.todo.rowH, 'one line apart');

  assert.equal(await setDone(USER, DAY1, day.todos[0].ref, true), true);
  day = await getDay(USER, DAY1);
  assert.deepEqual(day.todos.map((t) => t.done), [true, false]);
  assert.equal(await setDone(USER, DAY1, day.todos[0].ref, false), true);
  day = await getDay(USER, DAY1);
  assert.deepEqual(day.todos.map((t) => t.done), [false, false]);
  await setDone(USER, DAY1, day.todos[1].ref, true);

  // The next day: yesterday's open to-do is offered, once.
  day = await getDay(USER, DAY2);
  assert.deepEqual(day.carry, { from: DAY1, todos: ['Email Sam'] });
  assert.equal(await carryOver(USER, DAY2), 1);
  day = await getDay(USER, DAY2);
  assert.deepEqual(day.todos.map((t) => t.text), ['Email Sam']);
  assert.equal(day.carry, null);
  assert.deepEqual(day.days, [DAY2, DAY1]);
});

test('a correction to what the reader made of some writing sticks, and a misread time can be put right', async () => {
  const { notebook, page } = await openDay(USER, DAY2);
  const strokes = [word('w-time', 30, logBaseline(3), 30, min(30)), word('w-words', 95, logBaseline(3), 120, min(30.1))];
  await syncPage(USER, notebook, page.id, Number.MAX_SAFE_INTEGER, strokes.map((s) => ({ id: s.id, kind: 'stroke', style: 'ball', color: '#000000', width: 1.4, p: packPoints(s.pts), createdAt: s.createdAt, updatedAt: s.createdAt })), Date.now());
  // What the reader would have made of it: "q:30" and "stand up".
  const file = await readPageFile(USER, notebook, page.id);
  const stamps = new Map(strokes.map((s) => [s.id, s.createdAt]));
  const lines = findLines(strokes);
  const keys = lines.map((line) => lineKey(line, stamps));
  const texts = lines.map((line) => (line.ids.includes('w-time') ? 'q:30' : 'stand up'));
  await saveInkText(USER, notebook, { id: page.id, kind: 'inktext', page: page.id, pageSeq: file.seq, keys, lines: lines.map((line, i) => ({ text: texts[i], box: line.box })), text: texts.join('\n') }, Date.now());

  let day = await getDay(USER, DAY2);
  const entry = day.log.find((e) => e.text.includes('stand up'))!;
  assert.equal(entry.clock, undefined);
  assert.equal(await fixText(USER, DAY2, entry.ref, '9:30 standup'), true);
  day = await getDay(USER, DAY2);
  const fixed = day.log.find((e) => e.text === 'standup')!;
  assert.deepEqual(fixed.clock, { h: 9, m: 30 });
  assert.equal(fixed.refs.length, 2, 'still two pieces of writing');
  // The time stays with the writing in the time column, the words with the writing beside it.
  const read = (await import('@/lib/notes/store')).readInkText;
  const held = await read(USER, notebook, page.id);
  const byStroke = (id: string) => held!.lines[held!.keys!.findIndex((key) => key.startsWith(`${id}@`))]?.text;
  assert.equal(byStroke('w-time'), '9:30');
  assert.equal(byStroke('w-words'), 'standup');

  // A typed entry: its time in the time column, its words after the line.
  await addLog(USER, DAY2, 'Called the vendor', '2:15pm');
  const typed = (await getDay(USER, DAY2)).log.find((e) => e.text === 'Called the vendor')!;
  assert.deepEqual(typed.clock, { h: 2, m: 15, pm: true });
  const boxes = (await readPageFile(USER, notebook, page.id)).elements.filter((e): e is Extract<typeof e, { kind: 'text' }> => e.kind === 'text' && (e.text === '2:15pm' || e.text === 'Called the vendor'));
  assert.deepEqual(boxes.map((b) => b.x < layout.log.gutter).sort(), [false, true]);
  assert.equal(await fixText(USER, DAY2, typed.ref, '2:20pm Called the vendor back'), true);
  const retimed = (await getDay(USER, DAY2)).log.find((e) => e.text === 'Called the vendor back')!;
  assert.deepEqual(retimed.clock, { h: 2, m: 20, pm: true });

  // And a to-do's words, typed or written, can be put right too.
  const todo = day.todos[0];
  assert.equal(await fixText(USER, DAY2, todo.ref, 'Email Sam about the quote'), true);
  assert.equal((await getDay(USER, DAY2)).todos[0].text, 'Email Sam about the quote');
});
