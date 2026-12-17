import crypto from 'crypto';
import { localToday } from '@/lib/habits/dates';
import { packPoints, unpackPoints } from '@/lib/notes/geometry';
import { readPage } from '@/lib/notes/ink-text';
import { orderBetween, type LibraryRecord, type Notebook, type PageElement, type PageRecord, type StrokeElement, type TextElement } from '@/lib/notes/items';
import { readerStatus } from '@/lib/notes/recognizer';
import { editInkLine, readBookItems, readInkText, readLibrary, readPageFile, syncBook, syncLibrary, syncPage } from '@/lib/notes/store';
import { splitWorklogInk } from './ink';
import { rowAt, sectionAt, todoBoxCentre, WORKLOG_PAGE, worklogLayout, type WorklogLayout } from './layout';
import { parseClock, parseDay, type DayPage, type ItemRef, type LogEntry, type ParsedDay, type Todo } from './parse';

// The work log on the server: a notebook in Notes with a page a day (more when a day runs
// over), read into to-dos and log entries. Everything the formatted view changes goes onto the
// pages themselves, as a Notes device would put it there: a to-do typed on the computer is a
// text box on the next free to-do line, ticking one draws a tick in its box, and a correction
// to what the reader made of some writing is kept with that writing's reading. So the pages
// stay the one record, and the iPad shows whatever was done from the computer.

const NOTEBOOK_TITLE = 'Work log';
const INK = '#1f2937';
const TICK = '#2563eb';
const TYPED_SIZE = 13;
const LINE_HEIGHT = 1.3;
export const MAX_ITEM_CHARS = 300;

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

/** Every day that has a page, newest first. */
export const daysOf = (pages: PageRecord[]) => [...new Set(pages.map(pageDay))].sort().reverse();

/** A new page for `date`: at its place among the days, after any pages that day already has. */
async function addDayPage(userId: string, notebook: string, date: string, heading: boolean) {
  const pages = await pagesOf(userId, notebook);
  const before = pages.filter((page) => pageDay(page) <= date).pop();
  const after = before ? pages[pages.indexOf(before) + 1] : pages[0];
  const now = Date.now();
  const page: PageRecord = {
    id: newId(), kind: 'page', order: orderBetween(before?.order, after?.order), ...WORKLOG_PAGE, template: 'worklog', paper: '#ffffff',
    title: titleFor(date), day: date, createdAt: now, updatedAt: now,
  };
  await syncBook(userId, notebook, Number.MAX_SAFE_INTEGER, [page], now);
  if (heading) {
    const layout = worklogLayout(page.w, page.h);
    const size = layout.heading.size;
    const text: TextElement = {
      id: newId(), kind: 'text', x: layout.heading.x, y: layout.heading.y, w: page.w - layout.heading.x * 2, h: size * LINE_HEIGHT, rot: 0,
      text: headingFor(date), size, color: INK, font: 'sans', bold: true, createdAt: now, updatedAt: now,
    };
    await syncPage(userId, notebook, page.id, Number.MAX_SAFE_INTEGER, [text], now);
  }
  return page;
}

/** The first page for a day, made (with the work log itself, the first time) if there isn't one. */
export async function openDay(userId: string, date: string) {
  const notebook = await ensureWorklog(userId);
  const held = (await pagesOf(userId, notebook)).find((page) => pageDay(page) === date);
  return { notebook, page: held ?? await addDayPage(userId, notebook, date, true) };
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
  const strokes = elements
    .filter((element): element is StrokeElement => element.kind === 'stroke' && (element.style === 'ball' || element.style === 'fountain' || element.style === 'brush'))
    .map((stroke) => ({ id: stroke.id, pts: unpackPoints(stroke.p), width: stroke.width, createdAt: stroke.createdAt }));
  const texts = elements
    .filter((element): element is TextElement => element.kind === 'text')
    .map(({ id, x, y, w, h, text, size, createdAt }) => ({ id, x, y, w, h, text, size, createdAt }));
  const lines = (read?.lines ?? []).map((line, i) => ({ text: line.text, box: line.box, key: read?.keys?.[i] ?? '' })).filter((line) => line.key);
  return { record, elements, day: { id: record.id, w: record.w, h: record.h, strokes, lines, texts }, stale: (read?.pageSeq ?? 0) < seq };
}

async function loadDayPages(userId: string, notebook: string, date: string) {
  const pages = (await pagesOf(userId, notebook)).filter((page) => pageDay(page) === date);
  return Promise.all(pages.map((page) => loadPage(userId, notebook, page)));
}

