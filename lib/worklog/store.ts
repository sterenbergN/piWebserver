import crypto from 'crypto';
import { addDays, localToday } from '@/lib/habits/dates';
import { boundsOf, packPoints, unpackPoints } from '@/lib/notes/geometry';
import { lineKey } from '@/lib/notes/handwriting';
import { readPage } from '@/lib/notes/ink-text';
import { orderBetween, type LibraryRecord, type Notebook, type PageElement, type PageRecord, type StrokeElement, type TextElement } from '@/lib/notes/items';
import { readerStatus } from '@/lib/notes/recognizer';
import { addInkLines, editInkLine, readBookItems, readInkText, readLibrary, readPageFile, syncBook, syncLibrary, syncPage } from '@/lib/notes/store';
import { isWorklogTemplate, layoutOf, rowAt, todoBoxCentre, typedTop, WORKLOG_PAGE, worklogLayout } from './layout';
import { addRepeat, changeRepeat, claimDue, readKeptDay, readRepeats, setBreak, setDropped, setNote, setTie, type Dropped } from './kept';
import { idsOfKey, moveLabel, parseClock, parseDay, parsePriority, sameWords, type DayPage, type ItemRef, type LogEntry, type ParsedDay, type Priority, type Todo } from './parse';
import type { Every, Repeat, RepeatNow } from './repeats';
import { isPen, nextFreeRow, STAMP_SIZE } from './rows';

// The work log on the server: a notebook in Notes with a page a day (and continuation pages when
// a day runs over), read into to-dos and log entries. Everything the formatted view changes goes
// onto the pages themselves, as a Notes device would put it there: a to-do typed on the computer
// is a text box on the next free to-do line, ticking one draws a tick in its box, moving one to
// another day draws a ">" in its box and writes "→ Dec 19" after it, one that matters gets a "!"
// in the margin, removing one rubs it out, and a correction to what the reader made of some
// writing is kept with that writing's reading. So the pages stay the record, and the iPad shows
// whatever was done from the computer. What there's no place on the paper for (which log entries
// were for which to-do, notes, to-dos that come round again) is in kept.ts.

const NOTEBOOK_TITLE = 'Work log';
const INK = '#1f2937';
const TICK = '#2563eb';
const URGENT = '#dc2626';
const TYPED_SIZE = 13;
const LINE_HEIGHT = 1.3;
export const MAX_ITEM_CHARS = 300;
/** More strokes than one item could be. */
const MAX_REMOVED = 2_000;

const newId = () => crypto.randomBytes(12).toString('hex');

