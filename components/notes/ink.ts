'use client';

import type { getStroke, StrokePoint } from 'perfect-freehand';
import { outlineFromPoints, outlineOfLine, type Ends } from '@/lib/notes/smooth';
import { boundsOf, turnedBounds, unpackPoints, type Box } from '@/lib/notes/geometry';
import type { ImageElement, MarkElement, MarkRole, PageElement, StrokeElement, StrokeStyle, TextElement, TextFont } from '@/lib/notes/items';
import { frameHeight, isFramed, TEXT_BORDER_WIDTH, textInner } from '@/lib/notes/text-frame';
import { layoutMarkdown, type MdLayout, type RunFont } from '@/lib/notes/markdown';

// Turning strokes into shapes on a canvas. A stroke's outline comes from perfect-freehand, as
// a filled shape, so it's the same at any zoom, and the wet line under the pencil is drawn by
// the same sums as the finished one, so nothing shifts when you lift. Outlines cost something
// to work out, so each one is kept beside its stroke until the stroke goes away.

export const STROKE_OPTIONS: Record<Exclude<StrokeStyle, 'shape'>, Parameters<typeof getStroke>[1]> = {
  // Streamline evens out the shake in a hand. At the rate a pencil reports points it costs a few
  // milliseconds of lag at most, and taking it away (tried) only made writing look shakier.
  ball: { thinning: 0.22, smoothing: 0.6, streamline: 0.32, simulatePressure: false },
  fountain: { thinning: 0.68, smoothing: 0.62, streamline: 0.38, simulatePressure: false },
  brush: { thinning: 0.92, smoothing: 0.7, streamline: 0.42, simulatePressure: false, start: { taper: 16 }, end: { taper: 22 } },
  marker: { thinning: 0, smoothing: 0.7, streamline: 0.55, simulatePressure: false },
  tape: { thinning: 0, smoothing: 0.7, streamline: 0.6, simulatePressure: false },
};

type Cached = { pts: number[]; box?: Box; path?: Path2D };
const cache = new WeakMap<StrokeElement, Cached>();

function cached(stroke: StrokeElement) {
  let held = cache.get(stroke);
  if (!held) {
    held = { pts: unpackPoints(stroke.p) };
    cache.set(stroke, held);
  }
  return held;
}

export const strokePoints = (stroke: StrokeElement) => cached(stroke).pts;

/** The space a stroke takes up, including its thickness. */
export function strokeBox(stroke: StrokeElement) {
  const held = cached(stroke);
  if (!held.box) held.box = boundsOf(held.pts, stroke.width);
  return held.box;
}

export function elementBox(element: PageElement): Box {
  return element.kind === 'stroke' ? strokeBox(element) : turnedBounds(element);
}

/** An outline as a path, with its corners smoothed through their midpoints. */
export function outlineCommands(outline: number[][]) {
  const commands: (['M' | 'L', number, number] | ['Q', number, number, number, number] | ['Z'])[] = [];
  if (!outline.length) return commands;
  commands.push(['M', outline[0][0], outline[0][1]]);
  for (let i = 1; i < outline.length; i++) {
    const [x, y] = outline[i];
    const [nx, ny] = outline[(i + 1) % outline.length];
    commands.push(['Q', x, y, (x + nx) / 2, (y + ny) / 2]);
  }
  commands.push(['Z']);
  return commands;
}

export type { Ends };

export function outlineOf(pts: ArrayLike<number>, style: StrokeStyle, width: number, finished: boolean, ends?: Ends, detail = 1) {
  return outlineOfLine(pts, STROKE_OPTIONS[style === 'shape' ? 'ball' : style]!, width, finished, detail, ends);
}

function filledPath(pts: ArrayLike<number>, style: StrokeStyle, width: number, finished: boolean, ends?: Ends, detail = 1) {
  return outlinePath(outlineOf(pts, style, width, finished, ends, detail));
}

function outlinePath(outline: number[][]) {
  const path = new Path2D();
  for (const command of outlineCommands(outline)) {
    if (command[0] === 'M') path.moveTo(command[1], command[2]);
    else if (command[0] === 'L') path.lineTo(command[1], command[2]);
    else if (command[0] === 'Q') path.quadraticCurveTo(command[1], command[2], command[3], command[4]);
    else path.closePath();
  }
  return path;
}

function linePath(pts: ArrayLike<number>) {
  const path = new Path2D();
  path.moveTo(pts[0], pts[1]);
  if (pts.length === 3) path.lineTo(pts[0] + 0.01, pts[1]);
  for (let i = 3; i < pts.length; i += 3) path.lineTo(pts[i], pts[i + 1]);
  return path;
}

