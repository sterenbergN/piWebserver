import type { Box } from '@/lib/notes/geometry';
import { splitWorklogInk } from './ink';
import { sectionAt, worklogLayout, type WorklogLayout } from './layout';
import { CARRY_ON_MS } from './rows';

// A day of the work log, read off its pages: the to-dos, ticked, struck through, moved to another
// day or still open, and the log, an entry a line, each with the time it was written down (or the
// time written at its start, "9:30 standup"). The words come from the server's handwriting reader
// (one line of text per piece of writing, with where it sits), and typed text boxes (the time
// stamps Notes adds, lines typed in the formatted view) count the same as writing.

export type DayInkLine = { text: string; box: Box; key: string };
export type DayText = { id: string; x: number; y: number; w: number; h: number; text: string; size: number; createdAt: number };
export type DayStroke = { id: string; pts: number[]; width: number; createdAt: number };
export type DayPage = { id: string; w: number; h: number; more?: boolean; strokes: DayStroke[]; lines: DayInkLine[]; texts: DayText[] };

/** Where an item's words came from, to correct them or tick it off. */
export type ItemRef = { page: string; ink: string } | { page: string; text: string; line: number };

/** A time written at the start of an entry, as written: `pm` only when it said so. */
export type Clock = { h: number; m: number; pm?: boolean };

/** How much a to-do matters: "!" beside it is 1, "!!" is 2. */
export type Priority = 0 | 1 | 2;

export type Todo = {
  /** Stays the same while its first piece of writing does: what log entries are tied to. */
  anchor: string;
  ref: ItemRef; refs: ItemRef[]; text: string; done: boolean; at: number; doneAt?: number; doneBy: string[];
  /** A ">" in its box: put off to another day, `movedTo` when it says which ("→ Dec 19"). */
  moved: boolean; movedTo?: string; movedBy: string[]; moveRef?: ItemRef;
  /** "!" or "!!", in the margin beside its box or at the start of its words. */
  priority: Priority;
  /** What says so: typed in the margin, drawn there, or (`words`) written with the to-do itself. */
  bangs: { refs: ItemRef[]; strokes: string[]; words: boolean };
  page: string; y: number; box: Box;
};
/** `clock` and `until`: when it started and ended, as written. Only `until` is something finished then. */
export type LogEntry = { anchor: string; ref: ItemRef; refs: ItemRef[]; text: string; at: number; clock?: Clock; until?: Clock; struck: boolean;
  /** The lines struck through it. */
  struckBy: string[]; page: string; y: number };
export type ParsedDay = { todos: Todo[]; log: LogEntry[] };

const LINE_HEIGHT = 1.3;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

type Piece = { ref: ItemRef; anchor: string; text: string; box: Box; at: number; last: number; ink: boolean };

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
 * ("930"), so three or four digits count there too. A dash before it ("-2:15 call with Ana") is
 * a line's end with no start: something finished then.
 */
