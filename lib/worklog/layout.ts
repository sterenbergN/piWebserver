// Where things go on a work log page, in points. The paper's printed marks (templates.ts), the
// reading of what's written (parse.ts) and the server placing typed items (store.ts) all use
// this one layout, so a to-do written on a to-do line is always read as a to-do.
//
//   [date heading]
//   TO DO   ○ ________________________   (eight rows, a tick box each)
//   LOG     time | ______________________ (rows to the foot of the page)

export const WORKLOG_PAGE = { w: 612, h: 792 };
export const WORKLOG_TODO_ROWS = 8;

export type WorklogLayout = {
  w: number;
  h: number;
  heading: { x: number; y: number; size: number };
  todo: { label: number; top: number; rowH: number; rows: number; bottom: number; box: { x: number; r: number }; textX: number };
  log: { label: number; top: number; rowH: number; rows: number; bottom: number; gutter: number; textX: number };
  /** Writing above this is the heading, not a to-do. */
  headerBottom: number;
  /** Writing above this (and below the heading) is a to-do; below it, the log. */
  split: number;
};

const EDGE = 24;

export function worklogLayout(w = WORKLOG_PAGE.w, h = WORKLOG_PAGE.h): WorklogLayout {
  const todoTop = 86;
  const todoRowH = 26;
  const todoBottom = todoTop + todoRowH * WORKLOG_TODO_ROWS;
  const logTop = todoBottom + 38;
  const logRowH = 24;
  const logRows = Math.max(1, Math.floor((h - EDGE - logTop) / logRowH));
  return {
    w, h,
    heading: { x: EDGE, y: 22, size: 20 },
    todo: { label: todoTop - 8, top: todoTop, rowH: todoRowH, rows: WORKLOG_TODO_ROWS, bottom: todoBottom, box: { x: 37, r: 6.5 }, textX: 56 },
    log: { label: logTop - 8, top: logTop, rowH: logRowH, rows: logRows, bottom: logTop + logRowH * logRows, gutter: 86, textX: EDGE + 2 },
    headerBottom: todoTop - 14,
    split: (todoBottom + logTop) / 2,
  };
}

/** The middle of a to-do row's tick box. */
export const todoBoxCentre = (layout: WorklogLayout, row: number) => ({ x: layout.todo.box.x, y: layout.todo.top + layout.todo.rowH * (row + 0.58) });

/** Which section a height on the page is in. */
export function sectionAt(layout: WorklogLayout, y: number): 'heading' | 'todo' | 'log' {
  if (y < layout.headerBottom) return 'heading';
  return y < layout.split ? 'todo' : 'log';
}

/** Which row of its section a height falls in, kept within the section's rows. */
export function rowAt(layout: WorklogLayout, section: 'todo' | 'log', y: number) {
  const { top, rowH, rows } = layout[section];
  return Math.max(0, Math.min(rows - 1, Math.floor((y - top) / rowH)));
}

type Marks = {
  lines: [number, number, number, number, 0 | 1 | 2][];
  boxes: [number, number, number][];
  labels: { x: number; y: number; text: string; size: number }[];
};

/** The printed paper: section labels, rules, tick boxes and the log's time column. */
export function worklogMarks(w: number, h: number, marks: Marks) {
  const layout = worklogLayout(w, h);
  const { todo, log } = layout;
  marks.labels.push({ x: EDGE, y: todo.label, text: 'TO DO', size: 9 }, { x: EDGE, y: log.label, text: 'LOG', size: 9 }, { x: log.gutter + 8, y: log.label, text: 'what you did, and when', size: 8 });
  marks.lines.push([EDGE, todo.top, w - EDGE, todo.top, 1]);
  for (let i = 0; i < todo.rows; i++) {
    const bottom = todo.top + todo.rowH * (i + 1);
    marks.lines.push([todo.textX - 4, bottom, w - EDGE, bottom, 0]);
    const box = todoBoxCentre(layout, i);
    marks.boxes.push([box.x, box.y, todo.box.r]);
  }
  marks.lines.push([EDGE, log.top, w - EDGE, log.top, 1]);
  for (let i = 1; i <= log.rows; i++) {
    const y = log.top + log.rowH * i;
    marks.lines.push([EDGE, y, w - EDGE, y, 0]);
  }
  marks.lines.push([log.gutter, log.top, log.gutter, log.bottom, 2]);
}
