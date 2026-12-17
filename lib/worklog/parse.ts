import type { Box } from '@/lib/notes/geometry';
import { splitWorklogInk } from './ink';
import { sectionAt, worklogLayout, type WorklogLayout } from './layout';

// A day of the work log, read off its pages: the to-dos, ticked or struck through or not, and
// the log, an entry a line, each with the time it was written down (or the time written at its
// start, "9:30 standup"). The words come from the server's handwriting reader (one line of text
// per piece of writing, with where it sits), and typed text boxes count the same as writing.

export type DayInkLine = { text: string; box: Box; key: string };
export type DayText = { id: string; x: number; y: number; w: number; h: number; text: string; size: number; createdAt: number };
export type DayStroke = { id: string; pts: number[]; width: number; createdAt: number };
export type DayPage = { id: string; w: number; h: number; strokes: DayStroke[]; lines: DayInkLine[]; texts: DayText[] };

/** Where an item's words came from, to correct them or tick it off. */
export type ItemRef = { page: string; ink: string } | { page: string; text: string; line: number };

/** A time written at the start of an entry, as written: `pm` only when it said so. */
export type Clock = { h: number; m: number; pm?: boolean };

export type Todo = { ref: ItemRef; refs: ItemRef[]; text: string; done: boolean; at: number; doneAt?: number; doneBy: string[]; page: string; y: number; box: Box };
export type LogEntry = { ref: ItemRef; refs: ItemRef[]; text: string; at: number; clock?: Clock; until?: Clock; struck: boolean; page: string; y: number };
export type ParsedDay = { todos: Todo[]; log: LogEntry[] };

/** A log line with no time of its own, written this soon after the one above it, carries that one on. */
const CARRY_ON_MS = 45_000;
const LINE_HEIGHT = 1.3;

type Piece = { ref: ItemRef; text: string; box: Box; at: number; last: number; inkIds: string[] };

/** The stroke ids a reading key was made from ("id@stamp|id@stamp"). */
export const idsOfKey = (key: string) => key.split('|').map((part) => {
  const stamp = part.lastIndexOf('@');
  return stamp > 0 ? part.slice(0, stamp) : part;
}).filter(Boolean);

const CLOCK = /^\s*(\d{1,2})(?:[:.;](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|a|p)?(?=$|[\s\-–—:,])/i;
const COMPACT = /^\s*(\d{3,4})\s*(am|pm|a|p)?(?=$|[\s\-–—,])/i;

function clockFrom(hours: string, minutes: string | undefined, half: string | undefined): Clock | null {
  const h = Number(hours);
  const m = minutes ? Number(minutes) : 0;
  if (h > 23 || m > 59) return null;
  const meridiem = half?.toLowerCase().startsWith('p') ? true : half?.toLowerCase().startsWith('a') ? false : undefined;
  if (meridiem !== undefined && (h < 1 || h > 12)) return null;
  return { h, m, ...(meridiem !== undefined ? { pm: meridiem } : {}) };
}

/**
 * A time at the start of a line ("9:30", "2pm", "14:05", "9:30-10:15"), and the rest of it.
 * A bare number only counts with a colon, am/pm, or when `gutter` says it was written in the
 * time column, so "3 emails" stays words. In the time column the reader often drops the colon
 * ("930"), so three or four digits count there too.
 */
export function parseClock(text: string, gutter = false): { clock: Clock; until?: Clock; rest: string } | null {
  const first = readOne(text, gutter);
  if (!first) return null;
  let rest = text.slice(first.length);
  let until: Clock | undefined;
  const range = /^\s*(?:-|–|—|to)\s*/i.exec(rest);
  if (range) {
    const second = readOne(rest.slice(range[0].length), true);
    if (second) {
      until = second.clock;
      rest = rest.slice(range[0].length + second.length);
    }
  }
  rest = rest.replace(/^\s*(?:[-–—:,|]\s*)?/, '').trim();
  return { clock: first.clock, ...(until ? { until } : {}), rest };
}

function readOne(text: string, gutter: boolean): { clock: Clock; length: number } | null {
  const match = CLOCK.exec(text);
  if (match && (match[2] || match[3] || gutter)) {
    const clock = clockFrom(match[1], match[2], match[3]);
    if (clock) return { clock, length: match[0].length };
  }
  const compact = gutter || /\d{3,4}\s*(am|pm|a|p)\b/i.test(text) ? COMPACT.exec(text) : null;
  if (compact) {
    const digits = compact[1];
    const clock = clockFrom(digits.slice(0, -2), digits.slice(-2), compact[2]);
    if (clock) return { clock, length: compact[0].length };
  }
  return null;
}

const middleY = (box: Box) => box.y + box.h / 2;

/** Pieces of writing on one row of the page, put together left to right. */
function rows(pieces: Piece[]) {
  const sorted = [...pieces].sort((a, b) => middleY(a.box) - middleY(b.box) || a.box.x - b.box.x);
  const out: Piece[][] = [];
  for (const piece of sorted) {
    const row = out[out.length - 1];
    const lead = row?.[0];
    if (lead && Math.abs(middleY(piece.box) - middleY(lead.box)) < Math.min(piece.box.h, lead.box.h) * 0.5) row.push(piece);
    else out.push([piece]);
  }
  return out.map((row) => row.sort((a, b) => a.box.x - b.box.x));
}

function joinBoxes(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** A flat stroke runs through the middle of a piece of writing, not under it. */
function strikes(flat: Box, box: Box) {
  const overlap = Math.min(flat.x + flat.w, box.x + box.w) - Math.max(flat.x, box.x);
  const middle = flat.y + flat.h / 2;
  return overlap >= Math.min(flat.w, box.w) * 0.4 && middle >= box.y + box.h * 0.15 && middle <= box.y + box.h * 0.88;
}

function piecesOf(page: DayPage, layout: WorklogLayout, unit: number) {
  const made = new Map(page.strokes.map((stroke) => [stroke.id, stroke.createdAt]));
  const pieces: Piece[] = [];
  for (const line of page.lines) {
    const ids = idsOfKey(line.key).filter((id) => made.has(id));
    // A line read from strokes that have all gone since: it's out of date, not writing.
    if (!ids.length) continue;
    const times = ids.map((id) => made.get(id)!);
    const text = line.text.trim();
    // Writing the reader couldn't make out still counts if it's word-sized: it can be typed in.
    if (!text && line.box.w < unit * 2) continue;
    pieces.push({ ref: { page: page.id, ink: line.key }, text, box: line.box, at: Math.min(...times), last: Math.max(...times), inkIds: ids });
  }
  for (const element of page.texts) {
    const lineH = element.size * LINE_HEIGHT;
    element.text.split('\n').forEach((raw, i) => {
      const text = raw.trim();
      if (!text) return;
      // Near enough how wide it is: the server can't measure fonts, and it's only to match strike-throughs.
      const box = { x: element.x, y: element.y + i * lineH, w: Math.min(element.w, text.length * element.size * 0.52 + 2), h: lineH };
      pieces.push({ ref: { page: page.id, text: element.id, line: i }, text, box, at: element.createdAt, last: element.createdAt, inkIds: [] });
    });
  }
  return pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) !== 'heading');
}