export const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** "Wednesday, December 17", as the heading written at the top of a day's first page. */
const headingFor = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const titleFor = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The day a page is for: its own, or (made by a device that didn't say) the day it was made. */
export const pageDay = (page: PageRecord) => page.day ?? localToday(new Date(page.createdAt));

export async function findWorklog(userId: string) {
  const library = await readLibrary(userId);
  return Object.values(library.items).find((record): record is Notebook => record.kind === 'notebook' && !record.deleted && !record.trashedAt && !!record.worklog) ?? null;
}

async function ensureWorklog(userId: string) {
  const held = await findWorklog(userId);
  if (held) return held.id;
  const now = Date.now();
  const notebook: LibraryRecord = {
    id: newId(), kind: 'notebook', title: NOTEBOOK_TITLE, worklog: true, cover: '#3f6212', template: 'worklog', paper: '#ffffff', size: WORKLOG_PAGE,
    createdAt: now, updatedAt: now, editedAt: now,
  };
  await syncLibrary(userId, Number.MAX_SAFE_INTEGER, [notebook], now);
  return notebook.id;
}

async function pagesOf(userId: string, notebook: string) {
  return (await readBookItems(userId, notebook))
    .filter((item): item is PageRecord => item.kind === 'page' && !item.deleted)
    .sort((a, b) => a.order - b.order);
}

/** A day's work log pages, in order (anything else put in the notebook that day is left alone). */
const dayPages = (pages: PageRecord[], date: string) => pages.filter((page) => pageDay(page) === date && isWorklogTemplate(page.template));

/** Every day that has a page, newest first. */
export const daysOf = (pages: PageRecord[]) => [...new Set(pages.filter((page) => isWorklogTemplate(page.template)).map(pageDay))].sort().reverse();

/**
 * A new page for `date`, after any it already has: its day page, or (`more`) a continuation,
 * headed "Thursday, December 17 · page 2" with fewer to-do lines and more log.
 */
async function addDayPage(userId: string, notebook: string, date: string, more: boolean) {
  const pages = await pagesOf(userId, notebook);
  const before = pages.filter((page) => pageDay(page) <= date).pop();
  const after = before ? pages[pages.indexOf(before) + 1] : pages[0];
  const number = dayPages(pages, date).length + 1;
  const now = Date.now();
  const page: PageRecord = {
    id: newId(), kind: 'page', order: orderBetween(before?.order, after?.order), ...WORKLOG_PAGE, template: more ? 'worklog-more' : 'worklog', paper: '#ffffff',
    title: more ? `${titleFor(date)} (${number})` : titleFor(date), day: date, createdAt: now, updatedAt: now,
  };
  await syncBook(userId, notebook, Number.MAX_SAFE_INTEGER, [page], now);
  const layout = layoutOf(page);
  const size = layout.heading.size;
  const heading: TextElement = {
    id: newId(), kind: 'text', x: layout.heading.x, y: layout.heading.y, w: page.w - layout.heading.x * 2, h: size * LINE_HEIGHT, rot: 0,
    text: more ? `${headingFor(date)} · page ${number}` : headingFor(date), size, color: INK, font: 'sans', bold: true, createdAt: now, updatedAt: now,
  };
  await syncPage(userId, notebook, page.id, Number.MAX_SAFE_INTEGER, [heading], now);
  return page;
}

/** A day's pages, made (with the work log itself, the first time) if there aren't any. */
export async function openDay(userId: string, date: string) {
  const notebook = await ensureWorklog(userId);
  const held = dayPages(await pagesOf(userId, notebook), date);
  return { notebook, pages: held.length ? held : [await addDayPage(userId, notebook, date, false)] };
}

/** Another page for a day that's run out of room. */
export async function addMorePage(userId: string, date: string) {
  const notebook = await ensureWorklog(userId);
  // A day with no page yet gets its day page, not a continuation.
  const more = dayPages(await pagesOf(userId, notebook), date).length > 0;
  return { notebook, page: await addDayPage(userId, notebook, date, more) };
}

const reading = new Set<string>();

/** Read a page's new writing now, unless it's already being read. Doesn't wait for it. */
function readSoon(userId: string, notebook: string, page: string) {
  const key = `${userId}/${notebook}/${page}`;
  if (reading.has(key)) return;
  reading.add(key);
  void readPage(userId, notebook, page, true).catch(() => {}).finally(() => reading.delete(key));
}

type LoadedPage = { record: PageRecord; elements: PageElement[]; day: DayPage; stale: boolean };

async function loadPage(userId: string, notebook: string, record: PageRecord): Promise<LoadedPage> {
  const { seq, elements } = await readPageFile(userId, notebook, record.id);
  const read = await readInkText(userId, notebook, record.id);
  const strokes = elements.filter(isPen).map((stroke) => ({ id: stroke.id, pts: unpackPoints(stroke.p), width: stroke.width, createdAt: stroke.createdAt }));
  const texts = elements
    .filter((element): element is TextElement => element.kind === 'text')
    .map(({ id, x, y, w, h, text, size, createdAt }) => ({ id, x, y, w, h, text, size, createdAt }));
  const lines = (read?.lines ?? []).map((line, i) => ({ text: line.text, box: line.box, key: read?.keys?.[i] ?? '' })).filter((line) => line.key);
  return {
    record, elements, stale: (read?.pageSeq ?? 0) < seq,
    day: { id: record.id, w: record.w, h: record.h, more: record.template === 'worklog-more', strokes, lines, texts },
  };
}

async function loadDayPages(userId: string, notebook: string, date: string) {
  return Promise.all(dayPages(await pagesOf(userId, notebook), date).map((page) => loadPage(userId, notebook, page)));
}

const parseLoaded = (pages: LoadedPage[], date: string) => parseDay(pages.map((page) => page.day), date);

export type WorklogDay = ParsedDay & {
  notebook: string | null;
  date: string;
  pages: { id: string; number: number; more: boolean; full: { todo: boolean; log: boolean } }[];
  /** Writing on these pages hasn't been read yet: it's being read now. */
  reading: boolean;
  reader: { state: string; problem: string };
  days: string[];
  /** Unfinished to-dos on the last day before this one, to bring forward. */
  carry: { from: string; todos: { text: string; ref: ItemRef; anchor: string; priority: Priority }[] } | null;
  /** Which to-do each log entry was for, by their anchors. */
  ties: Record<string, string>;
  /** Notes on to-dos, by their anchors: how it ended, usually. */
  notes: Record<string, string>;
  /** What was taken off with a word on why. */
  dropped: Dropped[];
  /** Entries said to be a break or not, by their anchors; the rest go by their words (timeline.ts). */
  breaks: Record<string, boolean>;
  /** To-dos that come round again are waiting to be written on this day, if it's today. */
  due: boolean;
};

/** Open to-dos worth bringing forward: not done, and not already moved to a day of their own. */
const leftOpen = (todos: Todo[]) => todos.filter((todo) => !todo.done && !todo.movedTo && todo.text);

/** A day of the log, read. Starts reading any writing that hasn't been, and says so. */
export async function getDay(userId: string, date: string): Promise<WorklogDay> {
  const reader = readerStatus();
  const [notebook, kept] = await Promise.all([findWorklog(userId), readKeptDay(userId, date)]);
  if (!notebook) return { notebook: null, date, pages: [], todos: [], log: [], reading: false, reader, days: [], carry: null, ...kept, ties: {}, notes: {}, breaks: {} };
  const all = await pagesOf(userId, notebook.id);
  const days = daysOf(all);
  const loaded = await loadDayPages(userId, notebook.id, date);
  for (const page of loaded) if (page.stale) readSoon(userId, notebook.id, page.record.id);
  const parsed = parseLoaded(loaded, date);

  const earlier = days.find((day) => day < date);
  let carry: WorklogDay['carry'] = null;
  if (earlier) {
    const open = leftOpen(parseLoaded(await loadDayPages(userId, notebook.id, earlier), earlier).todos);
    const have = new Set(parsed.todos.map((todo) => normal(todo.text)));
    const missing = open.filter((todo) => !have.has(normal(todo.text))).map(({ text, ref, anchor, priority }) => ({ text, ref, anchor, priority }));
    if (missing.length) carry = { from: earlier, todos: missing };
  }
  const anchors = new Set([...parsed.todos.map((todo) => todo.anchor)]);
  const ties = Object.fromEntries(Object.entries(kept.ties).filter(([entry, todo]) => anchors.has(todo) && parsed.log.some((e) => e.anchor === entry)));
  return {
    notebook: notebook.id, date, ...parsed,
    pages: loaded.map((page) => {
      const layout = layoutOf(page.record);
      return {
        id: page.record.id, number: all.findIndex((held) => held.id === page.record.id) + 1, more: layout.more,
        full: { todo: nextFreeRow(page.elements, layout, 'todo') === null, log: nextFreeRow(page.elements, layout, 'log') === null },
      };
    }),
    reading: loaded.some((page) => page.stale) && reader.state !== 'unavailable',
    reader, days, carry, ties, notes: Object.fromEntries(Object.entries(kept.notes).filter(([anchor]) => anchors.has(anchor))), dropped: kept.dropped, breaks: kept.breaks, due: kept.due,
  };
}

/**
 * To-dos still open on the last `days` days' pages (and any written ahead), newest page first,
 * for /open. One written again on a later day counts as that day's, done or not.
 */
export async function openTodos(userId: string, today: string, days = 14) {
  const notebook = await findWorklog(userId);
  if (!notebook) return [];
  const all = await pagesOf(userId, notebook.id);
  const from = addDays(today, -(days - 1));
  const seen = new Set<string>();
  const out: { date: string; text: string; anchor: string; ref: ItemRef }[] = [];
  for (const date of daysOf(all).filter((day) => day >= from)) {
    const { todos } = parseLoaded(await Promise.all(dayPages(all, date).map((page) => loadPage(userId, notebook.id, page))), date);
    for (const { text, anchor, ref } of leftOpen(todos)) if (!seen.has(normal(text))) out.push({ date, text, anchor, ref });
    for (const todo of todos) seen.add(normal(todo.text));
  }
  return out;
}

const normal = sameWords;

/** A typed line as it goes on the page: a log entry's time in the time column, a to-do's "!" in the margin. */
type Typed = { text: string; time?: string; priority?: Priority };

/**
 * Type lines onto the day's pages, each on the next free line of its section after anything
 * already there (so they keep their order), going onto a continuation page when they're full.
 * Answers each line's anchor, the way parse.ts will know it.
 */
async function typeLines(userId: string, date: string, section: 'todo' | 'log', texts: Typed[]) {
  const { notebook } = await openDay(userId, date);
  let pages = await loadDayPages(userId, notebook, date);
  const now = Date.now();
  const placed: Record<string, TextElement[]> = {};
  const anchors: string[] = [];
  let index = 0;
  let pageAt = 0;
  while (index < texts.length) {
    if (pageAt >= pages.length) {
      const extra = await addDayPage(userId, notebook, date, true);
      pages = [...pages, await loadPage(userId, notebook, extra)];
    }
    const page = pages[pageAt];
    const layout = layoutOf(page.record);
    let next = nextFreeRow([...page.elements, ...(placed[page.record.id] ?? [])], layout, section);
    while (index < texts.length && next !== null && next < layout[section].rows) {
      const y = typedTop(layout, section, next, TYPED_SIZE);
      const item = texts[index];
      const box = (x: number, w: number, text: string): TextElement => ({
        id: newId(), kind: 'text', x, y, w, h: TYPED_SIZE * LINE_HEIGHT, rot: 0,
        text, size: TYPED_SIZE, color: INK, font: 'sans', createdAt: now + index, updatedAt: now + index,
      });
      const right = page.record.w - 24;
      const out = placed[page.record.id] ??= [];
      const first = out.length;
      if (section === 'todo') {
        out.push(box(layout.todo.textX, right - layout.todo.textX, item.text));
        if (item.priority) out.push(bangBox(item.priority, y + (TYPED_SIZE * LINE_HEIGHT) / 2, now));
      } else {
        const words = layout.log.gutter + 6;
        if (item.time) {
          const size = timeSize(item.time, TYPED_SIZE);
          out.push({ ...box(layout.log.textX, layout.log.gutter - layout.log.textX + 4, item.time), size, h: size * LINE_HEIGHT, y: typedTop(layout, section, next, size) });
        }
        out.push(box(words, right - words, item.text));
      }
      anchors.push(`${out[first].id}.0`);
      index += 1;
      next += 1;
    }
    pageAt += 1;
  }
  for (const [page, elements] of Object.entries(placed)) {
    await syncPage(userId, notebook, page, Number.MAX_SAFE_INTEGER, elements, now);
    await readPage(userId, notebook, page, true).catch(() => {});
  }
  return anchors;
}

/** The size a time is typed at: smaller for "11:30-12:15" and the like, so it stays on one line of the time column. */
function timeSize(text: string, most: number) {
  const em = [...text].reduce((sum, c) => sum + (c === 'm' ? 0.88 : c === ':' ? 0.28 : c === '-' ? 0.42 : 0.56), 0);
  return Math.max(7, Math.min(most, Math.floor((60 / Math.max(em, 1)) * 2) / 2));
}

/** "!" or "!!" in the margin, left of a to-do's box and level with its words. */
const bangBox = (priority: Priority, middle: number, now: number): TextElement => ({
  id: newId(), kind: 'text', x: 14, y: middle - (TYPED_SIZE * LINE_HEIGHT) / 2, w: 15, h: TYPED_SIZE * LINE_HEIGHT, rot: 0,
  text: '!'.repeat(priority), size: TYPED_SIZE, color: URGENT, font: 'sans', bold: true, createdAt: now, updatedAt: now,
});

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_CHARS);