export function parseClock(text: string, gutter = false): { clock?: Clock; until?: Clock; rest: string } | null {
  const ended = /^\s*[-–—~]\s*(?=\d)/.exec(text);
  if (ended) {
    const end = readOne(text.slice(ended[0].length), gutter);
    if (!end) return null;
    return { until: end.clock, rest: text.slice(ended[0].length + end.length).replace(/^\s*(?:[-–—:,|]\s*)?/, '').trim() };
  }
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

const MOVE = /\s*(?:→|->|>)\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\s*$/;

/** "→ Dec 19" at the end of a to-do: the day it was moved to (the next one on or after `from`), and the words before it. */
export function parseMove(text: string, from?: string): { date: string; rest: string } | null {
  const match = MOVE.exec(text);
  const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
  if (!match || month < 0 || !from) return null;
  const day = Number(match[2]);
  if (day < 1 || day > 31) return null;
  let year = Number(from.slice(0, 4));
  const key = (y: number) => `${y}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (key(year) < from) year += 1;
  return { date: key(year), rest: text.slice(0, match.index).trim() };
}

/** "→ Dec 19", as it's written after a to-do that's been moved. */
export const moveLabel = (date: string) => `→ ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;

/** What a line says, however it's spaced and punctuated: two that match are the same to-do. */
export const sameWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const BANGS = /^\s*(!+)\s*/;
/** "!! Call Sam": how much it matters, and the words after. */
export function parsePriority(text: string): { priority: Priority; rest: string } {
  const match = BANGS.exec(text);
  const rest = match ? text.slice(match[0].length).trim() : '';
  if (!match || !rest) return { priority: 0, rest: text };
  return { priority: match[1].length > 1 ? 2 : 1, rest };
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

/**
 * A ">" in a tick box (put off to another day) rather than a tick or a cross: its furthest-right
 * point is halfway down it, and it starts and ends on the left. A tick reaches furthest right at
 * the top of its long stroke.
 */
export function isChevron(pts: number[]) {
  let right = 0;
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    if (pts[i] > pts[right]) right = i;
    left = Math.min(left, pts[i]);
    top = Math.min(top, pts[i + 1]);
    bottom = Math.max(bottom, pts[i + 1]);
  }
  const h = bottom - top;
  const w = pts[right] - left;
  if (h < 2 || w < 1.5) return false;
  const tipAt = (pts[right + 1] - top) / h;
  const end = pts.length - 3;
  const startsLeft = pts[0] - left < w * 0.5 && pts[end] - left < w * 0.5;
  const endsApart = Math.abs(pts[1] - pts[end + 1]) > h * 0.6;
  return tipAt > 0.25 && tipAt < 0.75 && startsLeft && endsApart;
}

/**
 * A mark drawn left of the tick boxes: an upright stroke is a "!" and a speck is its dot. Anything
 * else there (a big loose tick) is null, and still counts as ticking the to-do off.
 */
export function marginMark(box: Box, layout: WorklogLayout): 'bang' | 'dot' | null {
  if (box.x + box.w > layout.todo.box.x - layout.todo.box.r + 1) return null;
  if (box.w < 4 && box.h < 4) return 'dot';
  return box.h >= 5 && box.w <= box.h * 0.45 ? 'bang' : null;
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
    // The first stroke written: it stays while the line does, whatever's added to it.
    const first = ids.reduce((a, b) => (made.get(b)! < made.get(a)! || (made.get(b) === made.get(a) && b < a) ? b : a));
    pieces.push({ ref: { page: page.id, ink: line.key }, anchor: first, text, box: line.box, at: Math.min(...times), last: Math.max(...times), ink: true });
  }
  for (const element of page.texts) {
    const lineH = element.size * LINE_HEIGHT;
    element.text.split('\n').forEach((raw, i) => {
      const text = raw.trim();
      if (!text) return;
      // Near enough how wide it is: the server can't measure fonts, and it's only to match strike-throughs.
      const box = { x: element.x, y: element.y + i * lineH, w: Math.min(element.w, text.length * element.size * 0.52 + 2), h: lineH };
      pieces.push({ ref: { page: page.id, text: element.id, line: i }, anchor: `${element.id}.${i}`, text, box, at: element.createdAt, last: element.createdAt, ink: false });
    });
  }
  return pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) !== 'heading');
}

