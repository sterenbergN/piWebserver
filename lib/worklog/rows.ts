import { boundsOf, unpackPoints } from '@/lib/notes/geometry';
import type { PageElement, StrokeElement, TextElement } from '@/lib/notes/items';
import { isFlatLine, splitWorklogInk } from './ink';
import { layoutOf, rowAt, sectionAt, typedTop, type WorklogLayout } from './layout';

// What's on which line of a work log page, worked out the same way on the server (typing a line
// onto the next free row) and in Notes (stamping the time on a log line, offering the next page
// when this one's full).

const LINE_HEIGHT = 1.3;
export const STAMP_SIZE = 11;
export const STAMP_COLOR = '#64748b';
/** A log line written this soon after the one above it carries that entry on: no time of its own. */
export const CARRY_ON_MS = 45_000;

export const isPen = (element: PageElement): element is StrokeElement =>
  element.kind === 'stroke' && !element.deleted && (element.style === 'ball' || element.style === 'fountain' || element.style === 'brush');

type Placed = { midX: number; midY: number; at: number; pen: boolean };

function placedOf(elements: PageElement[], layout: WorklogLayout): Placed[] {
  const pens = elements.filter(isPen).map((stroke) => ({ id: stroke.id, pts: unpackPoints(stroke.p), width: stroke.width, at: stroke.createdAt }));
  const { words, flats } = splitWorklogInk(pens, layout);
  const out: Placed[] = [...words, ...flats].map((stroke) => {
    const box = boundsOf(stroke.pts);
    return { midX: box.x + box.w / 2, midY: box.y + box.h / 2, at: stroke.at, pen: true };
  });
  for (const element of elements) {
    if (element.kind !== 'text' || element.deleted) continue;
    const text = element as TextElement;
    const lines = Math.max(1, text.text.split('\n').length);
    for (let i = 0; i < lines; i++) out.push({ midX: text.x + Math.min(text.w, 40) / 2, midY: text.y + (i + 0.5) * text.size * LINE_HEIGHT, at: text.createdAt, pen: false });
  }
  return out;
}

/** The rows of a section with anything on them: writing, or a typed box. */
export function usedRows(elements: PageElement[], layout: WorklogLayout, section: 'todo' | 'log') {
  const used = new Set<number>();
  for (const item of placedOf(elements, layout)) {
    if (sectionAt(layout, item.midY) === section) used.add(rowAt(layout, section, item.midY));
  }
  return used;
}

/** The first row of a section after everything already in it, or null when it's full. */
export function nextFreeRow(elements: PageElement[], layout: WorklogLayout, section: 'todo' | 'log') {
  const used = usedRows(elements, layout, section);
  const next = used.size ? Math.max(...used) + 1 : 0;
  return next < layout[section].rows ? next : null;
}

/** How full a page is: whether its last to-do line and its last two log lines have anything on them. */
export function pageFull(page: { w: number; h: number; template: string }, elements: PageElement[]) {
  const layout = layoutOf(page);
  const todo = usedRows(elements, layout, 'todo');
  const log = usedRows(elements, layout, 'log');
  return { todo: todo.has(layout.todo.rows - 1), log: log.has(layout.log.rows - 1) || log.has(layout.log.rows - 2) };
}

/** "9:41": the time a log line was started, as it's written in the time column. */
export const stampText = (at: number) => {
  const time = new Date(at);
  return `${time.getHours() % 12 || 12}:${String(time.getMinutes()).padStart(2, '0')}`;
};

/**
 * The time to write beside a stroke just made on a work log page, or null. Only for the first
 * writing on a log line, in the words column, when the line above isn't still being written (a
 * line that runs on is one entry, with the time it started), and never for a strike-through.
 */
export function stampFor(page: { w: number; h: number; template: string }, elements: PageElement[], stroke: StrokeElement) {
  if (!isPen(stroke)) return null;
  const layout = layoutOf(page);
  const pts = unpackPoints(stroke.p);
  const box = boundsOf(pts);
  const midX = box.x + box.w / 2;
  const midY = box.y + box.h / 2;
  if (sectionAt(layout, midY) !== 'log' || midX < layout.log.gutter) return null;
  if (isFlatLine(pts, box, layout.log.rowH / 2)) return null;
  const row = rowAt(layout, 'log', midY);
  const placed = placedOf(elements.filter((element) => element.id !== stroke.id), layout).filter((item) => sectionAt(layout, item.midY) === 'log');
  if (placed.some((item) => rowAt(layout, 'log', item.midY) === row)) return null;
  const above = placed.filter((item) => item.pen && rowAt(layout, 'log', item.midY) === row - 1);
  if (above.length && stroke.createdAt - Math.max(...above.map((item) => item.at)) < CARRY_ON_MS) return null;
  const h = STAMP_SIZE * LINE_HEIGHT;
  return {
    x: layout.log.textX, y: typedTop(layout, 'log', row, STAMP_SIZE), w: layout.log.gutter - layout.log.textX + 4, h, rot: 0,
    text: stampText(stroke.createdAt), size: STAMP_SIZE, color: STAMP_COLOR, font: 'sans' as const,
  };
}