export async function addTodo(userId: string, date: string, text: string) {
  const line = clean(text);
  if (!line) return;
  const { priority, rest } = parsePriority(line);
  await typeLines(userId, date, 'todo', [{ text: rest, priority }]);
}

/** Times as they're written before an entry: "2:15", "1:55-2:15", or "-2:15" for something finished then. */
export const isTimes = (text: string) => text.length <= 20 && parseClock(text, true)?.rest === '';

/** A log entry typed in, with the times it's for as the person sees them, the to-do it was for, and whether it was a break. */
export async function addLog(userId: string, date: string, text: string, clock: string, todo: string | null = null, rest?: boolean) {
  const line = clean(text);
  if (!line) return;
  // A time typed at the start wins over the time it was typed.
  const typed = parseClock(line);
  const time = typed ? line.slice(0, line.length - typed.rest.length).trim() : isTimes(clock) ? clock.trim() : '';
  const [anchor] = await typeLines(userId, date, 'log', [{ time, text: time && typed ? typed.rest : line }]);
  if (todo && anchor) await setTie(userId, date, anchor, todo);
  if (rest !== undefined && anchor) await setBreak(userId, date, anchor, rest);
}

/** Put right when an entry was (`times` as `isTimes` has them), and whether it was a break. */
export async function setTimes(userId: string, date: string, ref: ItemRef, times: string, rest?: boolean) {
  const entry = (await findItem(userId, date, ref))?.entry;
  if (!entry || !isTimes(times)) return false;
  if (rest !== undefined) await setBreak(userId, date, entry.anchor, rest);
  return fixText(userId, date, ref, `${times.trim()} ${entry.text}`);
}