/** A day's pages, in order. `date` is the day they're for, to tell which day a "→ Dec 19" means. */
export function parseDay(pages: DayPage[], date?: string): ParsedDay {
  const todos: Todo[] = [];
  const log: LogEntry[] = [];
  for (const page of pages) {
    const layout = worklogLayout(page.w, page.h, !!page.more);
    const { ticks, flats, unit } = splitWorklogInk(page.strokes, layout);
    const made = new Map(page.strokes.map((stroke) => [stroke.id, stroke.createdAt]));
    const pieces = piecesOf(page, layout, unit);
    const allTodo = pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) === 'todo');
    // A "!" typed in the margin goes with the to-do beside it, and isn't one of its words.
    const typedBangs = allTodo.filter((piece) => !piece.ink && /^!+$/.test(piece.text) && piece.box.x + piece.box.w / 2 < layout.todo.textX - 4);
    const inTodo = allTodo.filter((piece) => !typedBangs.includes(piece));
    const inLog = pieces.filter((piece) => sectionAt(layout, middleY(piece.box)) === 'log');

    const pageTodos: Todo[] = rows(inTodo).map((row) => {
      // A "→ Dec 19" typed after it is where it went, not part of what it says.
      let words = row;
      let moveRef: ItemRef | undefined;
      let movedTo: string | undefined;
      const tail = row[row.length - 1];
      const typedMove = row.length > 1 && !tail.ink ? parseMove(tail.text, date) : null;
      if (typedMove && !typedMove.rest) {
        words = row.slice(0, -1);
        moveRef = tail.ref;
        movedTo = typedMove.date;
      }
      let text = words.map((piece) => piece.text).filter(Boolean).join(' ');
      const written = movedTo ? null : parseMove(text, date);
      if (written) {
        text = written.rest;
        movedTo = written.date;
      }
      const urgent = parsePriority(text);
      text = urgent.rest;
      const box = joinBoxes(words.map((piece) => piece.box));
      return {
        anchor: words[0].anchor, ref: words[0].ref, refs: words.map((piece) => piece.ref), text,
        done: false, at: Math.min(...words.map((piece) => piece.at)), doneBy: [], moved: !!movedTo, ...(movedTo ? { movedTo } : {}), movedBy: [],
        ...(moveRef ? { moveRef } : {}), priority: urgent.priority, bangs: { refs: [], strokes: [], words: urgent.priority > 0 }, page: page.id, y: middleY(box), box,
      };
    });
    const markDone = (todo: Todo, stroke: string) => {
      todo.done = true;
      todo.doneBy.push(stroke);
      const at = made.get(stroke);
      if (at !== undefined) todo.doneAt = Math.min(todo.doneAt ?? at, at);
    };
    // A mark in the box goes with the to-do on its row: the nearest, within most of a row's height.
    const nearest = (y: number) => {
      let best: Todo | null = null;
      for (const todo of pageTodos) {
        const away = Math.abs(todo.y - y);
        if (away <= layout.todo.rowH * 0.8 && (!best || away < Math.abs(best.y - y))) best = todo;
      }
      return best;
    };
    for (const piece of typedBangs) {
      const todo = nearest(middleY(piece.box));
      if (!todo) continue;
      todo.bangs.refs.push(piece.ref);
      todo.priority = Math.max(todo.priority, piece.text.length > 1 ? 2 : 1) as Priority;
    }
    const drawn = new Map<Todo, number>();
    for (const tick of ticks) {
      const best = nearest(middleY(tick.box));
      if (!best) continue;
      const mark = marginMark(tick.box, layout);
      if (mark) {
        best.bangs.strokes.push(tick.id);
        if (mark === 'bang') drawn.set(best, (drawn.get(best) ?? 0) + 1);
        continue;
      }
      if (isChevron(tick.pts)) {
        best.moved = true;
        best.movedBy.push(tick.id);
      } else markDone(best, tick.id);
    }
    for (const [todo, bangs] of drawn) todo.priority = Math.max(todo.priority, Math.min(2, bangs)) as Priority;
    for (const flat of flats) {
      const todo = pageTodos.find((item) => strikes(flat.box, item.box));
      if (todo) markDone(todo, flat.id);
    }
    todos.push(...pageTodos);

    let previous: (LogEntry & { last: number; row: number; hasInk: boolean }) | null = null;
    for (const row of rows(inLog)) {
      const box = joinBoxes(row.map((piece) => piece.box));
      const text = row.map((piece) => piece.text).filter(Boolean).join(' ');
      const gutter = row[0].box.x + row[0].box.w / 2 < layout.log.gutter;
      const timed = parseClock(text, gutter);
      const ink = row.some((piece) => piece.ink);
      // A time on its own, typed (a stamp left after its writing was undone): nothing to log.
      if (timed && !timed.rest && !ink) continue;
      const at = Math.min(...row.map((piece) => piece.at));
      const last = Math.max(...row.map((piece) => piece.last));
      const rowIndex = Math.round((middleY(box) - layout.log.top) / layout.log.rowH);
      const struckBy = flats.filter((flat) => strikes(flat.box, box)).map((flat) => flat.id);
      // Carried on from the line above: no time of its own, the next row down, written straight after.
      if (!timed && previous && previous.hasInk && ink && rowIndex - previous.row === 1 && at - previous.last < CARRY_ON_MS && at >= previous.at) {
        previous.text = [previous.text, text].filter(Boolean).join(' ');
        previous.refs.push(...row.map((piece) => piece.ref));
        previous.struckBy.push(...struckBy);
        previous.last = last;
        previous.row = rowIndex;
        continue;
      }
      const entry = {
        anchor: row[0].anchor, ref: row[0].ref, refs: row.map((piece) => piece.ref), text: timed ? timed.rest : text, at,
        ...(timed?.clock ? { clock: timed.clock } : {}), ...(timed?.until ? { until: timed.until } : {}),
        struck: struckBy.length > 0, struckBy, page: page.id, y: middleY(box), last, row: rowIndex, hasInk: ink,
      };
      log.push(entry);
      previous = entry;
    }
  }
  return {
    todos,
    log: log.map((entry) => {
      const { last: _last, row: _row, hasInk: _hasInk, ...out } = entry as LogEntry & { last?: number; row?: number; hasInk?: boolean };
      return out;
    }),
  };
}
