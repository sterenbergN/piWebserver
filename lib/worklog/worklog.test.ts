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
import type { PageRecord, StrokeElement, TextElement } from '@/lib/notes/items';
import { sectionAt, todoBoxCentre, typedTop, worklogLayout } from './layout';
import { nextWorklogPage } from './pages';
import { isChevron, parseClock, parseDay, parseMove, parsePriority, sameWords, type DayPage, type DayStroke } from './parse';
import { readRepeats, removeRepeat } from './kept';
import { isDue, upNext } from './repeats';
import { pageFull, stampFor, stampText } from './rows';
import { addLog, addMorePage, addTodo, carryOver, cleanRemoved, editRepeat, fixText, getDay, moveTodo, noteDropped, noteTodo, openDay, openTodos, putDue, putRepeat, removeItem, repeatsAt, restoreItem, saveRepeat, setDone, setPriority, setTimes, tieEntry } from './store';
import { entryToLog } from '@/components/worklog/WorkLogTimes';
import { byPriority, clockOn, dayMarkdown, daySpan, loggedMinutes, soundsLikeBreak, timeline, todoMinutes, writeTimes } from './timeline';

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
  assert.deepEqual(parseClock('-2:15 call with Ana'), { until: { h: 2, m: 15 }, rest: 'call with Ana' });
  assert.deepEqual(parseClock('– 2:15pm call'), { until: { h: 2, m: 15, pm: true }, rest: 'call' });
  assert.equal(parseClock('- 3 emails to answer'), null);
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

  const entry = (text: string, at: number, extra = {}) => ({ anchor: text, ref: { page: 'p', text, line: 0 }, refs: [], text, at, struck: false, struckBy: [], page: 'p', y: 0, ...extra });
  const entries = timeline(date, [
    entry('standup', at(9, 31), { clock: { h: 9, m: 30 } }),
    entry('login bug', at(9, 45)),
    entry('mistake', at(10), { struck: true }),
    entry('review', at(10, 30), { until: { h: 11, m: 0 }, clock: { h: 10, m: 30 } }),
    entry('home', at(17)),
  ]);
  assert.deepEqual(entries.map((e) => e.minutes), [15, 45, null, 30, null]);

  const md = dayMarkdown(date, [
    { anchor: 'k', ref: { page: 'p', ink: 'k' }, refs: [], text: 'Email Sam', done: true, at: 0, doneBy: [], moved: false, movedBy: [], priority: 0, bangs: { refs: [], strokes: [], words: false }, page: 'p', y: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
    { anchor: 'j', ref: { page: 'p', ink: 'j' }, refs: [], text: 'Order parts', done: false, at: 0, doneBy: [], moved: true, movedTo: '2026-12-18', movedBy: [], priority: 2, bangs: { refs: [], strokes: [], words: false }, page: 'p', y: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
  ], entries, { 'login bug': 'k', standup: 'k' }, (ms) => `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`, { notes: { k: 'Sent him v2' }, dropped: [{ anchor: 'd', kind: 'todo', text: 'Book the van', note: 'Sam is driving', at: 0 }] });
  assert.match(md, /### Taken off\n- Book the van: Sam is driving/);
  // Time spent on a to-do adds up from the entries tied to it.
  assert.match(md, /- \[x\] Email Sam \(1h\)\n {2}- Sent him v2\n- \[>\] !! Order parts \(moved to .*Dec 18\)/);
  assert.match(md, /- 9:30: standup \(15m, for: Email Sam\)\n- 9:45: login bug \(45m, for: Email Sam\)\n- 10:30: review \(30m\)\n- 17:00: home/);
  assert.doesNotMatch(md, /mistake/);
  assert.match(md, /Logged: 1h 30m/);
});

// ── Time that isn't all the way to the next entry ────────────────────────────

const DATE = '2026-12-17';
const on = (h: number, m = 0) => new Date(2026, 11, 17, h, m).getTime();
/** A log line as it reads on the page, written down `at`. */
const logged = (line: string, at: number) => {
  const { rest, ...times } = parseClock(line, true) ?? { rest: line };
  return { anchor: rest, ref: { page: 'p', text: rest, line: 0 }, refs: [], text: rest, at, struck: false, struckBy: [], page: 'p', y: 0, ...times };
};
const took = (entries: ReturnType<typeof timeline>) => entries.map((e) => [e.text, e.minutes]);

test('a call logged as it finished takes no time from what it was in the middle of', () => {
  const day = timeline(DATE, [logged('9:00 Drawing', on(9)), logged('-10:00 Call with Ana', on(10)), logged('11:00 Emails', on(11))]);
  assert.deepEqual(took(day), [['Drawing', 120], ['Call with Ana', null], ['Emails', null]]);
  assert.deepEqual([day[1].point, day[1].start, day[2].running], [true, on(10), true]);
  // With how long it took, that comes out of the drawing, which carries on after it.
  const longer = timeline(DATE, [logged('9:00 Drawing', on(9)), logged('9:45-10:00 Call with Ana', on(10)), logged('11:00 Emails', on(11))]);
  assert.deepEqual(took(longer), [['Drawing', 105], ['Call with Ana', 15], ['Emails', null]]);
  assert.deepEqual(longer[0].parts, [{ from: on(9), to: on(9, 45) }, { from: on(10), to: on(11) }]);
});

test('lunch isn’t time worked, whether it’s logged going or coming back', () => {
  const ties = { Drawing: 'todo', Lunch: 'todo' };
  const going = timeline(DATE, [logged('9:00 Drawing', on(9)), logged('12:00 Lunch', on(12)), logged('12:45 Emails', on(12, 45)), logged('1:45 Home', on(13, 45))]);
  assert.deepEqual(took(going), [['Drawing', 180], ['Lunch', 45], ['Emails', 60], ['Home', null]]);
  assert.deepEqual([loggedMinutes(going), todoMinutes(going, ties)], [240, { todo: 180 }]);
  // Logged once it was over: the drawing's on either side of it.
  const back = timeline(DATE, [logged('10:00 Drawing', on(10)), logged('12:00-12:45 Lunch', on(12, 45)), logged('2:00 Emails', on(14))]);
  assert.deepEqual([took(back), loggedMinutes(back)], [[['Drawing', 195], ['Lunch', 45], ['Emails', null]], 195]);
  // Called a break, or called not one, whatever the words.
  assert.equal(loggedMinutes(timeline(DATE, [logged('9:00 Walk', on(9)), logged('10:00 Emails', on(10))], { Walk: true })), 0);
  assert.equal(loggedMinutes(timeline(DATE, [logged('9:00 Lunch', on(9)), logged('10:00 Emails', on(10))], { Lunch: false })), 60);
  for (const yes of ['Lunch', 'lunch break.', 'Coffee', 'Took a short break']) assert.equal(soundsLikeBreak(yes), true, yes);
  for (const no of ['Lunch with the vendor', 'Break down the panel', 'Coffee machine wiring', '']) assert.equal(soundsLikeBreak(no), false, no);
});

test('finishing something doesn’t start what came before it again, and an overlap is counted once', () => {
  // Emails were moved on from at 9; the drawing was then finished at 12 and nothing was logged until 2.
  const day = timeline(DATE, [logged('7:30 Emails', on(7, 30)), logged('9:00-12:00 Drawing', on(9)), logged('2:00 Call', on(14))]);
  assert.deepEqual(took(day), [['Emails', 90], ['Drawing', 180], ['Call', null]]);
  // A finish that's given counts however long it was; a guess stops at four hours.
  assert.deepEqual(took(timeline(DATE, [logged('8:00-5:00 Site visit', on(8))])), [['Site visit', 540]]);
  assert.deepEqual(took(timeline(DATE, [logged('8:00 Site visit', on(8)), logged('5:00 Home', on(17))])), [['Site visit', null], ['Home', null]]);
  // Added late, out of order.
  assert.deepEqual(took(timeline(DATE, [logged('9:00 Drawing', on(9)), logged('11:00 Emails', on(11)), logged('9:30-10:00 Call', on(11, 5))])), [['Drawing', 90], ['Call', 30], ['Emails', null]]);
  assert.equal(loggedMinutes(timeline(DATE, [logged('9:00-11:00 Drawing', on(9)), logged('10:30-11:30 Review', on(10, 30))])), 150);
});

test('what’s typed is logged as started, finished or a break, with the times it had', () => {
  const add = (text: string, kind: 'start' | 'done' | 'rest', length: Parameters<typeof entryToLog>[0]['took'] = '', extra = {}) =>
    entryToLog({ text, kind, took: length, date: DATE, isToday: true, entries: [{ start: on(13) }, { start: on(13, 10), end: on(13, 40) }], now: on(14, 15) + 20_000, ...extra });
  assert.deepEqual(add('Drawing', 'start'), { text: 'Drawing', clock: '2:15' });
  assert.deepEqual(add('Call with Ana', 'done'), { text: 'Call with Ana', clock: '-2:15' });
  assert.deepEqual(add('Call with Ana', 'done', '20'), { text: 'Call with Ana', clock: '1:55-2:15' });
  assert.deepEqual(add('Call with Ana', 'done', 'since'), { text: 'Call with Ana', clock: '1:40-2:15' });
  assert.deepEqual(add('1:50 Call with Ana', 'done'), { text: 'Call with Ana', clock: '-1:50' }, 'a time typed is when it finished');
  assert.deepEqual(add('1:30-1:50 Call', 'done', '5'), { text: 'Call', clock: '1:30-1:50' });
  assert.deepEqual(add('', 'rest'), { text: 'Break', rest: true, clock: '2:15' });
  assert.deepEqual(add('Lunch', 'rest', '45'), { text: 'Lunch', rest: true, clock: '1:30-2:15' });
  const past = { isToday: false, now: new Date(2026, 11, 18, 10).getTime() };
  assert.deepEqual(add('Tidied up', 'done', '', past), { text: 'Tidied up', clock: '' });
  assert.ok(add('Tidied up', 'done', '15', past).problem);
  assert.deepEqual(add('8:30 Stand-up', 'start', '', past), { text: 'Stand-up', clock: '8:30' });
  // Added the day after, a bare time is one in the working day, not whichever is nearer now.
  assert.deepEqual([clockOn(DATE, { h: 8, m: 30 }, past.now), clockOn(DATE, { h: 2, m: 0 }, past.now)], [on(8, 30), on(14)]);
});

test('times are written so they read back as the same times', () => {
  for (const near of [on(7), on(14, 20), on(20), new Date(2026, 11, 18, 9).getTime()]) {
    for (const [from, to] of [[on(8, 30), on(9)], [on(11, 30), on(13)], [on(6), on(19)], [undefined, on(16, 5)], [on(0, 10), undefined], [on(12), on(12, 30)]] as [number?, number?][]) {
      const [read] = timeline(DATE, [logged(`${writeTimes(DATE, { from, to }, near)} X`, near)]);
      assert.deepEqual([read.start, read.end], [from ?? to, from === undefined ? undefined : to], writeTimes(DATE, { from, to }, near));
    }
  }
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
  const { notebook, pages: [page] } = await openDay(USER, DAY1);
  assert.equal(page.day, DAY1);
  assert.equal(page.template, 'worklog');
  assert.equal((await openDay(USER, DAY1)).pages[0].id, page.id, 'the same day opens the same page');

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

  // The next day: yesterday's open to-do is offered, once, and brought over it's marked as moved where it was.
  day = await getDay(USER, DAY2);
  assert.deepEqual([day.carry?.from, day.carry?.todos.map((t) => t.text)], [DAY1, ['Email Sam']]);
  assert.equal(await carryOver(USER, DAY2), 1);
  day = await getDay(USER, DAY2);
  assert.deepEqual(day.todos.map((t) => t.text), ['Email Sam']);
  assert.equal(day.carry, null);
  assert.deepEqual(day.days, [DAY2, DAY1]);
  const before = await getDay(USER, DAY1);
  assert.deepEqual(before.todos.map((t) => [t.text, t.done, t.moved, t.movedTo ?? null]), [['Email Sam', false, true, DAY2], ['Order parts', true, false, null]]);
  assert.equal(before.todos[0].movedBy.length, 1, 'a ">" drawn in its box');
});

test('a correction to what the reader made of some writing sticks, and a misread time can be put right', async () => {
  const { notebook, pages: [page] } = await openDay(USER, DAY2);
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

// ── Second round: stamps, moves, ties, more pages ────────────────────────────

const PAGE = { w: layout.w, h: layout.h, template: 'worklog' };
const asElement = (s: DayStroke): StrokeElement => ({ id: s.id, kind: 'stroke', style: 'ball', color: '#000000', width: s.width, p: packPoints(s.pts), createdAt: s.createdAt, updatedAt: s.createdAt });
const stampOn = (row: number, at: number, id = `stamp-${row}`): TextElement => ({
  id, kind: 'text', x: layout.log.textX, y: typedTop(layout, 'log', row, 11), w: layout.log.gutter - layout.log.textX + 4, h: 11 * 1.3, rot: 0, text: stampText(at), size: 11, color: '#64748b', font: 'sans', createdAt: at, updatedAt: at,
});

test('the time goes beside a log line’s first writing, and nowhere else', () => {
  const first = asElement(word('a', 95, logBaseline(2), 60, min(10)));
  const stamp = stampFor(PAGE, [first], first);
  assert.ok(stamp);
  assert.equal(stamp.text, '9:10');
  assert.ok(stamp.x + stamp.w <= layout.log.gutter + 4, 'in the time column');
  assert.ok(Math.abs(stamp.y + stamp.h / 2 - (layout.log.top + layout.log.rowH * 2.5)) < layout.log.rowH / 2, 'on its line');

  // More writing on a line that has its time: no second one.
  const more = asElement(word('b', 170, logBaseline(2), 40, min(10.2)));
  assert.equal(stampFor(PAGE, [first, stampOn(2, min(10)), more], more), null);
  // The line straight after, written straight after: the same entry, carried on.
  const runOn = asElement(word('c', 95, logBaseline(3), 50, min(10.4)));
  assert.equal(stampFor(PAGE, [first, stampOn(2, min(10)), runOn], runOn), null);
  // The next line a while later: an entry of its own.
  const later = asElement(word('d', 95, logBaseline(3), 50, min(12)));
  assert.equal(stampFor(PAGE, [first, stampOn(2, min(10)), later], later)?.text, '9:12');
  // A time written in by hand, a strike-through, a to-do: nothing.
  const own = asElement(word('e', 30, logBaseline(5), 30, min(20)));
  assert.equal(stampFor(PAGE, [own], own), null);
  const strike = asElement(flat('f', 92, logBaseline(2) - 6, 110, min(30)));
  assert.equal(stampFor(PAGE, [strike], strike), null);
  const todo = asElement(word('g', 60, todoBaseline(0), 60, min(1)));
  assert.equal(stampFor(PAGE, [todo], todo), null);
  // Only pens: a marker isn't writing.
  assert.equal(stampFor(PAGE, [{ ...first, style: 'marker' }], { ...first, style: 'marker' }), null);
});

test('a stamped line reads with its time, and a stamp left alone (its writing undone) isn’t an entry', () => {
  const strokes = [word('l1', 95, logBaseline(0), 120, min(14))];
  const stamp = stampOn(0, min(14));
  const lonely = stampOn(3, min(40), 'lonely');
  const page = readPage('p1', strokes, { l1: 'reviewed the spec' }, [stamp, lonely].map(({ id, x, y, w, h, text, size, createdAt }) => ({ id, x, y, w, h, text, size, createdAt })));
  const day = parseDay([page]);
  assert.deepEqual(day.log.map((e) => [e.text, e.clock]), [['reviewed the spec', { h: 9, m: 14 }]]);
  // Before the writing's been read, it's only the stamp: still nothing to show.
  assert.deepEqual(parseDay([{ ...page, lines: [] }]).log, []);
});

test('a ">" in a to-do’s box puts it off; a tick still ticks it; "→ Dec 19" says where it went', () => {
  const box = todoBoxCentre(layout, 1);
  const chevron: DayStroke = { id: 'chev', pts: [box.x - 2.6, box.y - 4.4, 0.5, box.x + 1.8, box.y, 0.5, box.x - 2.6, box.y + 4.4, 0.5], width: 1.4, createdAt: min(50) };
  assert.equal(isChevron(chevron.pts), true);
  assert.equal(isChevron(tick('t', 0, 0).pts), false);
  const strokes = [word('a', 60, todoBaseline(0), 90, min(0)), tick('a-tick', 0, min(5)), word('b', 60, todoBaseline(1), 70, min(1)), chevron];
  const moved: DayPage['texts'] = [{ id: 'mv', x: 200, y: typedTop(layout, 'todo', 1, 11), w: 58, h: 14.3, text: '→ Dec 19', size: 11, createdAt: min(50) }];
  const day = parseDay([readPage('p1', strokes, { a: 'Email Sam', b: 'Order parts' }, moved)], '2026-12-17');
  assert.deepEqual(day.todos.map((t) => [t.text, t.done, t.moved, t.movedTo ?? null]), [['Email Sam', true, false, null], ['Order parts', false, true, '2026-12-19']]);
  assert.deepEqual(day.todos[1].moveRef, { page: 'p1', text: 'mv', line: 0 });

  // Written by hand after it, too, and into the new year.
  assert.deepEqual(parseMove('Call Ana → Jan 2', '2026-12-30'), { date: '2027-01-02', rest: 'Call Ana' });
  assert.deepEqual(parseMove('Call Ana > dec 31', '2026-12-30'), { date: '2026-12-31', rest: 'Call Ana' });
  assert.equal(parseMove('Plan > Fix', '2026-12-30'), null);
});

test('a continuation page has fewer to-do lines, and a full page says so', () => {
  const more = worklogLayout(layout.w, layout.h, true);
  assert.ok(more.todo.rows < layout.todo.rows);
  assert.ok(more.log.rows > layout.log.rows);
  assert.deepEqual(templateMarks('worklog-more', layout.w, layout.h).labels.map((l) => l.text).slice(0, 2), ['MORE TO DO', 'MORE LOG']);
  const last = asElement(word('z', 95, logBaseline(layout.log.rows - 1), 60, min(1)));
  assert.deepEqual(pageFull(PAGE, []), { todo: false, log: false });
  assert.deepEqual(pageFull(PAGE, [last]), { todo: false, log: true });
});

test('a page added in Notes is today’s, after the day’s pages: its day page, then numbered continuations', () => {
  const page = (id: string, order: number, day: string, template = 'worklog') => ({ id, kind: 'page', order, w: 612, h: 792, template, paper: '#ffffff', day, createdAt: 0, updatedAt: 0 }) as PageRecord;
  const pages = [page('a', 1, '2026-12-15'), page('b', 2, '2026-12-16'), page('c', 3, '2026-12-16', 'worklog-more'), page('d', 4, '2026-12-18')];
  assert.deepEqual(nextWorklogPage(pages, pages[0], '2026-12-17'), { day: '2026-12-17', more: false, template: 'worklog', after: 'c', title: 'Thu, Dec 17', heading: 'Thursday, December 17' });
  const third = nextWorklogPage(pages, pages[1], '2026-12-17', 'worklog-more')!;
  assert.deepEqual([third.day, third.template, third.after, third.heading], ['2026-12-16', 'worklog-more', 'c', 'Wednesday, December 16 · page 3']);
  assert.equal(nextWorklogPage(pages, pages[3], '2026-12-18')?.template, 'worklog-more');
  assert.equal(nextWorklogPage(pages, pages[0], '2026-12-17', 'ruled'), null, 'other paper is left alone');
});

const DAY3 = '2026-12-18';
const DAY4 = '2026-12-21';

test('a to-do moved to a later day goes onto that day and is marked where it was', async () => {
  await addTodo(USER, DAY3, 'Book the room');
  await addTodo(USER, DAY3, 'Send the invoice');
  let day = await getDay(USER, DAY3);
  const room = day.todos.find((t) => t.text === 'Book the room')!;
  assert.equal(await moveTodo(USER, DAY3, room.ref, DAY4), true);
  day = await getDay(USER, DAY3);
  assert.deepEqual(day.todos.map((t) => [t.text, t.moved, t.movedTo ?? null]), [['Book the room', true, DAY4], ['Send the invoice', false, null]]);
  assert.deepEqual((await getDay(USER, DAY4)).todos.map((t) => t.text), ['Book the room']);
  // Moving it again re-dates it rather than writing a second "→".
  assert.equal(await moveTodo(USER, DAY3, day.todos[0].ref, '2026-12-22'), true);
  day = await getDay(USER, DAY3);
  assert.equal(day.todos[0].movedTo, '2026-12-22');
  assert.equal(day.todos.length, 2);
  // And the day after only offers what's still open here.
  const { carry } = await getDay(USER, '2026-12-19');
  assert.deepEqual([carry?.from, carry?.todos.map((t) => t.text)], [DAY3, ['Send the invoice']]);
  assert.equal(await moveTodo(USER, DAY3, day.todos[1].ref, DAY3), false, 'not to its own day');
});

test('log entries can be tied to a to-do, typed or later, and the tie follows them', async () => {
  const DAY = '2026-12-23';
  await addTodo(USER, DAY, 'Quote for Acme');
  let day = await getDay(USER, DAY);
  const quote = day.todos[0];
  await addLog(USER, DAY, 'Drafted the quote', '9:00am', quote.anchor);
  await addLog(USER, DAY, 'Lunch', '12:00pm');
  day = await getDay(USER, DAY);
  const [drafted, lunch] = day.log;
  assert.deepEqual(day.ties, { [drafted.anchor]: quote.anchor });
  assert.equal(await tieEntry(USER, DAY, lunch.anchor, quote.anchor), true);
  assert.equal(Object.keys((await getDay(USER, DAY)).ties).length, 2);
  assert.equal(await tieEntry(USER, DAY, lunch.anchor, null), true);
  assert.equal(await tieEntry(USER, DAY, lunch.anchor, 'nope'), false, 'only to a to-do on that day');
  // A correction keeps the tie: it's held by the writing, not the words.
  assert.equal(await fixText(USER, DAY, drafted.ref, '9:05am Drafted the Acme quote'), true);
  day = await getDay(USER, DAY);
  assert.equal(day.log[0].text, 'Drafted the Acme quote');
  assert.deepEqual(day.ties, { [day.log[0].anchor]: quote.anchor });
});

// ── Taking things off ────────────────────────────────────────────────────────

test('a handwritten to-do comes off the page with its marks, and undo puts it back reading as it did', async () => {
  const DAY = '2026-12-28';
  const { notebook, pages: [page] } = await openDay(USER, DAY);
  const { readInkText } = await import('@/lib/notes/store');
  const strokes = [
    word('r-one', 60, todoBaseline(0), 90, min(0)), word('r-two', 60, todoBaseline(1), 90, min(1)), tick('r-tick', 0, min(5)), flat('r-strike', 55, todoBaseline(0) - 6, 100, min(6)),
    word('r-log', 95, logBaseline(0), 120, min(10)), flat('r-log-strike', 92, logBaseline(0) - 6, 126, min(12)),
  ];
  await syncPage(USER, notebook, page.id, Number.MAX_SAFE_INTEGER, [...strokes.map(asElement), stampOn(0, min(10), 'r-stamp')], Date.now());
  const { words } = splitWorklogInk(strokes, layout);
  const stamps = new Map(strokes.map((s) => [s.id, s.createdAt]));
  const lines = findLines(words);
  const says = { 'r-one': 'Emoil Som', 'r-two': 'Order parts', 'r-log': 'standup' } as Record<string, string>;
  const { seq } = await readPageFile(USER, notebook, page.id);
  await saveInkText(USER, notebook, { id: page.id, kind: 'inktext', page: page.id, pageSeq: seq, keys: lines.map((l) => lineKey(l, stamps)), lines: lines.map((l) => ({ text: says[l.ids[0]], box: l.box })), text: '' }, Date.now());

  let day = await getDay(USER, DAY);
  assert.deepEqual(day.todos.map((t) => [t.text, t.done]), [['Emoil Som', true], ['Order parts', false]]);
  await fixText(USER, DAY, day.todos[0].ref, 'Email Sam');
  day = await getDay(USER, DAY);
  const shape = (d: typeof day) => [d.todos.map((t) => [t.text, t.done, t.anchor]), d.log.map((e) => [e.text, e.struck, e.clock, e.anchor])];
  const was = shape(day);

  const removed = await removeItem(USER, DAY, day.todos[0].ref);
  assert.ok(removed);
  const ids = async () => (await readPageFile(USER, notebook, page.id)).elements.map((e) => e.id).filter((id) => id.startsWith('r-')).sort();
  assert.deepEqual(await ids(), ['r-log', 'r-log-strike', 'r-stamp', 'r-two'], 'the words, the tick and the strike-through, and nothing else');
  day = await getDay(USER, DAY);
  assert.deepEqual(day.todos.map((t) => t.text), ['Order parts']);

  // What the browser holds is JSON.
  assert.equal(await restoreItem(USER, DAY, cleanRemoved(JSON.parse(JSON.stringify(removed)))!), true);
  day = await getDay(USER, DAY);
  assert.deepEqual(shape(day), was, 'ticked, corrected and with the same anchor as before');
  assert.equal(day.reading, false, 'nothing for the reader to read again');
  assert.equal((await readInkText(USER, notebook, page.id))!.lines.length, 3);

  // A struck-out log line goes with its time and the line through it.
  assert.ok(await removeItem(USER, DAY, day.log[0].ref));
  assert.deepEqual(await ids(), ['r-one', 'r-strike', 'r-tick', 'r-two']);
  assert.deepEqual((await getDay(USER, DAY)).log, []);
});

test('typed to-dos and entries come off too, a moved one with its marks, and a tie comes back with undo', async () => {
  const DAY = '2026-12-29';
  await addTodo(USER, DAY, 'Quote for Acme');
  await addTodo(USER, DAY, 'Book the van');
  let day = await getDay(USER, DAY);
  const [quote, van] = day.todos;
  await addLog(USER, DAY, 'Drafted it', '9:00am', quote.anchor);
  const removed = await removeItem(USER, DAY, quote.ref);
  day = await getDay(USER, DAY);
  assert.deepEqual([day.todos.map((t) => t.text), day.log.map((e) => e.text), day.ties], [['Book the van'], ['Drafted it'], {}]);
  assert.equal(await removeItem(USER, DAY, quote.ref), null, 'already gone');
  assert.equal(await restoreItem(USER, DAY, removed!), true);
  day = await getDay(USER, DAY);
  assert.deepEqual(day.ties, { [day.log[0].anchor]: quote.anchor });

  await moveTodo(USER, DAY, van.ref, '2026-12-30');
  day = await getDay(USER, DAY);
  const gone = await removeItem(USER, DAY, day.todos.find((t) => t.text === 'Book the van')!.ref);
  assert.equal(gone![0].elements.length, 3, 'its words, the ">" and the "→ Dec 30"');
  assert.deepEqual((await getDay(USER, '2026-12-30')).todos.map((t) => t.text), ['Book the van'], 'the day it went to keeps its own');
  assert.equal(await restoreItem(USER, '2026-12-30', gone!), false, 'only onto the day it came from');
});

test('one line taken out of a longer text box leaves the others where they were', async () => {
  const DAY = '2026-12-31';
  const { notebook, pages: [page] } = await openDay(USER, DAY);
  const box: TextElement = { id: 'three-lines', kind: 'text', x: layout.todo.textX, y: typedTop(layout, 'todo', 0, 20), w: 300, h: 78, rot: 0, text: 'One\nTwo\nThree', size: 20, color: '#000000', font: 'sans', createdAt: min(0), updatedAt: min(0) };
  await syncPage(USER, notebook, page.id, Number.MAX_SAFE_INTEGER, [box], Date.now());
  const day = await getDay(USER, DAY);
  const removed = await removeItem(USER, DAY, day.todos[1].ref);
  const after = await getDay(USER, DAY);
  assert.deepEqual(after.todos.map((t) => [t.text, t.anchor, t.y]), [day.todos[0], day.todos[2]].map((t) => [t.text, t.anchor, t.y]));
  await restoreItem(USER, DAY, removed!);
  assert.deepEqual((await getDay(USER, DAY)).todos.map((t) => t.text), ['One', 'Two', 'Three']);
});

test('yesterday’s unfinished to-do can be taken off from here, and isn’t offered again', async () => {
  await addTodo(USER, '2027-01-04', 'Chase the invoice');
  const { carry } = await getDay(USER, '2027-01-05');
  assert.equal(carry!.todos[0].text, 'Chase the invoice');
  assert.ok(await removeItem(USER, carry!.from, carry!.todos[0].ref));
  assert.equal((await getDay(USER, '2027-01-05')).carry, null);
});

test('what comes back to be restored is checked', () => {
  for (const bad of [null, [], [{}], [{ page: 'p', elements: 'x', readings: [] }], [{ page: 7, elements: [], readings: [] }]]) assert.equal(cleanRemoved(bad), null);
});

// ── What matters most ────────────────────────────────────────────────────────

test('a "!" drawn or typed beside a to-do, or written before it, says how much it matters', () => {
  assert.deepEqual(parsePriority('!! Call Sam'), { priority: 2, rest: 'Call Sam' });
  assert.deepEqual(parsePriority('!Call Sam'), { priority: 1, rest: 'Call Sam' });
  assert.deepEqual(parsePriority('Call Sam!'), { priority: 0, rest: 'Call Sam!' });
  assert.deepEqual(parsePriority('!!'), { priority: 0, rest: '!!' });

  /** A "!" by hand in the margin: an upright stroke and its dot. */
  const bang = (id: string, row: number, x: number): DayStroke[] => {
    const { y } = todoBoxCentre(layout, row);
    return [{ id, pts: [x, y - 7, 0.5, x + 0.4, y - 2, 0.5, x + 0.2, y + 3, 0.5], width: 1.4, createdAt: min(2) }, { id: `${id}-dot`, pts: [x, y + 6, 0.5, x + 0.6, y + 6.4, 0.5], width: 1.4, createdAt: min(2) }];
  };
  const strokes = [0, 1, 2, 3].map((row) => word(`w${row}`, 60, todoBaseline(row), 80, min(row)));
  strokes.push(...bang('one', 0, 20), ...bang('two-a', 1, 14), ...bang('two-b', 1, 22), tick('done', 1, min(9)), tick('plain', 3, min(9)));
  const typed: DayPage['texts'] = [{ id: 'mark', x: 14, y: typedTop(layout, 'todo', 2, 13), w: 15, h: 17, text: '!!', size: 13, createdAt: min(5) }];
  const { todos } = parseDay([readPage('p1', strokes, { w0: 'Email', w1: 'Order', w2: 'Call', w3: '! Pack' }, typed)], '2026-12-17');
  assert.deepEqual(todos.map((t) => [t.text, t.priority, t.done, t.anchor]), [['Email', 1, false, 'w0'], ['Order', 2, true, 'w1'], ['Call', 2, false, 'w2'], ['Pack', 1, true, 'w3']]);
  assert.deepEqual(byPriority(todos).map((t) => t.text), ['Order', 'Call', 'Email', 'Pack'], 'the ones that matter most first, otherwise as they are on the page');
});

test('a priority set from the computer goes in the margin, once, and follows the to-do', async () => {
  const DAY = '2027-01-11';
  await addTodo(USER, DAY, '!! Call Sam');
  await addTodo(USER, DAY, 'Order parts');
  let day = await getDay(USER, DAY);
  assert.deepEqual(day.todos.map((t) => [t.text, t.priority, t.bangs.words]), [['Call Sam', 2, false], ['Order parts', 0, false]]);
  const [sam, parts] = day.todos;
  const marks = async () => (await readPageFile(USER, day.notebook!, day.pages[0].id)).elements.filter((e): e is TextElement => e.kind === 'text' && /^!+$/.test(e.text)).map((e) => e.text);
  await setPriority(USER, DAY, parts.ref, 1);
  await setPriority(USER, DAY, parts.ref, 2);
  await setPriority(USER, DAY, sam.ref, 0);
  assert.deepEqual(await marks(), ['!!'], 'one mark, for the one that has it');
  day = await getDay(USER, DAY);
  assert.deepEqual(day.todos.map((t) => [t.anchor, t.priority]), [[sam.anchor, 0], [parts.anchor, 2]]);

  // Written into its words by a correction, then set from the button: said in one place.
  await fixText(USER, DAY, sam.ref, '! Call Sam');
  day = await getDay(USER, DAY);
  assert.deepEqual([day.todos[0].text, day.todos[0].priority, day.todos[0].bangs.words], ['Call Sam', 1, true]);
  await setPriority(USER, DAY, day.todos[0].ref, 0);
  day = await getDay(USER, DAY);
  assert.deepEqual([day.todos[0].text, day.todos[0].priority], ['Call Sam', 0]);

  await moveTodo(USER, DAY, parts.ref, '2027-01-12');
  assert.deepEqual((await getDay(USER, '2027-01-12')).todos.map((t) => [t.text, t.priority]), [['Order parts', 2]]);
  const removed = await removeItem(USER, DAY, parts.ref);
  assert.deepEqual(await marks(), [], 'its mark goes with it');
  await restoreItem(USER, DAY, removed!);
  assert.equal((await getDay(USER, DAY)).todos[1].priority, 2);
});

// ── Notes ────────────────────────────────────────────────────────────────────

test('a note stays with its to-do, and why something was taken off stays with the day', async () => {
  const DAY = '2027-01-13';
  await addTodo(USER, DAY, 'Send the quote');
  await addTodo(USER, DAY, 'Book the van');
  let day = await getDay(USER, DAY);
  const [quote, van] = day.todos;
  await setDone(USER, DAY, quote.ref, true);
  assert.equal(await noteTodo(USER, DAY, quote.anchor, '  Sent v2,\nwaiting on Sam '), true);
  assert.equal(await noteTodo(USER, DAY, 'nope', 'x'), false);
  assert.deepEqual((await getDay(USER, DAY)).notes, { [quote.anchor]: 'Sent v2, waiting on Sam' });
  // Taken off and put back: the note's still its own.
  const gone = await removeItem(USER, DAY, quote.ref);
  assert.deepEqual((await getDay(USER, DAY)).notes, {});
  await restoreItem(USER, DAY, gone!);
  assert.deepEqual((await getDay(USER, DAY)).notes, { [quote.anchor]: 'Sent v2, waiting on Sam' });
  await noteTodo(USER, DAY, quote.anchor, '');
  assert.deepEqual((await getDay(USER, DAY)).notes, {});

  await removeItem(USER, DAY, van.ref);
  await noteDropped(USER, DAY, { anchor: van.anchor, kind: 'todo', text: 'Book the van', note: 'Sam is driving' });
  day = await getDay(USER, DAY);
  assert.deepEqual(day.dropped.map(({ at: _at, ...d }) => d), [{ anchor: van.anchor, kind: 'todo', text: 'Book the van', note: 'Sam is driving' }]);
  assert.deepEqual((await getDay(USER, '2027-01-14')).dropped, []);
  await noteDropped(USER, DAY, { anchor: van.anchor, kind: 'todo', text: '', note: '' });
  assert.deepEqual((await getDay(USER, DAY)).dropped, []);
});

// ── To-dos that come round again ─────────────────────────────────────────────

test('when a repeating to-do is due', () => {
  // 2027-01-16 is a Saturday.
  assert.equal(isDue({ every: 'daily', last: '2027-01-15' }, '2027-01-16'), true);
  assert.equal(isDue({ every: 'daily', last: '2027-01-16' }, '2027-01-16'), false);
  assert.equal(isDue({ every: 'daily', last: '2027-01-17' }, '2027-01-16'), false, 'not onto a day gone by');
  assert.equal(isDue({ every: 'weekdays' }, '2027-01-16'), false);
  assert.equal(isDue({ every: 'weekdays', last: '2027-01-15' }, '2027-01-18'), true);
  assert.equal(isDue({ every: 'monthly', last: '2027-01-02' }, '2027-01-31'), false);
  assert.equal(isDue({ every: 'monthly', last: '2027-01-31' }, '2027-02-01'), true);
  assert.equal(isDue({ every: 'monthly' }, '2027-01-16'), true);
  assert.equal(isDue({ every: 'whenever' }, '2027-01-16'), false);
});

test('daily and monthly to-dos go onto the day by themselves, once; the rest wait to be put there', async () => {
  const ME = 'repeats-user';
  assert.equal(await putDue(ME, '2027-01-18'), 0);
  assert.equal((await getDay(ME, '2027-01-18')).notebook, null, 'nothing due makes no work log');
  await saveRepeat(ME, '! Engineering question', 'daily');
  await saveRepeat(ME, 'Siemens Partner Academy course', 'monthly');
  await saveRepeat(ME, 'WinCC OA training', 'whenever');
  assert.equal((await getDay(ME, '2027-01-18')).due, true);
  // Two devices opening the day at once.
  const put = await Promise.all([putDue(ME, '2027-01-18'), putDue(ME, '2027-01-18')]);
  assert.deepEqual(put.sort(), [0, 2]);
  let day = await getDay(ME, '2027-01-18');
  assert.deepEqual([day.due, day.todos.map((t) => [t.text, t.priority])], [false, [['Engineering question', 1], ['Siemens Partner Academy course', 0]]]);
  // Not today: taken off, it stays off.
  await removeItem(ME, '2027-01-18', day.todos[0].ref);
  assert.equal(await putDue(ME, '2027-01-18'), 0);
  // The next day: the daily one again, not the monthly one, which is offered as unfinished.
  assert.equal(await putDue(ME, '2027-01-19'), 1);
  day = await getDay(ME, '2027-01-19');
  assert.deepEqual([day.todos.map((t) => t.text), day.carry?.todos.map((t) => t.text)], [['Engineering question'], ['Siemens Partner Academy course']]);

  const waiting = async (date: string) => upNext(await repeatsAt(ME, date), new Set((await getDay(ME, date)).todos.map((t) => sameWords(t.text))), sameWords).map((r) => r.text);
  assert.deepEqual(await waiting('2027-01-19'), ['Siemens Partner Academy course', 'WinCC OA training']);
  const wincc = (await readRepeats(ME)).find((r) => r.every === 'whenever')!;
  await putRepeat(ME, wincc.id, '2027-01-19');
  await putRepeat(ME, wincc.id, '2027-01-19');
  day = await getDay(ME, '2027-01-19');
  assert.deepEqual(day.todos.map((t) => t.text), ['Engineering question', 'WinCC OA training'], 'not twice');
  assert.deepEqual(await waiting('2027-01-20'), ['Siemens Partner Academy course', 'WinCC OA training'], 'and there again for another day');

  // Ticked on its page, the monthly one isn't offered again until the next month.
  const course = (await getDay(ME, '2027-01-18')).todos[0];
  await setDone(ME, '2027-01-18', course.ref, true);
  assert.deepEqual(await waiting('2027-01-20'), ['WinCC OA training']);
  assert.equal((await repeatsAt(ME, '2027-01-20')).find((r) => r.every === 'monthly')!.doneOn, '2027-01-18');
  assert.equal(await putDue(ME, '2027-02-01'), 2);

  // Already on the day by hand: marked as put there, not written twice.
  await addTodo(ME, '2027-02-02', 'engineering question!');
  assert.equal(await putDue(ME, '2027-02-02'), 0);
  assert.equal((await getDay(ME, '2027-02-02')).todos.length, 1);
});

test('a repeating to-do can be changed, said again another way, and stopped', async () => {
  const ME = 'repeats-edit';
  await saveRepeat(ME, 'Read the news', 'daily');
  await saveRepeat(ME, 'read the news.', 'weekdays');
  let list = await readRepeats(ME);
  assert.deepEqual(list.map((r) => r.every), ['weekdays'], 'one, not two');
  await editRepeat(ME, list[0].id, { text: '!! Read the paper' });
  list = await readRepeats(ME);
  assert.deepEqual([list[0].text, list[0].priority, list[0].every], ['Read the paper', 2, 'weekdays']);
  assert.equal(await removeRepeat(ME, list[0].id), true);
  assert.equal(await removeRepeat(ME, list[0].id), null);
  assert.deepEqual(await openTodos(ME, '2027-01-18'), []);
});

test('an entry’s times and whether it’s a break can be put right, and stay on one line of the time column', async () => {
  const DAY = '2027-01-25';
  await addTodo(USER, DAY, 'Panel drawing');
  const todo = (await getDay(USER, DAY)).todos[0].anchor;
  await addLog(USER, DAY, 'Sheet 4', '9:00am', todo);
  await addLog(USER, DAY, 'Walk', '-1:00pm', null, true);
  let day = await getDay(USER, DAY);
  assert.deepEqual(day.log.map((e) => [e.text, e.clock, e.until]), [['Sheet 4', { h: 9, m: 0, pm: false }, undefined], ['Walk', undefined, { h: 1, m: 0, pm: true }]]);
  const [sheet, walk] = day.log;
  assert.deepEqual(day.breaks, { [walk.anchor]: true });
  assert.equal(await setTimes(USER, DAY, sheet.ref, '11:30am-12:15'), true);
  assert.equal(await setTimes(USER, DAY, walk.ref, '12:30-1:00', false), true);
  for (const bad of ['', 'soon', '9:00 Sheet', '9:00-10:00 and then a good deal more']) assert.equal(await setTimes(USER, DAY, sheet.ref, bad), false, bad);
  day = await getDay(USER, DAY);
  assert.deepEqual(day.log.map((e) => [e.text, e.anchor, e.until]), [['Sheet 4', sheet.anchor, { h: 12, m: 15 }], ['Walk', walk.anchor, { h: 1, m: 0 }]]);
  assert.deepEqual([day.ties, day.breaks], [{ [sheet.anchor]: todo }, { [walk.anchor]: false }], 'still for the same to-do');
  const time = (await readPageFile(USER, day.notebook!, day.pages[0].id)).elements.find((e): e is TextElement => e.kind === 'text' && e.text === '11:30am-12:15')!;
  assert.ok(time.size < 11, 'smaller, so it fits the column');
  assert.ok(Math.abs(time.y + time.size * 1.3 - (typedTop(layout, 'log', 0, 13) + 13 * 1.3)) < 0.01, 'and sits on the same line');
});

test('Notes puts the day’s repeating to-dos on after its own page has been sent', async () => {
  const view = await fs.readFile(path.join(original, 'components/notes/NotebookView.tsx'), 'utf8');
  assert.match(view, /if \(!worklogToday\) return;[\s\S]{0,60}await syncNow\(\);[\s\S]{0,220}action: 'due'/);
});

test('a day that runs out of lines carries on over another page, headed with the day', async () => {
  const DAY = '2026-12-24';
  const { notebook } = await openDay(USER, DAY);
  const rows = layout.log.rows;
  for (let i = 0; i < rows + 3; i++) await addLog(USER, DAY, `Entry ${i + 1}`, `${9 + Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, '0')}am`);
  let day = await getDay(USER, DAY);
  assert.equal(day.pages.length, 2);
  assert.deepEqual([day.pages[0].more, day.pages[0].full.log, day.pages[1].more], [false, true, true]);
  assert.equal(day.log.length, rows + 3);
  assert.deepEqual(day.log.slice(-2).map((e) => e.text), [`Entry ${rows + 2}`, `Entry ${rows + 3}`], 'in order across pages');
  const heading = (await readPageFile(USER, notebook, day.pages[1].id)).elements.find((e): e is TextElement => e.kind === 'text' && e.text.includes('page 2'));
  assert.equal(heading?.text, 'Thursday, December 24 · page 2');
  // And one can be added before it's needed.
  const { page } = await addMorePage(USER, DAY);
  day = await getDay(USER, DAY);
  assert.equal(day.pages.length, 3);
  assert.equal(day.pages[2].id, page.id);
  // The notebook keeps the day's pages together, in order.
  assert.deepEqual(day.pages.map((p) => p.number), [day.pages[0].number, day.pages[0].number + 1, day.pages[0].number + 2]);
});

test('Notes hides the site’s headers and menus, but not the work log panel’s own', async () => {
  const css = await fs.readFile(path.join(original, 'app', 'notes', 'notes.css'), 'utf8');
  const hiding = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').find((rule) => rule.includes('body:has(.notes-space) footer'));
  assert.ok(hiding, 'the rule that hides the site chrome');
  const selectors = hiding.slice(0, hiding.indexOf('{')).split(',').map((s) => s.trim());
  const nav = selectors.find((s) => /\bnav\b/.test(s));
  const header = selectors.find((s) => /\bheader\b/.test(s));
  assert.match(nav ?? '', /:not\(\.wl-pages\)/, 'the day’s pages and the next-page button show in the panel');
  assert.match(header ?? '', /:not\(\.wl-head\)/, 'the panel’s date and Copy as text show');
});

test('a work log page with room left draws no "0" beside the page buttons', async () => {
  const view = await fs.readFile(path.join(original, 'components/notes/NotebookView.tsx'), 'utf8');
  assert.doesNotMatch(view, /worklogFull && \(/, 'it is a number, and React draws a 0');
});

test('a change made in the panel is fetched for the page beside it in Notes', async () => {
  const read = (file: string) => fs.readFile(path.join(original, file), 'utf8');
  assert.match(await read('components/notes/NotebookView.tsx'), /<WorkLogDay [^\n]*onChanged=\{\(\) => scheduleSync\(0\)\}/);
  assert.match(await read('components/worklog/WorkLogDay.tsx'), /const show = \(next\?: WorklogDay\) => \{\s*onChanged\?\.\(\);/);
});

test('the day’s bar runs from the first entry to the end of the last, each as wide as it was long', () => {
  const entry = (anchor: string, ...parts: [number, number][]) => ({ anchor, start: min(parts[0]?.[0] ?? 0), parts: parts.map(([from, to]) => ({ from: min(from), to: min(to) })) }) as Parameters<typeof daySpan>[0][number];
  const span = daySpan([entry('a', [0, 30], [90, 120]), entry('b', [60, 90]), entry('c')])!;
  assert.deepEqual([span.from, span.to], [min(0), min(120)]);
  assert.deepEqual(span.parts.map((p) => [p.entry.anchor, p.left, p.width]), [['a', 0, 25], ['a', 75, 25], ['b', 50, 25]], 'the gap stays a gap, and one with no time isn’t drawn');
  assert.equal(daySpan([entry('a')]), null);
});