/** Tie a log entry to one of the day's to-dos, or (`todo` null) untie it. */
export async function tieEntry(userId: string, date: string, entry: string, todo: string | null) {
  const day = await getDay(userId, date);
  if (!day.log.some((item) => item.anchor === entry)) return false;
  if (todo && !day.todos.some((item) => item.anchor === todo)) return false;
  await setTie(userId, date, entry, todo);
  return true;
}

const sameRef = (a: ItemRef, b: ItemRef) => a.page === b.page && ('ink' in a ? 'ink' in b && a.ink === b.ink : 'text' in b && a.text === b.text && a.line === b.line);

export function cleanRef(raw: unknown): ItemRef | null {
  const r = raw as { page?: unknown; ink?: unknown; text?: unknown; line?: unknown } | null;
  if (!r || typeof r.page !== 'string' || r.page.length > 64) return null;
  if (typeof r.ink === 'string' && r.ink.length <= 20_000) return { page: r.page, ink: r.ink };
  if (typeof r.text === 'string' && r.text.length <= 64 && Number.isInteger(r.line) && (r.line as number) >= 0) return { page: r.page, text: r.text, line: r.line as number };
  return null;
}

async function findItem(userId: string, date: string, ref: ItemRef) {
  const notebook = await findWorklog(userId);
  if (!notebook) return null;
  const pages = await loadDayPages(userId, notebook.id, date);
  const parsed = parseLoaded(pages, date);
  const todo = parsed.todos.find((item) => item.refs.some((held) => sameRef(held, ref)));
  const entry = todo ? undefined : parsed.log.find((item) => item.refs.some((held) => sameRef(held, ref)));
  return { notebook: notebook.id, pages, todo, entry };
}

