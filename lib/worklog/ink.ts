import { boundsOf, type Box } from '@/lib/notes/geometry';
import { sectionAt, type WorklogLayout } from './layout';

// Telling words apart from the marks that tick them off. On a work log page a tick in a to-do's
// box, or a line struck through it, says it's done; neither is writing, and if they went to the
// handwriting reader with the words they'd come back as stray letters ("v Email Sam"). So the
// reader is given only the words, and parse.ts looks at the marks itself.

export type LogStroke = { id: string; pts: number[]; width: number };

/** A stroke's height that counts as a letter: the middle one, as handwriting.ts measures it. */
export function letterHeight(boxes: Box[]) {
  const heights = boxes.map((box) => box.h).filter((h) => h > 2).sort((a, b) => a - b);
  return Math.max(4, heights[Math.floor(heights.length / 2)] || 12);
}

function pathLength(pts: number[]) {
  let length = 0;
  for (let i = 3; i < pts.length; i += 3) length += Math.hypot(pts[i] - pts[i - 3], pts[i + 1] - pts[i - 2]);
  return length;
}

/** A long, flat, nearly straight line: a strike-through (or an underline, which isn't a word either). */
export function isFlatLine(pts: number[], box: Box, unit: number) {
  return box.w >= Math.max(16, unit * 2) && box.h <= Math.max(5, unit * 0.5) && pathLength(pts) <= box.w * 1.3;
}

/** Whether a stroke sits in the to-do tick boxes' column. */
export function inTickColumn(box: Box, layout: WorklogLayout) {
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  return sectionAt(layout, middle.y) === 'todo' && middle.x < layout.todo.textX - 4;
}

export type SplitInk<T extends LogStroke> = {
  words: T[];
  /** Marks in the tick column. */
  ticks: (T & { box: Box })[];
  /** Flat lines, which strike through whatever they cross. */
  flats: (T & { box: Box })[];
  unit: number;
};

export function splitWorklogInk<T extends LogStroke>(strokes: T[], layout: WorklogLayout): SplitInk<T> {
  const boxes = strokes.map((stroke) => boundsOf(stroke.pts));
  const unit = letterHeight(boxes);
  const words: T[] = [];
  const ticks: (T & { box: Box })[] = [];
  const flats: (T & { box: Box })[] = [];
  strokes.forEach((stroke, i) => {
    const box = boxes[i];
    if (inTickColumn(box, layout)) ticks.push({ ...stroke, box });
    else if (isFlatLine(stroke.pts, box, unit)) flats.push({ ...stroke, box });
    else words.push(stroke);
  });
  return { words, ticks, flats, unit };
}