export type WorklogDay = ParsedDay & {
  notebook: string | null;
  date: string;
  pages: { id: string; number: number }[];
  /** Writing on these pages hasn't been read yet: it's being read now. */
  reading: boolean;
  reader: { state: string; problem: string };
  days: string[];
  /** Unfinished to-dos on the last day before this one, to bring forward. */
  carry: { from: string; todos: string[] } | null;
};

/** A day of the log, read. Starts reading any writing that hasn't been, and says so. */
export async function getDay(userId: string, date: string): Promise<WorklogDay> {
  const reader = readerStatus();
  const notebook = await findWorklog(userId);
  if (!notebook) return { notebook: null, date, pages: [], todos: [], log: [], reading: false, reader, days: [], carry: null };
  const all = await pagesOf(userId, notebook.id);
  const days = daysOf(all);
  const loaded = await loadDayPages(userId, notebook.id, date);
  for (const page of loaded) if (page.stale) readSoon(userId, notebook.id, page.record.id);
  const parsed = parseDay(loaded.map((page) => page.day));

  const earlier = days.find((day) => day < date);
  let carry: WorklogDay['carry'] = null;
  if (earlier) {
    const open = parseDay((await loadDayPages(userId, notebook.id, earlier)).map((page) => page.day)).todos.filter((todo) => !todo.done && todo.text);
    const have = new Set(parsed.todos.map((todo) => normal(todo.text)));
    const missing = open.map((todo) => todo.text).filter((text) => !have.has(normal(text)));
    if (missing.length) carry = { from: earlier, todos: missing };
  }
  return {
    notebook: notebook.id, date, ...parsed,
    pages: loaded.map((page) => ({ id: page.record.id, number: all.findIndex((held) => held.id === page.record.id) + 1 })),
    reading: loaded.some((page) => page.stale) && reader.state !== 'unavailable',
    reader, days, carry,
  };
}

const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The rows of a section that have anything on them: writing, or a typed box. */
function usedRows(page: LoadedPage, layout: WorklogLayout, section: 'todo' | 'log') {
  const used = new Set<number>();
  const mark = (y: number) => { if (sectionAt(layout, y) === section) used.add(rowAt(layout, section, y)); };
  const { words, flats } = splitWorklogInk(page.day.strokes, layout);
  for (const stroke of [...words, ...flats]) {
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 1; i < stroke.pts.length; i += 3) { top = Math.min(top, stroke.pts[i]); bottom = Math.max(bottom, stroke.pts[i]); }
    mark((top + bottom) / 2);
  }
  for (const text of page.day.texts) {
    const lines = Math.max(1, text.text.split('\n').length);
    for (let i = 0; i < lines; i++) mark(text.y + (i + 0.5) * text.size * LINE_HEIGHT);
  }
  return used;
}

/** A typed line as it goes on the page: a log entry's time in the time column, its words after it. */
type Typed = string | { time: string; text: string };

/**
 * Type lines onto the day's pages, each on the next free line of its section after anything
 * already there (so they keep their order), going onto a new page for the day when it's full.
 */
async function typeLines(userId: string, date: string, section: 'todo' | 'log', texts: Typed[]) {
  const { notebook } = await openDay(userId, date);
  let pages = await loadDayPages(userId, notebook, date);
  const now = Date.now();
  const placed: Record<string, TextElement[]> = {};
  let index = 0;
  let pageAt = 0;
  while (index < texts.length) {
    if (pageAt >= pages.length) {
      const extra = await addDayPage(userId, notebook, date, false);
      pages = [...pages, await loadPage(userId, notebook, extra)];
    }
    const page = pages[pageAt];
    const layout = worklogLayout(page.record.w, page.record.h);
    const rows = layout[section];
    const used = usedRows(page, layout, section);
    let next = used.size ? Math.max(...used) + 1 : 0;
    while (index < texts.length && next < rows.rows) {
      const top = rows.top + rows.rowH * next;
      const h = TYPED_SIZE * LINE_HEIGHT;
      const y = top + rows.rowH - h - 2;
      const item = texts[index];
      const box = (x: number, w: number, text: string): TextElement => ({
        id: newId(), kind: 'text', x, y, w, h, rot: 0, text, size: TYPED_SIZE, color: INK, font: 'sans', createdAt: now + index, updatedAt: now + index,
      });
      const right = page.record.w - 24;
      const out = placed[page.record.id] ??= [];
      if (section === 'todo') out.push(box(layout.todo.textX, right - layout.todo.textX, typeof item === 'string' ? item : item.text));
      else {
        const words = layout.log.gutter + 6;
        if (typeof item !== 'string' && item.time) out.push(box(layout.log.textX, layout.log.gutter - layout.log.textX + 6, item.time));
        out.push(box(words, right - words, typeof item === 'string' ? item : item.text));
      }
      index += 1;
      next += 1;
    }
    pageAt += 1;
  }
  for (const [page, elements] of Object.entries(placed)) {
    await syncPage(userId, notebook, page, Number.MAX_SAFE_INTEGER, elements, now);
    await readPage(userId, notebook, page, true).catch(() => {});
  }
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_CHARS);