/** Where a mark goes in a to-do's box: in its row's box, or level with the writing when that's off the printed lines. */
function boxFor(page: LoadedPage, todo: Todo) {
  const layout = layoutOf(page.record);
  const box = todoBoxCentre(layout, rowAt(layout, 'todo', todo.y));
  return { x: box.x, y: Math.abs(box.y - todo.y) <= layout.todo.rowH * 0.6 ? box.y : todo.y };
}

const markStroke = (shape: number[][], at: { x: number; y: number }, now: number): StrokeElement => ({
  id: newId(), kind: 'stroke', style: 'ball', color: TICK, width: 1.8, p: packPoints(shape.flatMap(([dx, dy]) => [at.x + dx, at.y + dy, 0.5])), createdAt: now, updatedAt: now,
});
const TICK_SHAPE = [[-3.6, 0.2], [-2.4, 1.6], [-1, 3.2], [1.2, 0], [3.2, -2.8], [4.6, -4.8]];
const CHEVRON_SHAPE = [[-2.6, -4.4], [-0.4, -2.2], [1.8, 0], [-0.4, 2.2], [-2.6, 4.4]];

/** Tick a to-do (a tick in its box, as if drawn there) or untick it (its ticks and strike-throughs go). */
export async function setDone(userId: string, date: string, ref: ItemRef, done: boolean) {
  const found = await findItem(userId, date, ref);
  const todo = found?.todo;
  if (!found || !todo || todo.done === done) return false;
  const page = found.pages.find((held) => held.record.id === todo.page)!;
  const now = Date.now();
  const changes: PageElement[] = done
    ? [markStroke(TICK_SHAPE, boxFor(page, todo), now)]
    : page.elements.filter((element) => todo.doneBy.includes(element.id)).map((element) => ({ ...element, deleted: true, updatedAt: now }) as PageElement);
  await syncPage(userId, found.notebook, page.record.id, Number.MAX_SAFE_INTEGER, changes, now);
  await readPage(userId, found.notebook, page.record.id, true).catch(() => {});
  return true;
}

/** Say how much a to-do matters: "!" or "!!" in the margin beside it, in place of any mark already saying so. */
export async function setPriority(userId: string, date: string, ref: ItemRef, priority: Priority) {
  let found = await findItem(userId, date, ref);
  if (!found?.todo) return false;
  if (found.todo.bangs.words) {
    // Written with the to-do ("!! Call Sam"): out of its words, so the margin is the one place that says it.
    await fixText(userId, date, ref, found.todo.text);
    found = await findItem(userId, date, ref);
    if (!found?.todo) return false;
  }
  const { todo } = found;
  const page = found.pages.find((held) => held.record.id === todo.page)!;
  const now = Date.now();
  const old = new Set([...todo.bangs.strokes, ...todo.bangs.refs.flatMap((held) => ('text' in held ? [held.text] : []))]);
  const changes = page.elements.filter((element) => old.has(element.id)).map((element) => ({ ...element, deleted: true, updatedAt: now }) as PageElement);
  if (priority) changes.push(bangBox(priority, todo.y, now));
  if (changes.length) await syncPage(userId, found.notebook, page.record.id, Number.MAX_SAFE_INTEGER, changes, now);
  return true;
}

/** What marks a to-do as moved to `to` on its page: a ">" in its box (unless there is one), and "→ Dec 19" after it. */
function moveMarks(page: LoadedPage, todo: Todo, to: string, now: number): PageElement[] {
  const out: PageElement[] = [];
  if (!todo.movedBy.length) out.push(markStroke(CHEVRON_SHAPE, boxFor(page, todo), now));
  const label = moveLabel(to);
  const held = todo.moveRef && 'text' in todo.moveRef ? page.elements.find((e): e is TextElement => e.kind === 'text' && e.id === (todo.moveRef as { text: string }).text) : undefined;
  if (held) out.push({ ...held, text: label, updatedAt: now });
  else {
    const layout = layoutOf(page.record);
    const right = page.record.w - 24;
    const w = 58;
    const x = Math.min(right - w, todo.box.x + todo.box.w + 10);
    out.push({
      id: newId(), kind: 'text', x, y: typedTop(layout, 'todo', rowAt(layout, 'todo', todo.y), STAMP_SIZE), w, h: STAMP_SIZE * LINE_HEIGHT, rot: 0,
      text: label, size: STAMP_SIZE, color: TICK, font: 'sans', createdAt: now, updatedAt: now,
    });
  }
  return out;
}