export const MARKER_ALPHA = 0.42;

/** Paint a path made by either of the above, in the way its style wants. */
function paintPath(ctx: CanvasRenderingContext2D, path: Path2D, style: StrokeStyle, color: string, width: number, darkPaper: boolean, revealed = false) {
  ctx.fillStyle = color;
  if (style === 'shape') {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
    return;
  }
  if (style === 'marker') {
    // Multiplying lets the writing underneath show through at full strength, as real
    // highlighter does. Nothing multiplies against dark paper, so there it's see-through instead.
    ctx.save();
    if (darkPaper) ctx.globalAlpha = MARKER_ALPHA;
    else ctx.globalCompositeOperation = 'multiply';
    ctx.fill(path);
    ctx.restore();
    return;
  }
  if (style === 'tape') {
    ctx.save();
    if (revealed) ctx.globalAlpha = 0.14;
    ctx.fill(path);
    ctx.restore();
    return;
  }
  ctx.fill(path);
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: StrokeElement, darkPaper: boolean, revealed = false) {
  const held = cached(stroke);
  if (!held.path) held.path = stroke.style === 'shape' ? linePath(held.pts) : filledPath(held.pts, stroke.style, stroke.width, true, undefined, stroke.k);
  paintPath(ctx, held.path, stroke.style, stroke.color, stroke.width, darkPaper, revealed);
}

/**
 * One stretch of a line being written, from its smoothed points. Distances along the line are
 * counted from its real start, so a taper lands where it would on the whole line. A stretch that
 * isn't the line's end gets a plain round end, for the next stretch to carry on over.
 */
export function drawWetStretch(ctx: CanvasRenderingContext2D, points: StrokePoint[], style: 'ball' | 'fountain' | 'brush', color: string, width: number, isEnd: boolean, detail = 1) {
  if (!points.length) return;
  ctx.fillStyle = color;
  ctx.fill(outlinePath(outlineFromPoints(points, STROKE_OPTIONS[style]!, width, false, detail, { start: true, end: isEnd })));
}

/** The line still being drawn. `flat` is for one that's been snapped to a clean shape. */
export function drawWet(ctx: CanvasRenderingContext2D, pts: ArrayLike<number>, style: StrokeStyle, color: string, width: number, flat: boolean, ends?: Ends, detail = 1) {
  // On the live layer, which is blended by CSS, so a marker needs no blending of its own.
  if (flat || style === 'shape') {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(linePath(pts));
    return;
  }
  ctx.fillStyle = color;
  ctx.fill(filledPath(pts, style, width, false, ends, detail));
}

// ── Text ─────────────────────────────────────────────────────────────────────────

export const FONT_STACKS: Record<TextFont, string> = {
  sans: "-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif",
  serif: "'Newsreader Variable', Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  hand: "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive",
};

export const TEXT_LINE_HEIGHT = 1.3;

type TextLook = Pick<TextElement, 'text' | 'w' | 'size' | 'font' | 'bold' | 'italic' | 'md' | 'fill' | 'border' | 'minH'>;

/** The words of a box as laid out: inside its padding, if it has a fill or border. */
export function textWords<T extends TextLook & { x?: number; y?: number }>(element: T): T {
  if (!isFramed(element)) return element;
  const inner = textInner({ ...element, x: element.x ?? 0, y: element.y ?? 0 });
  return { ...element, x: inner.x, y: inner.y, w: inner.w } as T;
}

/** The corner rounding of a framed box, in points. */
export const frameRadius = (box: { w: number; h: number }) => Math.max(0, Math.min(4, box.w / 4, box.h / 4));

/** The canvas font for one run of a Markdown box: its own font, or monospace for code. */
export const runFont = (font: TextFont, run: RunFont, scale = 1) =>
  `${run.italic ? 'italic ' : ''}${run.bold ? '700 ' : ''}${run.size * scale}px ${FONT_STACKS[run.mono ? 'mono' : font]}`;

/** A Markdown box's lines, measured with the canvas, the same for the screen and an exported PDF. */
export function markdownLayout(element: TextLook): MdLayout {
  const ctx = measuring();
  return layoutMarkdown(element.text, element, (text, run) => {
    ctx.font = runFont(element.font, run);
    return ctx.measureText(text).width;
  }, TEXT_LINE_HEIGHT);
}

export const textFont = (element: Pick<TextElement, 'size' | 'font' | 'bold' | 'italic'>, scale = 1) =>
  `${element.italic ? 'italic ' : ''}${element.bold ? '700 ' : ''}${element.size * scale}px ${FONT_STACKS[element.font]}`;