export async function addTodo(userId: string, date: string, text: string) {
  const line = clean(text);
  if (line) await typeLines(userId, date, 'todo', [line]);
}

/** A log entry typed in, with the time it's for as the person sees it ("2:15"). */
export async function addLog(userId: string, date: string, text: string, clock: string) {
  const line = clean(text);
  if (!line) return;
  // A time typed at the start wins over the time it was typed.
  const typed = parseClock(line);
  const time = typed ? line.slice(0, line.length - typed.rest.length).trim() : /^\d{1,2}:\d{2}(\s?[ap]m)?$/i.test(clock.trim()) ? clock.trim() : '';
  await typeLines(userId, date, 'log', [time ? { time, text: typed ? typed.rest : line } : line]);
}

/** Bring the last day's unfinished to-dos onto this one. */
export async function carryOver(userId: string, date: string) {
  const day = await getDay(userId, date);
  if (!day.carry?.todos.length) return 0;
  await typeLines(userId, date, 'todo', day.carry.todos.map(clean).filter(Boolean));
  return day.carry.todos.length;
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
  const parsed = parseDay(pages.map((page) => page.day));
  const todo = parsed.todos.find((item) => item.refs.some((held) => sameRef(held, ref)));
  const entry = todo ? undefined : parsed.log.find((item) => item.refs.some((held) => sameRef(held, ref)));
  return { notebook: notebook.id, pages, todo, entry };
}

/** Tick a to-do (a tick in its box, as if drawn there) or untick it (its ticks and strike-throughs go). */
export async function setDone(userId: string, date: string, ref: ItemRef, done: boolean) {
  const found = await findItem(userId, date, ref);
  const todo = found?.todo;
  if (!found || !todo || todo.done === done) return false;
  const page = found.pages.find((held) => held.record.id === todo.page)!;
  const now = Date.now();
  let changes: PageElement[];
  if (done) {
    const layout = worklogLayout(page.record.w, page.record.h);
    const box = todoBoxCentre(layout, rowAt(layout, 'todo', todo.y));
    // In its row's box, or level with the writing when that's off the printed lines.
    const y = Math.abs(box.y - todo.y) <= layout.todo.rowH * 0.6 ? box.y : todo.y;
    const pts = [[-3.6, 0.2], [-2.4, 1.6], [-1, 3.2], [1.2, 0], [3.2, -2.8], [4.6, -4.8]].flatMap(([dx, dy]) => [box.x + dx, y + dy, 0.5]);
    changes = [{ id: newId(), kind: 'stroke', style: 'ball', color: TICK, width: 1.8, p: packPoints(pts), createdAt: now, updatedAt: now }];
  } else {
    changes = page.elements
      .filter((element) => todo.doneBy.includes(element.id))
      .map((element) => ({ ...element, deleted: true, updatedAt: now }) as PageElement);
  }
  await syncPage(userId, found.notebook, page.record.id, Number.MAX_SAFE_INTEGER, changes, now);
  await readPage(userId, found.notebook, page.record.id, true).catch(() => {});
  return true;
}

/**
 * Put right what an item says: the whole line, as it should read ("9:30 standup"). When the
 * time was written as a piece of its own (in the log's time column), it stays in that piece and
 * the words go in the rest; otherwise it all goes in the first piece and the others are emptied.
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
    const updated = next.trim() ? { ...current, text: next, updatedAt: now } : { ...current, deleted: true, updatedAt: now };
    edits.set(held.page, [...pending.filter((e) => e.id !== element.id), updated as PageElement]);
  }
  for (const [page, changes] of edits) {
    await syncPage(userId, found.notebook, page, Number.MAX_SAFE_INTEGER, changes, now);
    await readPage(userId, found.notebook, page, true).catch(() => {});
  }
  return true;
}