/** Move open to-dos from `date` to `to`: written onto that day, and marked as moved where they were. */
async function moveTodos(userId: string, date: string, todos: Todo[], to: string) {
  const notebook = await findWorklog(userId);
  if (!notebook || !todos.length) return 0;
  const there = parseLoaded(await loadDayPages(userId, notebook.id, to), to).todos;
  const have = new Set(there.map((todo) => normal(todo.text)));
  const fresh = todos.map(({ text, priority }) => ({ text: clean(text), priority })).filter(({ text }) => text && !have.has(normal(text)));
  if (fresh.length) await typeLines(userId, to, 'todo', fresh);
  const pages = await loadDayPages(userId, notebook.id, date);
  const now = Date.now();
  const changes = new Map<string, PageElement[]>();
  for (const todo of todos) {
    const page = pages.find((held) => held.record.id === todo.page);
    if (page) changes.set(page.record.id, [...(changes.get(page.record.id) ?? []), ...moveMarks(page, todo, to, now)]);
  }
  for (const [page, elements] of changes) {
    await syncPage(userId, notebook.id, page, Number.MAX_SAFE_INTEGER, elements, now);
    await readPage(userId, notebook.id, page, true).catch(() => {});
  }
  return todos.length;
}

/** Put a to-do off to another day. */
export async function moveTodo(userId: string, date: string, ref: ItemRef, to: string) {
  if (to === date) return false;
  const found = await findItem(userId, date, ref);
  if (!found?.todo || found.todo.done || !found.todo.text) return false;
  return (await moveTodos(userId, date, [found.todo], to)) > 0;
}

/** Bring the last day's unfinished to-dos onto this one, marking them as moved there. */
export async function carryOver(userId: string, date: string) {
  const day = await getDay(userId, date);
  const notebook = await findWorklog(userId);
  if (!day.carry || !notebook) return 0;
  const from = day.carry.from;
  const open = leftOpen(parseLoaded(await loadDayPages(userId, notebook.id, from), from).todos);
  return moveTodos(userId, from, open, date);
}

// ── Notes, and to-dos that come round again ──────────────────────────────────

/** A note on one of the day's to-dos (how it ended), or none. */
export async function noteTodo(userId: string, date: string, anchor: string, text: string) {
  if (text.trim() && !(await getDay(userId, date)).todos.some((todo) => todo.anchor === anchor)) return false;
  await setNote(userId, date, anchor, text);
  return true;
}

/** Keep why something was taken off (`removeItem`), with the day it was decided on. */
export const noteDropped = (userId: string, date: string, dropped: Omit<Dropped, 'at'>) => setDropped(userId, date, dropped);

/** Write repeats onto a day, less any it already has. */
async function putOn(userId: string, date: string, repeats: Repeat[]) {
  const notebook = await findWorklog(userId);
  const there = notebook ? parseLoaded(await loadDayPages(userId, notebook.id, date), date).todos : [];
  const have = new Set(there.map((todo) => normal(todo.text)));
  const fresh = repeats.filter((repeat) => !have.has(normal(repeat.text)));
  if (fresh.length) await typeLines(userId, date, 'todo', fresh.map(({ text, priority }) => ({ text, priority })));
  return fresh.length;
}

/** Write what's due today onto today's page, once: a to-do taken off again stays off until it's next due. */
export async function putDue(userId: string, today: string) {
  const { due, release } = await claimDue(userId, today);
  if (!due.length) return 0;
  try {
    return await putOn(userId, today, due);
  } catch (error) {
    await release();
    throw error;
  }
}

/** Put one on a day by hand, whether it's due or not. */
export async function putRepeat(userId: string, id: string, date: string) {
  const repeat = await changeRepeat(userId, id, { last: date });
  if (!repeat) return false;
  await putOn(userId, date, [repeat]);
  return true;
}

export async function saveRepeat(userId: string, text: string, every: Every, last?: string) {
  const { priority, rest } = parsePriority(clean(text));
  return rest ? addRepeat(userId, { text: rest, every, priority, last }) : null;
}

export async function editRepeat(userId: string, id: string, next: { text?: string; every?: Every }) {
  const written = next.text ? parsePriority(clean(next.text)) : null;
  return changeRepeat(userId, id, { every: next.every, ...(written ? { text: written.rest, priority: written.priority } : {}) });
}