export function parseDay(pages: DayPage[]): ParsedDay {
  const todos: Todo[] = [];
  const log: LogEntry[] = [];
  for (const page of pages) {
    const layout = worklogLayout(page.w, page.h);
    const { ticks, flats, unit } = splitWorklogInk(page.strokes, layout);
    const made = new Map(page.strokes.map((stroke) => [stroke.id, stroke.createdAt]));
    const pieces = piecesOf(page, layout, unit);
    const inTodo = pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) === 'todo');
    const inLog = pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) === 'log');

    const pageTodos: Todo[] = rows(inTodo).map((row) => {
      const box = joinBoxes(row.map((piece) => piece.box));
      return {
        ref: row[0].ref, refs: row.map((piece) => piece.ref), text: row.map((piece) => piece.text).filter(Boolean).join(' '),
        done: false, at: Math.min(...row.map((piece) => piece.at)), doneBy: [], page: page.id, y: middleY(box), box,
      };
    });
    const markDone = (todo: Todo, stroke: string) => {
      todo.done = true;
      todo.doneBy.push(stroke);
      const at = made.get(stroke);
      if (at !== undefined) todo.doneAt = Math.min(todo.doneAt ?? at, at);
    };
    // A tick goes with the to-do on its row: the nearest, within most of a row's height.
    for (const tick of ticks) {
      const y = middleY(tick.box);
      let best: Todo | null = null;
      for (const todo of pageTodos) {
        const away = Math.abs(todo.y - y);
        if (away <= layout.todo.rowH * 0.8 && (!best || away < Math.abs(best.y - y))) best = todo;
      }
      if (best) markDone(best, tick.id);
    }
    for (const flat of flats) {
      const todo = pageTodos.find((item) => strikes(flat.box, item.box));
      if (todo) markDone(todo, flat.id);
    }
    todos.push(...pageTodos);

    let previous: (LogEntry & { last: number; row: number; box: Box; ink: boolean }) | null = null;
    for (const row of rows(inLog)) {
      const box = joinBoxes(row.map((piece) => piece.box));
      const text = row.map((piece) => piece.text).filter(Boolean).join(' ');
      const gutter = row[0].box.x + row[0].box.w / 2 < layout.log.gutter;
      const timed = parseClock(text, gutter);
      const at = Math.min(...row.map((piece) => piece.at));
      const last = Math.max(...row.map((piece) => piece.last));
      const ink = row.every((piece) => 'ink' in piece.ref);
      const rowIndex = Math.round((middleY(box) - layout.log.top) / layout.log.rowH);
      const struck = flats.some((flat) => strikes(flat.box, box));
      // Carried on from the line above: no time of its own, the next row down, written straight after.
      if (!timed && previous && previous.ink && ink && rowIndex - previous.row === 1 && at - previous.last < CARRY_ON_MS && at >= previous.at) {
        previous.text = [previous.text, text].filter(Boolean).join(' ');
        previous.refs.push(...row.map((piece) => piece.ref));
        previous.last = last;
        previous.row = rowIndex;
        continue;
      }
      const entry = {
        ref: row[0].ref, refs: row.map((piece) => piece.ref), text: timed ? timed.rest : text, at,
        ...(timed ? { clock: timed.clock, ...(timed.until ? { until: timed.until } : {}) } : {}),
        struck, page: page.id, y: middleY(box), last, row: rowIndex, box, ink,
      };
      log.push(entry);
      previous = entry;
    }
  }
  return {
    todos,
    log: log.map((entry) => {
      const { last: _last, row: _row, box: _box, ink: _ink, ...out } = entry as LogEntry & { last?: number; row?: number; box?: Box; ink?: boolean };
      return out;
    }),
  };
}