let measure: CanvasRenderingContext2D | null = null;
function measuring() {
  if (!measure) measure = document.createElement('canvas').getContext('2d');
  return measure!;
}

/** Where a text box's words are: its box can be far wider than what's written in it. */
export function textBox(element: TextElement): Box & { rot: number } {
  // A box you can see is all of it, not only its words.
  if (isFramed(element)) return { x: element.x, y: element.y, w: element.w, h: element.h, rot: element.rot };
  if (element.md) {
    const layout = markdownLayout(element);
    return { x: element.x, y: element.y, w: layout.width, h: layout.height, rot: element.rot };
  }
  const lines = layoutText(element);
  const ctx = measuring();
  ctx.font = textFont(element);
  const w = Math.min(element.w, Math.max(1, ...lines.map((line) => ctx.measureText(line).width)));
  const h = lines.length * element.size * TEXT_LINE_HEIGHT;
  const x = element.align === 'center' ? element.x + (element.w - w) / 2 : element.align === 'right' ? element.x + element.w - w : element.x;
  return { x, y: element.y, w, h, rot: element.rot };
}

/** The lines a text box breaks into, the same way for the screen and for an exported PDF. */
export function layoutText(element: Pick<TextElement, 'text' | 'w' | 'size' | 'font' | 'bold' | 'italic'>) {
  const ctx = measuring();
  ctx.font = textFont(element);
  const lines: string[] = [];
  for (const paragraph of element.text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      const attempt = line + word;
      if (line && ctx.measureText(attempt.trimEnd()).width > element.w) {
        lines.push(line.trimEnd());
        line = word;
      } else {
        line = attempt;
      }
      // One word wider than the box breaks wherever it has to.
      while (ctx.measureText(line.trimEnd()).width > element.w && line.length > 1) {
        let fit = line.length - 1;
        while (fit > 1 && ctx.measureText(line.slice(0, fit)).width > element.w) fit -= 1;
        lines.push(line.slice(0, fit));
        line = line.slice(fit);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** A text box's whole height: its words, the room round them if it's framed, and at least the height it was drawn to. */
export function textHeight(element: TextLook) {
  const words = textWords(element);
  const content = words.md ? markdownLayout(words).height : layoutText(words).length * words.size * TEXT_LINE_HEIGHT;
  return frameHeight(content, element);
}

/** A box's fill and border, under its words. */
function drawFrame(ctx: CanvasRenderingContext2D, element: TextElement) {
  if (!isFramed(element)) return;
  const radius = frameRadius(element);
  const shape = (inset: number) => {
    ctx.beginPath();
    const x = element.x + inset;
    const y = element.y + inset;
    const w = Math.max(0, element.w - inset * 2);
    const h = Math.max(0, element.h - inset * 2);
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.max(0, radius - inset));
    else ctx.rect(x, y, w, h);
  };
  ctx.save();
  if (element.fill) {
    ctx.fillStyle = element.fill;
    shape(0);
    ctx.fill();
  }
  if (element.border) {
    // Inside the box's edge, as the editor's inset shadow draws it while typing.
    ctx.strokeStyle = element.border;
    ctx.lineWidth = TEXT_BORDER_WIDTH;
    shape(TEXT_BORDER_WIDTH / 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Turned about their middle, so a box's x and y stay where they'd be without the turn. */
function withTurn(ctx: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number; rot: number }, draw: () => void) {
  if (!box.rot) { draw(); return; }
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(box.rot);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

/** Where a line's baseline sits below its top: the spare height of the line goes half above, as in a textarea. */
export const baselineIn = (height: number, size: number) => (height - size) / 2 + size * 0.82;

function drawMarkdown(ctx: CanvasRenderingContext2D, element: TextElement) {
  const layout = markdownLayout(element);
  ctx.fillStyle = element.color;
  ctx.strokeStyle = element.color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const line of layout.lines) {
    const top = element.y + line.top;
    const baseline = top + baselineIn(line.height, line.size);
    const deco = line.deco;
    if (deco?.kind === 'code') {
      ctx.globalAlpha = 0.09;
      ctx.fillRect(element.x, top, element.w, line.height);
      ctx.globalAlpha = 1;
    } else if (deco?.kind === 'quote') {
      ctx.globalAlpha = 0.45;
      ctx.fillRect(element.x + deco.x, top, Math.max(1.5, line.size * 0.15), line.height);
      ctx.globalAlpha = 1;
    } else if (deco?.kind === 'rule') {
      ctx.globalAlpha = 0.4;
      ctx.fillRect(element.x, top + line.height / 2, element.w, 1);
      ctx.globalAlpha = 1;
    } else if (deco?.kind === 'marker') {
      ctx.font = runFont(element.font, deco.font);
      ctx.fillText(deco.text, element.x + deco.x, baseline);
    } else if (deco?.kind === 'task') {
      const y = baseline - deco.size * 0.9;
      ctx.lineWidth = Math.max(1, line.size * 0.08);
      ctx.strokeRect(element.x + deco.x, y, deco.size, deco.size);
      if (deco.done) {
        ctx.beginPath();
        ctx.moveTo(element.x + deco.x + deco.size * 0.2, y + deco.size * 0.52);
        ctx.lineTo(element.x + deco.x + deco.size * 0.42, y + deco.size * 0.75);
        ctx.lineTo(element.x + deco.x + deco.size * 0.82, y + deco.size * 0.25);
        ctx.stroke();
      }
    }
    for (const run of line.runs) {
      ctx.font = runFont(element.font, run.font);
      const x = element.x + run.x;
      const w = ctx.measureText(run.text.trimEnd()).width;
      if (run.code && deco?.kind !== 'code') {
        ctx.globalAlpha = 0.1;
        ctx.fillRect(x - 1, baseline - run.font.size * 0.85, w + 2, run.font.size * 1.1);
        ctx.globalAlpha = 1;
      }
      ctx.fillText(run.text, x, baseline);
      const thick = Math.max(0.75, run.font.size * 0.06);
      if (run.link) ctx.fillRect(x, baseline + run.font.size * 0.12, w, thick);
      if (run.strike) ctx.fillRect(x, baseline - run.font.size * 0.3, w, thick);
    }
  }
}

export function drawText(ctx: CanvasRenderingContext2D, box: TextElement) {
  withTurn(ctx, box, () => {
    drawFrame(ctx, box);
    const element = textWords(box);
    if (element.md) { drawMarkdown(ctx, element); return; }
    ctx.font = textFont(element);
    ctx.fillStyle = element.color;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = element.align ?? 'left';
    const x = element.align === 'center' ? element.x + element.w / 2 : element.align === 'right' ? element.x + element.w : element.x;
    const lineHeight = element.size * TEXT_LINE_HEIGHT;
    // The same place a textarea puts its first line: the spare height of the line goes half above.
    const firstBaseline = element.y + (lineHeight - element.size) / 2 + element.size * 0.82;
    layoutText(element).forEach((line, i) => ctx.fillText(line, x, firstBaseline + i * lineHeight));
    ctx.textAlign = 'left';
  });
}

export const MARK_COLORS: Record<MarkRole, string> = { link: '#2f6fed', heading: '#e07b1a', keyword: '#2c8a57' };
const MARK_PAD = 2.5;

/** A link, heading or keyword over its ink: a faint box in its colour, so the writing stays readable. */
export function drawMark(ctx: CanvasRenderingContext2D, mark: MarkElement) {
  const color = MARK_COLORS[mark.role];
  const x = mark.x - MARK_PAD;
  const y = mark.y - MARK_PAD;
  const w = mark.w + MARK_PAD * 2;
  const h = mark.h + MARK_PAD * 2;
  const box = () => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 3);
    else ctx.rect(x, y, w, h);
  };
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.09;
  box();
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 0.9;
  if (mark.role === 'heading') {
    // A bar down the left, heavier for a bigger heading.
    ctx.fillRect(x - 4, y, mark.level === 1 || !mark.level ? 3 : mark.level === 2 ? 2 : 1.2, h);
  } else if (mark.role === 'link') {
    ctx.beginPath();
    ctx.moveTo(x + 1, y + h);
    ctx.lineTo(x + w - 1, y + h);
    ctx.stroke();
    ctx.font = `600 ${Math.min(9, Math.max(6, h * 0.35))}px -apple-system, system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText('↗', x + w + 8, y + 6);
    ctx.textAlign = 'left';
  } else {
    ctx.setLineDash([2.5, 2]);
    box();
    ctx.stroke();
  }
  ctx.restore();
}

export const markBox = (mark: MarkElement) => ({ x: mark.x - MARK_PAD, y: mark.y - MARK_PAD, w: mark.w + MARK_PAD * 2, h: mark.h + MARK_PAD * 2, rot: mark.rot });

export function drawImageElement(ctx: CanvasRenderingContext2D, element: ImageElement, bitmap: CanvasImageSource | null) {
  withTurn(ctx, element, () => {
    if (bitmap) {
      ctx.drawImage(bitmap, element.x, element.y, element.w, element.h);
    } else {
      ctx.fillStyle = 'rgba(120,130,150,0.18)';
      ctx.fillRect(element.x, element.y, element.w, element.h);
    }
  });
}