/** The to-dos that come round again, the monthly ones with the day they were done in `date`'s month. */
export async function repeatsAt(userId: string, date: string): Promise<RepeatNow[]> {
  const repeats: RepeatNow[] = await readRepeats(userId);
  const month = date.slice(0, 7);
  const waiting = new Map(repeats.filter((r) => r.every === 'monthly' && r.last && r.last.slice(0, 7) >= month).map((r) => [normal(r.text), r]));
  const notebook = waiting.size ? await findWorklog(userId) : null;
  if (!notebook) return repeats;
  // Read off the pages, so one ticked with the pencil counts.
  const all = await pagesOf(userId, notebook.id);
  for (const day of daysOf(all).filter((d) => d.startsWith(month))) {
    if (!waiting.size) break;
    const { todos } = parseLoaded(await Promise.all(dayPages(all, day).map((page) => loadPage(userId, notebook.id, page))), day);
    for (const todo of todos) {
      const repeat = todo.done ? waiting.get(normal(todo.text)) : undefined;
      if (!repeat) continue;
      repeat.doneOn = day;
      waiting.delete(normal(todo.text));
    }
  }
  return repeats;
}

/** What was taken off a page, to put it back: the writing itself, and what it read as. */
export type Removed = { page: string; elements: PageElement[]; readings: { ids: string[]; text: string }[] };

/**
 * Take a to-do or a log entry off its page: its writing, and the ticks, strike-throughs, "!", ">"
 * and "→ Dec 19" that go with it. A line of a longer text box is emptied, so the lines under it stay
 * where they are. Deleting leaves only a tombstone in Notes, so what's needed to undo it goes back
 * with the answer (one part a page) and `restoreItem` takes it.
 */
export async function removeItem(userId: string, date: string, ref: ItemRef): Promise<Removed[] | null> {
  const found = await findItem(userId, date, ref);
  const item = found?.todo ?? found?.entry;
  if (!found || !item) return null;
  const refs = found.todo ? [...item.refs, ...(found.todo.moveRef ? [found.todo.moveRef] : []), ...found.todo.bangs.refs] : item.refs;
  const marks = found.todo ? [...found.todo.doneBy, ...found.todo.movedBy, ...found.todo.bangs.strokes] : found.entry!.struckBy;
  const now = Date.now();
  const out: Removed[] = [];
  for (const page of found.pages) {
    const here = refs.filter((held) => held.page === page.record.id);
    if (!here.length) continue;
    const inkKeys = here.flatMap((held) => ('ink' in held ? [held.ink] : []));
    const strokes = new Set([...inkKeys.flatMap(idsOfKey), ...marks]);
    const before = page.elements.filter((element) => strokes.has(element.id) || here.some((held) => 'text' in held && held.text === element.id));
    const changes = before.map((element) => {
      if (element.kind === 'text' && !strokes.has(element.id)) {
        const lines = element.text.split('\n');
        for (const held of here) if ('text' in held && held.text === element.id && held.line < lines.length) lines[held.line] = '';
        const text = lines.join('\n');
        if (text.trim()) return { ...element, text, updatedAt: now };
      }
      return { ...element, deleted: true, updatedAt: now };
    });
    const readings = inkKeys.map((key) => ({ ids: idsOfKey(key), text: page.day.lines.find((line) => line.key === key)?.text ?? '' }));
    await syncPage(userId, found.notebook, page.record.id, Number.MAX_SAFE_INTEGER, changes, now);
    await readPage(userId, found.notebook, page.record.id, true).catch(() => {});
    out.push({ page: page.record.id, elements: before, readings });
  }
  return out;
}

/** What `removeItem` answered with, back from the browser. The elements are checked by Notes as it takes them. */
export function cleanRemoved(raw: unknown): Removed[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) return null;
  const out: Removed[] = [];
  for (const part of raw as { page?: unknown; elements?: unknown; readings?: unknown }[]) {
    if (!part || typeof part.page !== 'string' || part.page.length > 64) return null;
    if (!Array.isArray(part.elements) || part.elements.length > MAX_REMOVED || !Array.isArray(part.readings) || part.readings.length > MAX_REMOVED) return null;
    const readings = part.readings.filter((r): r is Removed['readings'][number] => !!r && typeof r.text === 'string' && Array.isArray(r.ids) && r.ids.every((id: unknown) => typeof id === 'string'))
      .map((r) => ({ ids: r.ids, text: r.text.slice(0, MAX_ITEM_CHARS) }));
    out.push({ page: part.page, elements: part.elements.filter((e) => e && typeof e === 'object') as PageElement[], readings });
  }
  return out;
}

