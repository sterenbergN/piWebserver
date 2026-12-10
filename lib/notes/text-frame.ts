// A text box with a fill or a border: a box you can see, drawn with the Text tool, with room
// around its words. A box with neither looks and measures exactly as text boxes always have.
//
// Pure geometry, shared by the canvas (components/notes/ink.ts), the editor laid over it while
// typing (engine.ts) and the PDF export, so all three put the words in the same place.

/** Fills that read well behind black or dark ink. */
export const TEXT_FILLS = ['#fff3a6', '#d4f5d0', '#d6e8ff', '#ffd9e6', '#ffe0bd', '#e6dbff', '#e4e6eb', '#ffffff'];

/** How thick a box's border is, in points. */
export const TEXT_BORDER_WIDTH = 1.5;

/** The tallest a box can be made to stay, in points: past the biggest page there is. */
export const MAX_TEXT_MIN_H = 5_000;

/** A drag shorter than this, in screen pixels, is a tap: it places an ordinary text box. */
export const BOX_DRAG_PIXELS = 8;

/** The smallest box worth drawing, in points, so a short drag still leaves room to type. */
export const MIN_DRAWN_BOX = { w: 40, h: 16 };

type Look = { size: number; fill?: string; border?: string };

export const isFramed = (look: Partial<Look>) => !!(look.fill || look.border);

/** Room between a framed box's edge and its words: a little more for bigger letters. None without a frame. */
export function textPad(look: Look) {
  if (!isFramed(look)) return 0;
  return Math.min(16, Math.max(4, Math.round(look.size * 0.45)));
}

/** Where the words go inside a box: its padding taken off each side. */
export function textInner<T extends Look & { x: number; y: number; w: number }>(box: T) {
  const pad = textPad(box);
  return { x: box.x + pad, y: box.y + pad, w: Math.max(1, box.w - pad * 2), pad };
}

/** A box's whole height from its words' height: the padding, and never less than the height it was drawn to. */
export function frameHeight(contentHeight: number, look: Look & { minH?: number }) {
  return Math.max(look.minH ?? 0, contentHeight + textPad(look) * 2);
}

/** A box dragged out between two points, on the page and at least the smallest size worth typing in. */
export function boxFromDrag(x0: number, y0: number, x1: number, y1: number, page: { w: number; h: number }) {
  const left = Math.max(0, Math.min(x0, x1));
  const top = Math.max(0, Math.min(y0, y1));
  const right = Math.min(page.w, Math.max(x0, x1));
  const bottom = Math.min(page.h, Math.max(y0, y1));
  const w = Math.max(MIN_DRAWN_BOX.w, right - left);
  const h = Math.max(MIN_DRAWN_BOX.h, bottom - top);
  return { x: Math.max(0, Math.min(left, page.w - w)), y: Math.max(0, Math.min(top, page.h - h)), w, h };
}

/**
 * The height a box keeps after its handles change it. Pulling its top or bottom makes it stay
 * the height it was pulled to (shorter than its words, it just fits them). A box drawn to a
 * height keeps that height, scaled with it. A box that never had one, only moved, turned,
 * scaled or made wider, still fits its words.
 */
export function resizedMinH(box: { h: number; minH?: number }, scale: number, sy = 1) {
  if (Math.abs(sy - 1) > 0.001) return Math.min(MAX_TEXT_MIN_H, box.h * scale * sy);
  if (box.minH) return Math.min(MAX_TEXT_MIN_H, box.minH * scale);
  return undefined;
}

/** A stored minimum height, checked: a positive number of points, no taller than any page. */
export function cleanMinH(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(MAX_TEXT_MIN_H, value);
}