/** Put back what `removeItem` took off a day's pages, still reading as it did (corrections and all). */
export async function restoreItem(userId: string, date: string, removed: Removed[]) {
  const notebook = await findWorklog(userId);
  if (!notebook) return false;
  const held = new Set(dayPages(await pagesOf(userId, notebook.id), date).map((page) => page.id));
  if (!removed.every((part) => held.has(part.page))) return false;
  // Newer than the tombstones, or they'd win.
  const now = Date.now() + 1;
  for (const { page, elements, readings } of removed) {
    const back = elements.map((element) => ({ ...element, deleted: false, updatedAt: now }));
    const { changed } = await syncPage(userId, notebook.id, page, Number.MAX_SAFE_INTEGER, back, now);
    if (!changed) return false;
    // The strokes are newer, so the reader would take them for new writing: say what they read as.
    const strokes = new Map((await readPageFile(userId, notebook.id, page)).elements.filter(isPen).map((stroke) => [stroke.id, stroke]));
    const stamps = new Map([...strokes.values()].map((stroke) => [stroke.id, stroke.updatedAt]));
    await addInkLines(userId, notebook.id, page, readings.filter(({ ids }) => ids.length && ids.every((id) => strokes.has(id))).map(({ ids, text }) => {
      const box = boundsOf(ids.flatMap((id) => unpackPoints(strokes.get(id)!.p)));
      return { key: lineKey({ ids }, stamps), text, box };
    }), now);
    await readPage(userId, notebook.id, page, true).catch(() => {});
  }
  return true;
}

/**
 * Put right what an item says: the whole line, as it should read ("9:30 standup"). When the
 * time was written as a piece of its own (in the log's time column, or stamped there by Notes),
 * it stays in that piece and the words go in the rest; otherwise it all goes in the first piece
 * and the others are emptied.
 */
export async function fixText(userId: string, date: string, ref: ItemRef, text: string) {
  const found = await findItem(userId, date, ref);
  const item: Todo | LogEntry | undefined = found?.todo ?? found?.entry;
  if (!found || !item) return false;
  const line = text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_CHARS);
  const refs = item.refs;
  const writes = new Map<ItemRef, string>(refs.map((held) => [held, '']));
  const readOf = (held: ItemRef) => {
    const page = found.pages.find((p) => p.record.id === held.page);
    if (!page) return '';
    if ('ink' in held) return page.day.lines.find((l) => l.key === held.ink)?.text ?? '';
    return page.day.texts.find((t) => t.id === held.text)?.text.split('\n')[held.line] ?? '';
  };
  // The first piece is the time when it's in the time column, or reads as nothing but a time.
  const inTimeColumn = (held: ItemRef) => {
    const page = found.pages.find((p) => p.record.id === held.page);
    if (!page) return false;
    const box = 'ink' in held ? page.day.lines.find((l) => l.key === held.ink)?.box : page.day.texts.find((t) => t.id === held.text);
    const text = 'ink' in held ? undefined : page.day.texts.find((t) => t.id === held.text)?.text;
    const width = box && 'w' in box ? Math.min(box.w, text ? text.length * 7 : box.w) : 0;
    return !!box && box.x + width / 2 < worklogLayout(page.record.w, page.record.h).log.gutter;
  };
  const timeOnly = refs.length > 1 && !!found.entry && (inTimeColumn(refs[0]) || parseClock(readOf(refs[0]), true)?.rest === '');
  const timed = parseClock(line, timeOnly);
  if (timeOnly && timed) {
    writes.set(refs[0], line.slice(0, line.length - timed.rest.length).trim());
    writes.set(refs[1], timed.rest);
  } else if (timeOnly) writes.set(refs[1], line); // The time taken out: the words stay beside where it was.
  else writes.set(refs[0], line);

  const now = Date.now();
  const edits = new Map<string, PageElement[]>();
  for (const [held, value] of writes) {
    if ('ink' in held) {
      await editInkLine(userId, found.notebook, held.page, held.ink, value, now);
      continue;
    }
    const page = found.pages.find((p) => p.record.id === held.page);
    const element = page?.elements.find((e): e is TextElement => e.id === held.text && e.kind === 'text');
    if (!element) continue;
    const pending = edits.get(held.page) ?? [];
    const current = (pending.find((e) => e.id === element.id) as TextElement | undefined) ?? element;
    const lines = current.text.split('\n');
    lines[held.line] = value;
    const next = lines.join('\n');
    // A time typed in the time column stays on one line there, sitting where it did.
    const size = timeOnly && held === refs[0] && lines.length === 1 && !current.md ? timeSize(next, Math.max(STAMP_SIZE, current.size)) : current.size;
    const fitted = size === current.size ? {} : { size, h: size * LINE_HEIGHT, y: current.y + (current.size - size) * LINE_HEIGHT };
    const updated = next.trim() ? { ...current, ...fitted, text: next, updatedAt: now } : { ...current, deleted: true, updatedAt: now };
    edits.set(held.page, [...pending.filter((e) => e.id !== element.id), updated as PageElement]);
  }
  for (const [page, changes] of edits) {
    await syncPage(userId, found.notebook, page, Number.MAX_SAFE_INTEGER, changes, now);
    await readPage(userId, found.notebook, page, true).catch(() => {});
  }
  return true;
}
