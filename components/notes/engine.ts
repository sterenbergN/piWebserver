'use client';

import { lowerKey } from '@/lib/keys';
import type { StrokePoint } from 'perfect-freehand';
import { detailAt, smoothLine, startSmoothing, type Smoothing } from '@/lib/notes/smooth';
import {
  boundsOf, boxesTouch, eraseFromStroke, lassoCatchesBox, lassoCatchesStroke, moveBox, movePoint, movePoints, NO_MOVE, packPoints, pointInBox, recognizeShape, scratchOutTargets, shapeFromDrag, stretchMove, strokeTouches, unionBoxes,
  type Box, type Move, type ShapeKind, type Side,
} from '@/lib/notes/geometry';
import { BOX_DRAG_PIXELS, boxFromDrag, frameHeight, isFramed, resizedMinH, TEXT_BORDER_WIDTH, textPad } from '@/lib/notes/text-frame';
import { isColor, isDark, MAX_STROKE_POINTS, type ImageElement, type MarkElement, type MarkRole, type MarkTarget, type PageElement, type PageRecord, type StrokeElement, type StrokeStyle, type TextElement, type TextFont } from '@/lib/notes/items';
import { isFormField } from '@/lib/notes/fields';
import { newId, tombstone, type NotebookDoc, type Step } from './doc';
import { setWriting } from './sync';
import { drawStroke, drawWet, elementBox, frameRadius, markBox, FONT_STACKS, strokeBox, strokePoints, TEXT_LINE_HEIGHT, textFont, textHeight, textBox, drawWetStretch, STROKE_OPTIONS } from './ink';
import { Assets, drawElement, drawElements, drawPaper, sortForDrawing } from './paper';

// The notebook on screen. Everything is drawn in screen space on two canvases the size of the
// window, so the memory it takes is the same however big the notebook is and however far in
// you've zoomed. Each page is also kept as a flat picture. While you're moving those pictures
// are all that's drawn, which is what keeps a pan smooth, and when you stop, anything zoomed
// past what the picture can show is drawn again sharply. The line being written is on its own
// canvas on top, so writing never has to redraw the page.
//
// The same layer takes every touch and decides what it means. A pencil writes; a finger moves
// the page, or writes if no pencil has ever been seen here; two fingers pinch and pan. Touches
// that land while the pencil is down or just after it lifts are a palm, and are ignored.

export type ToolName = 'pen' | 'marker' | 'eraser' | 'lasso' | 'shape' | 'text' | 'tape' | 'hand';
/** One key to a tool, on a keyboard. The settings panel lists these, so it can't fall behind. */
export const KEY_TOOLS: Record<string, ToolName> = { p: 'pen', h: 'marker', e: 'eraser', l: 'lasso', s: 'shape', t: 'text' };
export type EraserMode = 'partial' | 'stroke' | 'marker';
/** `md`: typed as Markdown and shown formatted. Optional, so tools saved before it existed still load. */
export type TextStyle = {
  size: number; color: string; font: TextFont; bold: boolean; italic: boolean; align: 'left' | 'center' | 'right'; md?: boolean;
  /** A colour behind the words and a line round the box: none when left out. */
  fill?: string; border?: string;
};

/** How a text box looks, as the text bar shows it. */
export const styleOfText = (element: TextElement): TextStyle => ({
  size: element.size, color: element.color, font: element.font, bold: !!element.bold, italic: !!element.italic, align: element.align ?? 'left', md: !!element.md,
  ...(element.fill ? { fill: element.fill } : {}), ...(element.border ? { border: element.border } : {}),
});

/** A text box given a look from the text bar. Only what's set is kept, as a fresh box would have it. */
function withStyle(element: TextElement, style: TextStyle): TextElement {
  const { bold: _b, italic: _i, align: _a, md: _m, fill: _f, border: _r, ...rest } = element;
  return {
    ...rest, size: style.size, color: style.color, font: style.font,
    ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}), ...(style.align !== 'left' ? { align: style.align } : {}),
    ...(style.md ? { md: true } : {}),
    ...(isColor(style.fill) ? { fill: style.fill } : {}), ...(isColor(style.border) ? { border: style.border } : {}),
  };
}

export type Tools = {
  tool: ToolName;
  penStyle: 'ball' | 'fountain' | 'brush';
  penColor: string;
  penWidth: number;
  markerColor: string;
  markerWidth: number;
  eraserMode: EraserMode;
  eraserWidth: number;
  shapeKind: 'auto' | ShapeKind;
  shapeColor: string;
  shapeWidth: number;
  tapeColor: string;
  tapeWidth: number;
  text: TextStyle;
};

/** The touches that can be given a job, and the jobs they can be given. */
export const GESTURES = ['twoFingerTap', 'twoFingerDoubleTap', 'threeFingerTap', 'fingerHold'] as const;
export type GestureName = (typeof GESTURES)[number];
export const GESTURE_ACTIONS = ['none', 'undo', 'redo', 'eraser', 'lasso', 'marker', 'shape', 'text', 'tape', 'hand', 'previous', 'fit', 'toolbar'] as const;
export type GestureAction = (typeof GESTURE_ACTIONS)[number];

export type EngineSettings = {
  direction: 'vertical' | 'horizontal';
  fingerDraws: 'auto' | 'on' | 'off';
  gestures: Record<GestureName, GestureAction>;
  snapShapes: boolean;
  /** Swiping or pulling past the last page adds a new one. Off, a new page only comes from the + button. */
  swipeNewPage: boolean;
};

export type SelectionInfo = {
  count: number; rect: Box; hasImage: boolean; hasText: boolean; hasStroke: boolean; mark: MarkElement | null;
  /** The look of the one text box selected, for the text bar to show and change. */
  text: TextStyle | null;
};

export type EngineEvents = {
  onPage: (index: number) => void;
  onSelection: (info: SelectionInfo | null) => void;
  onZoom: (percent: number) => void;
  onEnd: (atEnd: boolean) => void;
  onTool: (tool: ToolName) => void;
  /** A touch given a job in Settings: what to do is up to the screen around the canvas. */
  onGesture: (action: GestureAction, gesture: GestureName) => void;
  onSay: (text: string) => void;
  onEditing: (style: TextStyle | null) => void;
  onInkTap: (stroke: StrokeElement) => void;
  onFollow: (mark: MarkElement) => void;
  onUndoState: () => void;
};

/** What's been cut or copied, kept across notebooks until something replaces it. */
export const noteClipboard: { elements: PageElement[]; notebook: string } = { elements: [], notebook: '' };

const MAX_CACHE_PIXELS = 6_000_000;
const KEEP_CACHED = 5;
const PAGE_GAP = 16;
const SIDE_PAD = 12;
const END_PAD = 90;
const MAX_ZOOM_FACTOR = 8;
const MIN_ZOOM_FACTOR = 0.35;
/** Turning a page, side to side: how long the slide takes, and how far a swipe must go to turn one. */
const PAGE_TURN_MS = 280;
const TURN_FRACTION = 0.22;
const TURN_SPEED = 0.3;
const TAP_PIXELS = 10;
const TAP_MS = 350;
const QUICK_TAP_MOVE_PIXELS = 18;
const PEN_QUIET_MS = 450;
const SETTLE_MS = 140;
const HOLD_MS = 550;
/** Points written before the oldest of them are drawn for good, how many stay redrawn each frame, and how far the two overlap. */
const SETTLE_AFTER = 48;
const KEEP_WET = 20;
/** How far, along the page, each stretch of a line being written runs back over the one before. */
const STRETCH_OVERLAP = 6;
const HOLD_FINGER_MS = 500;
const DOUBLE_TAP_MS = 280;
const HOLD_STILL_PIXELS = 3;
const MIN_POINT_PIXELS = 0.6;
const HANDLE_PIXELS = 26;
const SELECT_PAD = 5;
const ERASER_MIN_PIXELS = 4;
const PEN_SEEN_KEY = 'notes-pen-seen';

type PageRect = { page: PageRecord; x: number; y: number };
type Cached = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; version: number; token: string; scale: number; hasPdf: boolean };

type Wet = {
  pointer: number;
  page: PageRecord;
  /** Points in page space. */
  pts: number[];
  style: StrokeStyle;
  color: string;
  width: number;
  /** A clean shape it's been snapped to, by holding still or with the shape tool. */
  snapped: number[] | null;
  snappedKind: ShapeKind | null;
  startedAt: number;
  anchorX: number;
  anchorY: number;
  isFinger: boolean;
  /** How many points are already drawn for good on the settled layer: only the rest is redrawn each frame. */
  settledPoints: number;
  /** The pen line smoothed so far, carried on as points come in rather than done again each frame. */
  smoothing: Smoothing | null;
  /** How far zoomed in it's being written: its smoothing is that much finer, so it's the same on the glass. */
  detail: number;
};

type Selection = {
  page: string;
  ids: Set<string>;
  box: Box;
  move: Move;
  drag: { pointer: number; kind: 'move' | 'scale' | 'rotate' | 'stretch'; side?: Side; editOnTap?: boolean; startX: number; startY: number; start: Move; startAngle: number; startDistance: number; moved: boolean } | null;
};

type Editing = { page: string; element: TextElement; isNew: boolean; box: HTMLTextAreaElement; grip: HTMLDivElement };

const pressureOf = (e: PointerEvent) => (e.pointerType === 'pen' && e.pressure > 0 ? Math.min(1, Math.pow(e.pressure, 0.6)) : 0.5);

export class NoteCanvas {
  private view: HTMLCanvasElement;
  private live: HTMLCanvasElement;
  /** The part of the line being written that is well behind the pencil, drawn once. */
  private settled: HTMLCanvasElement;
  private viewCtx: CanvasRenderingContext2D;
  private liveCtx: CanvasRenderingContext2D;
  private settledCtx: CanvasRenderingContext2D;
  private assets: Assets;
  private rects: PageRect[] = [];
  private contentW = 612;
  private contentH = 792;
  private fitZ = 1;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private camX = 0;
  private camY = 0;
  private z = 1;
  private caches = new Map<string, Cached>();
  private frame = 0;
  private moving = false;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private momentum = 0;
  private velocity = { x: 0, y: 0 };
  private samples: { x: number; y: number; at: number }[] = [];
  private currentIndex = -1;
  private atEnd = false;
  private lastZoomSaid = 100;
  private region: { key: string; canvas: HTMLCanvasElement; x: number; y: number } | null = null;
  private regionWanted = '';
  private unsubscribe: () => void;
  private observer: ResizeObserver;

  private tools: Tools;
  private settings: EngineSettings;
  private penSeen = false;
  private lastPenAt = 0;
  private touches = new Map<number, { x: number; y: number; startX: number; startY: number; at: number }>();
  private palms = new Set<number>();
  private pinch: { distance: number; midX: number; midY: number; moved: boolean; at: number; fingers: number; startZ: number; zoomed: boolean } | null = null;
  private pinchFrame = 0;
  private wet: Wet | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private scratchedPointer: number | null = null;
  private erasing: { pointer: number; page: PageRecord; lastX: number; lastY: number; steps: Step[] } | null = null;
  private lasso: { pointer: number; page: PageRecord; points: number[] } | null = null;
  /** A press with the Text tool: a tap places a text box, a drag draws one (`box`, in page space). */
  private tapPointer: { pointer: number; x: number; y: number; at: number; box?: { page: PageRecord; x0: number; y0: number; x1: number; y1: number } } | null = null;
  private selection: Selection | null = null;
  private editing: Editing | null = null;
  private revealed = new Set<string>();
  private playback: { startedAt: number; at: number } | null = null;
  private lastTap = { at: 0, x: 0, y: 0 };
  private wheelTimer = 0;
  /** Side to side, the page you're on: the camera stays on it until a swipe turns to another. */
  private turnedTo: string | null = null;
  /** A finger is moving the page, so it can be pulled past the edge towards the next one. */
  private dragging = false;
  /** Sliding to a page: the camera is between pages on purpose. */
  private turning = false;
  /** A trackpad pushing at the edge of a page, and whether that push has turned one already. */
  private wheelPush = 0;
  private wheelTurned = false;

  constructor(private host: HTMLElement, private doc: NotebookDoc, tools: Tools, settings: EngineSettings, private events: EngineEvents) {
    this.tools = tools;
    this.settings = settings;
    this.view = document.createElement('canvas');
    this.live = document.createElement('canvas');
    this.settled = document.createElement('canvas');
    this.settled.className = 'nt-live';
    this.view.className = 'nt-view';
    this.live.className = 'nt-live';
    host.append(this.view, this.settled, this.live);
    this.viewCtx = this.view.getContext('2d', { alpha: false })!;
    this.liveCtx = this.live.getContext('2d')!;
    this.settledCtx = this.settled.getContext('2d')!;
    this.assets = new Assets(doc.notebook, () => this.invalidateAll());
    try { this.penSeen = localStorage.getItem(PEN_SEEN_KEY) === 'yes'; } catch { /* Private browsing: it'll notice again. */ }

    this.unsubscribe = doc.subscribe((page) => this.docChanged(page));
    this.observer = new ResizeObserver(() => this.fitToHost());
    this.observer.observe(host);
    host.addEventListener('pointerdown', this.onDown);
    host.addEventListener('pointermove', this.onMove);
    host.addEventListener('pointerup', this.onUp);
    host.addEventListener('pointercancel', this.onUp);
    host.addEventListener('wheel', this.onWheel, { passive: false });
    host.addEventListener('touchstart', this.stopScroll, { passive: false });
    host.addEventListener('touchmove', this.stopScroll, { passive: false });
    window.addEventListener('keydown', this.onKey);
    document.fonts?.ready.then(() => this.invalidateAll()).catch(() => {});
    this.fitToHost(true);
  }

  destroy() {
    this.commitSelection();
    this.finishEditing();
    this.unsubscribe();
    this.observer.disconnect();
    const host = this.host;
    host.removeEventListener('pointerdown', this.onDown);
    host.removeEventListener('pointermove', this.onMove);
    host.removeEventListener('pointerup', this.onUp);
    host.removeEventListener('pointercancel', this.onUp);
    host.removeEventListener('wheel', this.onWheel);
    host.removeEventListener('touchstart', this.stopScroll);
    host.removeEventListener('touchmove', this.stopScroll);
    window.removeEventListener('keydown', this.onKey);
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.momentum) cancelAnimationFrame(this.momentum);
    if (this.pinchFrame) cancelAnimationFrame(this.pinchFrame);
    if (this.settleTimer) clearTimeout(this.settleTimer);
    if (this.holdTimer) clearTimeout(this.holdTimer);
    if (this.twoTapTimer) clearTimeout(this.twoTapTimer);
    this.cancelFingerHold();
    this.view.remove();
    this.live.remove();
    this.settled.remove();
    this.assets.destroy();
    this.caches.clear();
  }

  // ── Where everything is ──────────────────────────────────────────────────────

  private layout() {
    const pages = this.doc.pages;
    const vertical = this.settings.direction === 'vertical';
    const across = Math.max(1, ...pages.map((page) => (vertical ? page.w : page.h)));
    const narrowest = Math.min(...pages.map((page) => page.w));
    // Side to side, pages sit far enough apart that only one shows until you swipe.
    const gap = vertical
      ? PAGE_GAP / Math.max(0.3, this.fitZ)
      : Math.max(PAGE_GAP / this.fitZ, (this.width / this.fitZ - narrowest) / 2 + PAGE_GAP / this.fitZ);
    let along = 0;
    this.rects = pages.map((page) => {
      const rect = vertical
        ? { page, x: (across - page.w) / 2, y: along }
        : { page, x: along, y: (across - page.h) / 2 };
      along += (vertical ? page.h : page.w) + gap;
      return rect;
    });
    const length = Math.max(1, along - gap);
    this.contentW = vertical ? across : length;
    this.contentH = vertical ? length : across;
  }

  private fitToHost(first = false) {
    this.measure();
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return;
    if (!first && width === this.width && height === this.height) return;
    const anchor = first ? null : this.centerAnchor();
    const relativeZoom = this.z / this.fitZ;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    for (const canvas of [this.view, this.settled, this.live]) {
      canvas.width = Math.round(width * this.dpr);
      canvas.height = Math.round(height * this.dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    this.layoutAndFit();
    this.z = first ? this.fitZ : relativeZoom * this.fitZ;
    this.caches.clear();
    this.layout();
    if (anchor) this.showAnchor(anchor);
    else this.showPageTop(0);
    this.requestPaint();
  }

  private layoutAndFit() {
    const vertical = this.settings.direction === 'vertical';
    if (vertical) {
      const widest = Math.max(1, ...this.doc.pages.map((page) => page.w));
      this.fitZ = (this.width - SIDE_PAD * 2) / widest;
    } else {
      // The whole page on the screen, like a notebook open in front of you.
      const roomW = this.width - SIDE_PAD * 2;
      const roomH = this.height - this.topInset - SIDE_PAD * 2;
      const fits = this.doc.pages.map((page) => Math.min(roomW / page.w, roomH / page.h));
      this.fitZ = Math.max(0.05, fits.length ? Math.min(...fits) : 1);
      if (this.z < this.fitZ) this.z = this.fitZ;
    }
    this.layout();
  }

  private pageAt(x: number, y: number, slop = 0) {
    const wx = (x - this.camX) / this.z;
    const wy = (y - this.camY) / this.z;
    return this.rects.find((r) => wx >= r.x - slop && wx <= r.x + r.page.w + slop && wy >= r.y - slop && wy <= r.y + r.page.h + slop) ?? null;
  }

  private rectOf(page: string) {
    return this.rects.find((r) => r.page.id === page) ?? null;
  }

  private toPage(rect: PageRect, x: number, y: number): [number, number] {
    return [(x - this.camX) / this.z - rect.x, (y - this.camY) / this.z - rect.y];
  }

  /**
   * Where the canvas sits in the window. Measured when a touch starts and when the window
   * changes, not on every pencil event: measuring right after the screen has changed makes the
   * browser lay the page out again there and then, in the middle of a stroke.
   */
  private origin = { left: 0, top: 0 };

  private measure() {
    const box = this.host.getBoundingClientRect();
    this.origin = { left: box.left, top: box.top };
  }

  private position(e: PointerEvent) {
    return { x: e.clientX - this.origin.left, y: e.clientY - this.origin.top };
  }

  private visibleRects() {
    const left = -this.camX / this.z;
    const top = -this.camY / this.z;
    const right = left + this.width / this.z;
    const bottom = top + this.height / this.z;
    return this.rects.filter((r) => r.x < right && r.x + r.page.w > left && r.y < bottom && r.y + r.page.h > top);
  }

  private verticalBounds() {
    const top = this.topInset + SIDE_PAD;
    const size = this.contentH * this.z;
    if (size + top + END_PAD <= this.height) {
      const mid = top + (this.height - top - END_PAD - size) / 2;
      return { lo: mid, hi: mid };
    }
    return { lo: this.height - size - END_PAD, hi: top };
  }

  private clampCamera() {
    const fit = (cam: number, content: number, view: number, start: number, end: number) => {
      const size = content * this.z;
      if (size + start + end <= view) return start + (view - start - end - size) / 2;
      return Math.max(view - size - end, Math.min(start, cam));
    };
    const vertical = this.settings.direction === 'vertical';
    const top = this.topInset + SIDE_PAD;
    if (this.paged && this.rects.length) {
      if (!this.turning) {
        const { lo, hi } = this.pageRange(this.turnedRect());
        const give = this.dragging ? this.width : 0;
        this.camX = Math.max(lo - give, Math.min(hi + give, this.camX));
      }
      this.camY = fit(this.camY, this.contentH, this.height, top, SIDE_PAD);
      return;
    }
    this.camX = fit(this.camX, this.contentW, this.width, vertical ? SIDE_PAD : END_PAD, vertical ? SIDE_PAD : END_PAD);
    if (vertical) {
      const { lo, hi } = this.verticalBounds();
      const give = this.dragging && !this.turning && !this.pinch?.zoomed && this.rects.length ? this.height * 0.5 : 0;
      this.camY = Math.max(lo - give, Math.min(hi, this.camY));
      return;
    }
    this.camY = fit(this.camY, this.contentH, this.height, top, SIDE_PAD);
  }

  private get paged() {
    return this.settings.direction === 'horizontal';
  }

  /** As far out as you can zoom: side to side, the whole page and no further. */
  private get minZ() {
    return this.paged ? this.fitZ : this.fitZ * MIN_ZOOM_FACTOR;
  }

  private turnedRect() {
    return this.rectOf(this.turnedTo ?? '') ?? this.rects[Math.max(0, Math.min(this.rects.length - 1, this.currentIndex))] ?? this.rects[0];
  }

  /** Where the camera can be, side to side, to show this page: in the middle, or from edge to edge when zoomed in. */
  private pageRange(rect: PageRect) {
    const size = rect.page.w * this.z;
    if (size + SIDE_PAD * 2 <= this.width) {
      const middle = (this.width - size) / 2 - rect.x * this.z;
      return { lo: middle, hi: middle };
    }
    return { lo: this.width - SIDE_PAD - (rect.x + rect.page.w) * this.z, hi: SIDE_PAD - rect.x * this.z };
  }

  /** How much of the top of the window the toolbar covers, so pages can scroll clear of it. */
  setTopInset(inset: number) {
    if (inset === this.topInset) return;
    const anchor = this.rects.length ? this.centerAnchor() : null;
    this.topInset = inset;
    if (this.settings.direction === 'horizontal') {
      this.layoutAndFit();
      this.z = this.fitZ;
      this.caches.clear();
    }
    if (anchor) this.showAnchor(anchor);
    this.settle();
  }

  private topInset = 0;

  /** Whichever page the middle of the window is over, and where. */
  private centerAnchor() {
    const wx = (this.width / 2 - this.camX) / this.z;
    const wy = (this.height / 2 - this.camY) / this.z;
    let best = this.rects[0];
    let bestDistance = Infinity;
    for (const rect of this.rects) {
      const dx = Math.max(rect.x - wx, 0, wx - rect.x - rect.page.w);
      const dy = Math.max(rect.y - wy, 0, wy - rect.y - rect.page.h);
      const distance = dx + dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = rect;
      }
    }
    return best ? { page: best.page.id, fx: (wx - best.x) / best.page.w, fy: (wy - best.y) / best.page.h } : null;
  }

  private showAnchor(anchor: { page: string; fx: number; fy: number }) {
    const rect = this.rectOf(anchor.page);
    if (!rect) return;
    this.turnedTo = rect.page.id;
    this.camX = this.width / 2 - (rect.x + anchor.fx * rect.page.w) * this.z;
    this.camY = this.height / 2 - (rect.y + anchor.fy * rect.page.h) * this.z;
    this.cameraMoved();
  }

  private showPageTop(index: number) {
    const rect = this.rects[Math.max(0, Math.min(this.rects.length - 1, index))];
    if (!rect) return;
    this.turnedTo = rect.page.id;
    if (this.settings.direction === 'vertical') this.camY = this.topInset + SIDE_PAD - rect.y * this.z;
    else this.camX = this.pageRange(rect).hi;
    this.cameraMoved();
  }

  goToPage(index: number) {
    this.stopMomentum();
    this.commitSelection();
    this.showPageTop(index);
    this.settle();
  }

  goToPageId(page: string) {
    this.goToPage(this.rects.findIndex((r) => r.page.id === page));
  }

  /** Where the middle of the window is, to come back to next time. */
  place() {
    return this.centerAnchor();
  }

  restorePlace(place: { page: string; fx: number; fy: number } | null | undefined) {
    if (place && this.rectOf(place.page)) {
      const rect = this.rectOf(place.page)!;
      this.turnedTo = rect.page.id;
      if (this.settings.direction === 'vertical') this.camY = this.height / 2 - (rect.y + place.fy * rect.page.h) * this.z;
      else this.camX = this.width / 2 - (rect.x + place.fx * rect.page.w) * this.z;
      this.cameraMoved();
      this.settle();
    }
  }

  get currentPage() {
    return this.rects[Math.max(0, this.currentIndex)]?.page ?? this.doc.pages[0];
  }

  private cameraMoved() {
    this.clampCamera();
    this.region = null;
    this.moving = true;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.settle(), SETTLE_MS);
    const shown = this.paged ? this.turnedRect()?.page.id : this.centerAnchor()?.page;
    const index = shown ? this.rects.findIndex((r) => r.page.id === shown) : 0;
    if (index !== this.currentIndex) {
      this.currentIndex = index;
      this.events.onPage(index);
    }
    const end = this.settings.direction === 'vertical'
      ? this.camY + this.contentH * this.z < this.height + 40
      : this.camX + this.contentW * this.z < this.width + 40;
    if (end !== this.atEnd) {
      this.atEnd = end;
      this.events.onEnd(end);
    }
    this.positionEditor();
    this.emitSelection();
    this.requestPaint();
  }

  private settle() {
    this.moving = false;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.requestPaint();
    const keep = new Set<string>();
    const index = Math.max(0, this.currentIndex);
    for (let i = Math.max(0, index - 6); i < Math.min(this.rects.length, index + 7); i++) keep.add(this.rects[i].page.id);
    this.doc.release(keep);
  }

  setSettings(settings: EngineSettings) {
    const turned = settings.direction !== this.settings.direction;
    const anchor = turned ? this.centerAnchor() : null;
    this.settings = settings;
    if (turned) {
      this.layoutAndFit();
      this.z = this.fitZ;
      this.caches.clear();
      this.camX = 0;
      this.camY = 0;
      if (anchor) this.showAnchor(anchor);
      this.settle();
    }
  }

  setTools(tools: Tools) {
    const before = this.tools.tool;
    this.tools = tools;
    if (before !== tools.tool) {
      if (before === 'lasso' || before === 'text') this.commitSelection();
      if (before === 'text') this.finishEditing();
    }
  }

  /** Canvases are inverted by CSS for night view. Only the desk colour needs to know. */
  setNight(night: boolean) {
    this.host.classList.toggle('is-night', night);
    this.desk = '';
    this.viewKey = '';
    this.requestPaint();
  }

  setPlayback(playback: { startedAt: number; at: number } | null) {
    this.playback = playback;
    this.paintLive();
  }

  fit() {
    const anchor = this.paged ? null : this.centerAnchor();
    this.z = this.fitZ;
    if (this.paged) this.showPageTop(this.rects.indexOf(this.turnedRect()));
    else if (anchor) this.showAnchor(anchor);
    this.sayZoom(true);
    this.settle();
  }

  private sayZoom(force = false) {
    const percent = Math.round((this.z / this.fitZ) * 100);
    if (force || percent !== this.lastZoomSaid) {
      this.lastZoomSaid = percent;
      this.events.onZoom(percent);
    }
  }

  // ── Painting ─────────────────────────────────────────────────────────────────

  private docChanged(page: string | null) {
    const pagesNow = this.doc.pages.map((p) => `${p.id}:${p.order}:${p.w}:${p.h}:${p.updatedAt}`).join();
    if (page === null && pagesNow !== this.layoutToken) {
      this.layoutToken = pagesNow;
      const anchor = this.rects.length ? this.centerAnchor() : null;
      this.layoutAndFit();
      if (!this.rects.length) return;
      if (anchor && this.rectOf(anchor.page)) this.showAnchor(anchor);
      else this.cameraMoved();
      if (this.moving) this.settle();
      for (const rect of this.rects) {
        const cached = this.caches.get(rect.page.id);
        if (cached) cached.version = -1;
      }
    }
    if (this.selection) {
      // Undo or another device may have taken selected things away.
      const held = [...this.selection.ids].filter((id) => this.doc.element(this.selection!.page, id));
      if (held.length !== this.selection.ids.size) {
        this.selection.ids = new Set(held);
        if (!held.length) this.clearSelection();
      }
    }
    this.events.onUndoState();
    this.requestPaint();
  }

  private layoutToken = '';

  /** Ready to show: the pages are loaded, and the first look at them is about to happen. */
  start() {
    this.layoutToken = this.doc.pages.map((p) => `${p.id}:${p.order}:${p.w}:${p.h}:${p.updatedAt}`).join();
    this.layoutAndFit();
    this.z = this.fitZ;
    this.camX = 0;
    this.camY = 0;
    this.currentIndex = -1;
    this.showPageTop(0);
    this.settle();
    this.sayZoom(true);
  }

  invalidateAll() {
    this.viewKey = '';
    for (const cached of this.caches.values()) cached.version = -1;
    this.region = null;
    this.requestPaint();
  }

  requestPaint() {
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private cacheScale(page: PageRecord) {
    return Math.min(this.dpr * this.fitZ, Math.sqrt(MAX_CACHE_PIXELS / (page.w * page.h)));
  }

  private cacheToken() {
    return `${this.selection ? [...this.selection.ids].join() : ''}|${this.editing?.element.id ?? ''}|${[...this.revealed].join()}`;
  }

  /** What's lifted off the page for now: a selection being moved, or the text box being typed in. */
  private hiddenFor(page: string) {
    const hidden = new Set(this.selection?.page === page ? this.selection.ids : []);
    if (this.editing?.page === page) hidden.add(this.editing.element.id);
    return hidden;
  }

  /** Changes whenever what's on a page does. A loaded page never matches one that was drawn before it had loaded. */
  private pageStamp(page: string) {
    return this.doc.version(page) + (this.doc.isLoaded(page) ? 0.5 : 0);
  }

  /** A page as a flat picture, redrawn if it's out of date. Only one per frame, so scrolling fast doesn't stall. */
  private cacheFor(rect: PageRect, budget: { left: number }) {
    const { page } = rect;
    const scale = this.cacheScale(page);
    const token = this.cacheToken();
    const version = this.pageStamp(page.id);
    let cached = this.caches.get(page.id);
    if (!this.doc.isLoaded(page.id)) {
      void this.doc.ensure(page.id).then(() => this.requestPaint());
      // Let go of to save memory, and on its way back: the old picture is still right until it arrives.
      if (cached && cached.scale === scale) return cached;
    }
    const current = cached && cached.scale === scale && cached.version === version && cached.token === token;
    if (current) {
      this.caches.delete(page.id);
      this.caches.set(page.id, cached!);
      return cached!;
    }
    if (budget.left <= 0) return cached ?? null;
    budget.left -= 1;
    if (!cached || cached.scale !== scale) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(page.w * scale));
      canvas.height = Math.max(1, Math.round(page.h * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return null;
      cached = { canvas, ctx, version: -1, token: '', scale, hasPdf: false };
    }
    const { ctx } = cached;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPaper(ctx, page);
    cached.hasPdf = false;
    if (page.pdf) {
      const sheet = this.assets.pdfPage(page.pdf, scale);
      if (sheet) {
        ctx.drawImage(sheet.canvas, 0, 0, page.w, page.h);
        cached.hasPdf = true;
      }
    }
    drawElements(ctx, this.doc.elementsOf(page.id), page, this.assets, { hidden: this.hiddenFor(page.id), revealed: this.revealed });
    cached.version = version;
    cached.token = token;
    this.caches.delete(page.id);
    this.caches.set(page.id, cached);
    return cached;
  }

  private trimCaches(visible: PageRect[]) {
    const onScreen = new Set(visible.map((r) => r.page.id));
    for (const id of this.caches.keys()) {
      if (this.caches.size <= KEEP_CACHED) break;
      if (!onScreen.has(id)) this.caches.delete(id);
    }
  }

  /** Whether the flat picture is as sharp as this zoom can show. */
  private isSharpAtThisZoom(page: PageRecord) {
    return Math.abs((this.z * this.dpr) / this.cacheScale(page) - 1) < 0.04;
  }

  private paint() {
    // Still, with nothing changed since the last full paint: what's on screen is already right.
    if (!this.moving && this.viewKey && this.viewKey === this.frameKey()) {
      this.paintLive();
      return;
    }
    this.viewKey = '';
    const ctx = this.viewCtx;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = this.deskColor();
    ctx.fillRect(0, 0, this.width, this.height);
    const visible = this.visibleRects();
    const budget = { left: 1 };
    let needsMore = false;
    for (const rect of visible) {
      const x = rect.x * this.z + this.camX;
      const y = rect.y * this.z + this.camY;
      const w = rect.page.w * this.z;
      const h = rect.page.h * this.z;
      const sharp = !this.moving && !this.isSharpAtThisZoom(rect.page);
      if (sharp) {
        this.paintSharp(ctx, rect, x, y);
      } else {
        const cached = this.cacheFor(rect, budget);
        if (cached) {
          // Exactly one screen pixel to one picture pixel is what looks crisp, so land on whole pixels.
          const px = (v: number) => Math.round(v * dpr) / dpr;
          ctx.drawImage(cached.canvas, px(x), px(y), px(w), px(h));
        } else {
          ctx.fillStyle = rect.page.paper;
          ctx.fillRect(x, y, w, h);
        }
        const now = this.caches.get(rect.page.id);
        if (!now || now.token !== this.cacheToken() || now.version !== this.pageStamp(rect.page.id)) needsMore = this.doc.isLoaded(rect.page.id) || needsMore;
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    }
    this.trimCaches(visible);
    // Every page here drawn complete: remember it, so the next paint can be skipped.
    if (!this.moving && !needsMore && visible.length && visible.every((r) => this.doc.isLoaded(r.page.id))) {
      this.viewKey = this.frameKey();
    }
    this.paintLive();
    if (needsMore) this.requestPaint();
    if (!this.moving && visible.length) this.loadAround();
  }

  /** Read from the stylesheet, so it follows the app's theme. Night view inverts it along with the pages. */
  private deskColor() {
    if (!this.desk) this.desk = getComputedStyle(this.host).getPropertyValue('--nt-desk').trim() || '#3a3d46';
    return this.desk;
  }

  private desk = '';

  /** Pages either side of what's on screen, ready before they're needed. */
  private loadAround() {
    const index = this.currentIndex;
    for (const i of [index - 1, index + 1, index + 2]) {
      const rect = this.rects[i];
      if (rect && !this.doc.isLoaded(rect.page.id)) void this.doc.ensure(rect.page.id);
    }
  }

  /** A page drawn straight to the screen at this exact zoom, clipped to what shows. */
  private paintSharp(ctx: CanvasRenderingContext2D, rect: PageRect, x: number, y: number) {
    const { page } = rect;
    if (!this.doc.isLoaded(page.id)) void this.doc.ensure(page.id).then(() => this.requestPaint());
    const dpr = this.dpr;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, page.w * this.z, page.h * this.z);
    ctx.clip();
    ctx.setTransform(dpr * this.z, 0, 0, dpr * this.z, dpr * x, dpr * y);
    drawPaper(ctx, page);
    if (page.pdf) {
      const sheet = this.assets.pdfPage(page.pdf, this.cacheScale(page));
      if (sheet) ctx.drawImage(sheet.canvas, 0, 0, page.w, page.h);
      const region = this.pdfRegionFor(page, x, y);
      if (region) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(region.canvas, region.x, region.y);
        ctx.setTransform(dpr * this.z, 0, 0, dpr * this.z, dpr * x, dpr * y);
      }
    }
    drawElements(ctx, this.doc.elementsOf(page.id), page, this.assets, { hidden: this.hiddenFor(page.id), revealed: this.revealed });
    ctx.restore();
  }

  /** The part of a PDF page on screen, drawn at this zoom. It takes a moment, so it arrives on a later paint. */
  private pdfRegionFor(page: PageRecord, x: number, y: number) {
    const left = Math.max(0, Math.floor(x * this.dpr));
    const top = Math.max(0, Math.floor(y * this.dpr));
    const right = Math.min(this.view.width, Math.ceil((x + page.w * this.z) * this.dpr));
    const bottom = Math.min(this.view.height, Math.ceil((y + page.h * this.z) * this.dpr));
    if (right <= left || bottom <= top) return null;
    const key = `${page.id}/${left}/${top}/${right}/${bottom}/${this.z}/${x}/${y}`;
    if (this.region?.key === key) return this.region;
    if (this.regionWanted !== key && page.pdf) {
      this.regionWanted = key;
      const canvas = document.createElement('canvas');
      canvas.width = right - left;
      canvas.height = bottom - top;
      const scale = this.z * this.dpr;
      void this.assets.pdfRegion(page.pdf, canvas, scale, x * this.dpr - left, y * this.dpr - top).then((drew) => {
        if (!drew || this.regionWanted !== key) return;
        this.region = { key, canvas, x: left, y: top };
        this.requestPaint();
      });
    }
    return null;
  }

  private pageTransform(ctx: CanvasRenderingContext2D, rect: PageRect) {
    const dpr = this.dpr;
    ctx.setTransform(dpr * this.z, 0, 0, dpr * this.z, dpr * (rect.x * this.z + this.camX), dpr * (rect.y * this.z + this.camY));
  }

  private blend = 'normal';
  /** The part of the live layer the last wet line covered, so only that needs clearing next frame. */
  private wetArea: { x: number; y: number; w: number; h: number } | null = null;

  /** Just the wet line, drawn over only the part it covers. The common case while writing, so it's kept cheap. */
  /**
   * The line being written. Working out a pen line's outline costs more the longer it gets, and
   * doing it all again every frame made long strokes stutter. So once a stretch of it is well
   * behind the pencil, it's drawn once onto the settled layer, and each frame only redraws the
   * last stretch, over a small area: the same small cost however long the stroke.
   */
  private paintWetOnly() {
    const wet = this.wet!;
    const rect = this.rectOf(wet.page.id);
    const ctx = this.liveCtx;
    const started = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const pen = !wet.snapped && (wet.style === 'ball' || wet.style === 'fountain' || wet.style === 'brush');
    const camera = `${this.camX},${this.camY},${this.z}`;
    if (this.settledDirty && (!pen || camera !== this.settledCamera)) this.clearSettled();
    if (!this.settledDirty) wet.settledPoints = 0;
    this.settledCamera = camera;
    // A pen line is smoothed once, end to end, and drawn in stretches of that: stretches
    // smoothed on their own meet with a kink, which shows once you're zoomed in.
    if (pen && !wet.smoothing) wet.smoothing = startSmoothing(STROKE_OPTIONS[wet.style as 'ball' | 'fountain' | 'brush']?.streamline ?? 0.5, wet.width, wet.detail);
    const smooth = pen ? smoothLine(wet.smoothing!, wet.pts) : null;
    if (rect && smooth && smooth.length - wet.settledPoints > SETTLE_AFTER) {
      const upTo = smooth.length - KEEP_WET;
      const from = wet.settledPoints ? this.stretchStart(smooth, wet.settledPoints, wet.width) : 0;
      this.drawStretch(this.settledCtx, rect, wet, smooth.slice(from, upTo), false);
      wet.settledPoints = upTo;
      this.settledDirty = true;
    }
    const tailFrom = smooth && wet.settledPoints ? this.stretchStart(smooth, wet.settledPoints, wet.width) : 0;
    const tailPoints = smooth?.slice(tailFrom) ?? null;
    const tail = wet.snapped ?? (tailPoints ? tailPoints.flatMap((point) => [point.point[0], point.point[1], 0]) : wet.pts);
    const box = boundsOf(tail, wet.width * 2);
    const dpr = this.dpr;
    const area = rect ? {
      x: Math.floor(((rect.x + box.x) * this.z + this.camX) * dpr) - 2,
      y: Math.floor(((rect.y + box.y) * this.z + this.camY) * dpr) - 2,
      w: Math.ceil(box.w * this.z * dpr) + 4,
      h: Math.ceil(box.h * this.z * dpr) + 4,
    } : null;
    if (this.wetArea) ctx.clearRect(this.wetArea.x, this.wetArea.y, this.wetArea.w, this.wetArea.h);
    if (area) ctx.clearRect(area.x, area.y, area.w, area.h);
    this.wetArea = area;
    if (rect && tailPoints) this.drawStretch(ctx, rect, wet, tailPoints, true);
    else if (rect) this.drawPiece(ctx, rect, wet, tail, { start: true, end: true });
    this.strokeLog.drawMs = Math.max(this.strokeLog.drawMs, performance.now() - started);
  }

  /**
   * Where the next stretch starts: back far enough over the last one that its end, which is cut
   * short and rounded off, is drawn over. Measured along the page, not in points, because zoomed
   * in the pencil's points come far closer together on the page.
   */
  private stretchStart(points: StrokePoint[], settled: number, width: number) {
    const back = Math.max(STRETCH_OVERLAP, width * 3);
    const reach = points[settled - 1].runningLength - back;
    let i = Math.max(0, settled - 4);
    while (i > 0 && points[i].runningLength > reach) i -= 1;
    return i;
  }

  private drawStretch(ctx: CanvasRenderingContext2D, rect: PageRect, wet: Wet, points: StrokePoint[], isEnd: boolean) {
    this.pageTransform(ctx, rect);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, rect.page.w, rect.page.h);
    ctx.clip();
    drawWetStretch(ctx, points, wet.style as 'ball' | 'fountain' | 'brush', wet.color, wet.width, isEnd, wet.detail);
    ctx.restore();
  }

  private drawPiece(ctx: CanvasRenderingContext2D, rect: PageRect, wet: Wet, pts: number[], ends: { start: boolean; end: boolean }) {
    this.pageTransform(ctx, rect);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, rect.page.w, rect.page.h);
    ctx.clip();
    if (wet.style === 'marker' && isDark(rect.page.paper)) ctx.globalAlpha = 0.42;
    drawWet(ctx, pts, wet.style, wet.color, wet.width, !!wet.snapped, ends, wet.detail);
    ctx.restore();
  }

  private settledDirty = false;
  private settledCamera = '';

  /** The settled layer is only for the line being written: once it's on the page, it goes. */
  private clearSettled() {
    if (!this.settledDirty) return;
    this.settledCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.settledCtx.clearRect(0, 0, this.settled.width, this.settled.height);
    this.settledDirty = false;
  }

  private paintLive() {
    const ctx = this.liveCtx;
    if (this.wet && !this.lasso && !this.selection && !this.playback && !this.flashing) {
      const blend = this.wet.style === 'marker' && !isDark(this.wet.page.paper) ? 'multiply' : 'normal';
      if (blend !== this.blend) {
        this.blend = blend;
        this.live.style.mixBlendMode = blend;
      }
      this.paintWetOnly();
      return;
    }
    this.clearSettled();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.live.width, this.live.height);
    this.wetArea = null;
    const blend = this.wet?.style === 'marker' && !isDark(this.wet.page.paper) ? 'multiply' : 'normal';
    if (blend !== this.blend) {
      this.blend = blend;
      this.live.style.mixBlendMode = blend;
    }

    if (this.wet) {
      const rect = this.rectOf(this.wet.page.id);
      if (rect) {
        this.pageTransform(ctx, rect);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, rect.page.w, rect.page.h);
        ctx.clip();
        const alpha = this.wet.style === 'marker' && isDark(rect.page.paper);
        if (alpha) ctx.globalAlpha = 0.42;
        drawWet(ctx, this.wet.snapped ?? this.wet.pts, this.wet.style, this.wet.color, this.wet.width, !!this.wet.snapped, undefined, this.wet.detail);
        ctx.restore();
      }
    }

    if (this.lasso) {
      const rect = this.rectOf(this.lasso.page.id);
      if (rect && this.lasso.points.length >= 4) {
        this.pageTransform(ctx, rect);
        ctx.lineWidth = 1.2 / this.z;
        ctx.setLineDash([5 / this.z, 4 / this.z]);
        ctx.strokeStyle = '#2f6fed';
        ctx.fillStyle = 'rgba(47,111,237,0.08)';
        ctx.beginPath();
        ctx.moveTo(this.lasso.points[0], this.lasso.points[1]);
        for (let i = 2; i < this.lasso.points.length; i += 2) ctx.lineTo(this.lasso.points[i], this.lasso.points[i + 1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    if (this.tapPointer?.box) this.paintTextBoxDraft(ctx, this.tapPointer.box);
    if (this.selection) this.paintSelection(ctx);
    if (this.playback) this.paintPlayback(ctx);
    if (this.flashing) this.paintFlash(ctx);
  }

  /** A text box being drawn with the Text tool: its fill, if it'll have one, and a dashed edge. */
  private paintTextBoxDraft(ctx: CanvasRenderingContext2D, draft: { page: PageRecord; x0: number; y0: number; x1: number; y1: number }) {
    const rect = this.rectOf(draft.page.id);
    if (!rect) return;
    const box = boxFromDrag(draft.x0, draft.y0, draft.x1, draft.y1, rect.page);
    const { fill, border } = this.tools.text;
    this.pageTransform(ctx, rect);
    ctx.save();
    if (isColor(fill)) {
      ctx.fillStyle = fill;
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }
    if (isColor(border)) {
      ctx.strokeStyle = border;
      ctx.lineWidth = TEXT_BORDER_WIDTH;
      ctx.strokeRect(box.x + TEXT_BORDER_WIDTH / 2, box.y + TEXT_BORDER_WIDTH / 2, box.w - TEXT_BORDER_WIDTH, box.h - TEXT_BORDER_WIDTH);
    }
    ctx.lineWidth = 1.2 / this.z;
    ctx.setLineDash([5 / this.z, 4 / this.z]);
    ctx.strokeStyle = '#2f6fed';
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.restore();
  }

  private flashing: { page: string; box: Box; until: number } | null = null;

  /** Draw the eye to part of a page, like a line search found, for a couple of seconds. */
  flash(page: string, box: Box) {
    this.flashing = { page, box, until: performance.now() + 2200 };
    const tick = () => {
      if (!this.flashing) return;
      if (performance.now() > this.flashing.until) this.flashing = null;
      this.paintLive();
      if (this.flashing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private paintFlash(ctx: CanvasRenderingContext2D) {
    const flash = this.flashing!;
    const rect = this.rectOf(flash.page);
    if (!rect) return;
    const left = (flash.until - performance.now()) / 2200;
    this.pageTransform(ctx, rect);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, left * 1.6)) * (0.55 + 0.45 * Math.sin(performance.now() / 120) ** 2);
    ctx.fillStyle = 'rgba(255, 200, 40, 0.35)';
    ctx.strokeStyle = '#f0a020';
    ctx.lineWidth = 2 / this.z;
    const pad = 4;
    ctx.beginPath();
    ctx.rect(flash.box.x - pad, flash.box.y - pad, flash.box.w + pad * 2, flash.box.h + pad * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private paintPlayback(ctx: CanvasRenderingContext2D) {
    const now = this.playback!.startedAt + this.playback!.at;
    for (const rect of this.visibleRects()) {
      this.pageTransform(ctx, rect);
      for (const element of this.doc.elementsOf(rect.page.id)) {
        if (element.kind !== 'stroke' || element.createdAt > now || element.createdAt < now - 2500) continue;
        ctx.save();
        ctx.globalAlpha = 0.9;
        drawStroke(ctx, { ...element, color: '#f0532b', style: element.style === 'marker' ? 'ball' : element.style } as StrokeElement, false);
        ctx.restore();
      }
    }
  }

  private selectedElements() {
    if (!this.selection) return [];
    const { page, ids } = this.selection;
    return [...ids].map((id) => this.doc.element(page, id)).filter((element): element is PageElement => !!element);
  }

  private paintSelection(ctx: CanvasRenderingContext2D) {
    const selection = this.selection!;
    const rect = this.rectOf(selection.page);
    if (!rect) return;
    const { move } = selection;
    this.pageTransform(ctx, rect);
    const dark = isDark(rect.page.paper);
    const cos = Math.cos(move.rot);
    const sin = Math.sin(move.rot);
    const toScreen = ctx.getTransform();
    // Lifted off the page: everything drawn through the selection's move.
    ctx.save();
    ctx.translate(move.cx + move.dx, move.cy + move.dy);
    const along = move.scale * (move.sx ?? 1);
    const down = move.scale * (move.sy ?? 1);
    ctx.transform(cos * along, sin * along, -sin * down, cos * down, 0, 0);
    ctx.translate(-move.cx, -move.cy);
    for (const element of sortForDrawing(this.selectedElements())) drawElement(ctx, element, dark, this.assets, this.revealed);
    ctx.restore();

    ctx.setTransform(toScreen);
    const corners = this.selectionCorners();
    ctx.lineWidth = 1.4 / this.z;
    ctx.setLineDash([6 / this.z, 4 / this.z]);
    ctx.strokeStyle = '#2f6fed';
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    const handle = 6 / this.z;
    for (const [x, y] of corners) {
      ctx.beginPath();
      ctx.arc(x, y, handle, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Side handles stretch one way only, so a box can get wider without getting taller.
    for (const [, x, y] of this.sideHandles()) {
      ctx.beginPath();
      ctx.rect(x - handle * 0.8, y - handle * 0.8, handle * 1.6, handle * 1.6);
      ctx.fill();
      ctx.stroke();
    }
    const [rx, ry, tx, ty] = this.rotateHandle();
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(rx, ry);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, handle, 0, Math.PI * 2);
    ctx.fillStyle = '#2f6fed';
    ctx.fill();
  }

  private selectionCorners(): [number, number][] {
    const { box, move } = this.selection!;
    return ([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] as const)
      .map(([x, y]) => movePoint(x, y, move));
  }

  /** Where the turning handle sits, and the middle of the top edge it's joined to. */
  private rotateHandle() {
    const { box, move } = this.selection!;
    const top = movePoint(box.x + box.w / 2, box.y, move);
    const reach = movePoint(box.x + box.w / 2, box.y - 28 / (this.z * move.scale * (move.sy ?? 1)), move);
    return [reach[0], reach[1], top[0], top[1]] as const;
  }

  /** The middle of each side, where its stretch handle is. */
  private sideHandles(): [Side, number, number][] {
    const { box, move } = this.selection!;
    const midX = box.x + box.w / 2;
    const midY = box.y + box.h / 2;
    return ([['left', box.x, midY], ['right', box.x + box.w, midY], ['top', midX, box.y], ['bottom', midX, box.y + box.h]] as const)
      .map(([side, x, y]) => [side, ...movePoint(x, y, move)] as [Side, number, number]);
  }

  private emitSelection() {
    if (!this.selection) return;
    const rect = this.rectOf(this.selection.page);
    if (!rect) return;
    const corners = this.selectionCorners();
    const xs = corners.map(([x]) => (x + rect.x) * this.z + this.camX);
    const ys = corners.map(([, y]) => (y + rect.y) * this.z + this.camY);
    const elements = this.selectedElements();
    this.events.onSelection({
      count: elements.length,
      rect: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
      hasImage: elements.some((e) => e.kind === 'image'),
      hasText: elements.some((e) => e.kind === 'text'),
      hasStroke: elements.some((e) => e.kind === 'stroke'),
      mark: elements.length === 1 && elements[0].kind === 'mark' ? elements[0] : null,
      text: elements.length === 1 && elements[0].kind === 'text' ? styleOfText(elements[0]) : null,
    });
  }

  // ── Touch, pencil, mouse ─────────────────────────────────────────────────────

  private stopScroll = (e: TouchEvent) => {
    if ((e.target as Element | null)?.closest?.('.nt-text-edit, .nt-text-grip')) return;
    if (e.cancelable) e.preventDefault();
  };

  private fingerWrites() {
    if (this.settings.fingerDraws === 'on') return true;
    if (this.settings.fingerDraws === 'off') return false;
    return !this.penSeen;
  }

  private notePen() {
    this.lastPenAt = Date.now();
    if (!this.penSeen) {
      this.penSeen = true;
      try { localStorage.setItem(PEN_SEEN_KEY, 'yes'); } catch { /* It'll notice again next time. */ }
    }
  }

  private onDown = (e: PointerEvent) => {
    if ((e.target as Element | null)?.closest?.('.nt-text-edit, .nt-text-grip')) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    if (!this.wet && !this.erasing && !this.lasso && !this.touches.size) this.measure();
    // It throws for a pointer that's already gone, and that mustn't cost a stroke.
    try { this.host.setPointerCapture?.(e.pointerId); } catch { /* Then it just isn't captured. */ }
    const { x, y } = this.position(e);
    this.stopMomentum();

    if (e.pointerType === 'pen') {
      // The pencil always writes, and a palm that landed first stops counting.
      this.notePen();
      for (const id of this.touches.keys()) this.palms.add(id);
      this.touches.clear();
      this.pinch = null;
      if (this.wet?.isFinger || (this.erasing && !this.penDown) || (this.lasso && !this.penDown)) this.cancelMark();
      this.startMark(e, x, y);
      return;
    }

    if (e.pointerType === 'mouse') {
      if (e.button === 1) {
        this.touches.set(e.pointerId, { x, y, startX: x, startY: y, at: Date.now() });
        return;
      }
      this.startMark(e, x, y);
      return;
    }

    // A finger. Anything that lands while the pencil's busy, or just after, is the hand holding it.
    if (this.isMarking(true) || Date.now() - this.lastPenAt < PEN_QUIET_MS) {
      this.palms.add(e.pointerId);
      return;
    }

    this.touches.set(e.pointerId, { x, y, startX: x, startY: y, at: Date.now() });
    if (this.touches.size >= 2) {
      this.cancelFingerHold();
      // A second finger means a pinch, so the first one's mark was a false start.
      if (this.wet?.isFinger || this.erasing || this.lasso) this.cancelMark();
      if (this.selection?.drag) this.endSelectionDrag();
      const [a, b] = [...this.touches.values()];
      this.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, moved: false, at: this.pinch?.at ?? Date.now(), fingers: Math.max(this.touches.size, this.pinch?.fingers ?? 0), startZ: this.pinch?.startZ ?? this.z, zoomed: this.pinch?.zoomed ?? false };
      this.samples = [];
      return;
    }

    // Fingers can always drag a selection, and tap it away.
    if (this.selection && (this.tool() === 'lasso' || this.tool() === 'text') && this.startSelectionDrag(e, x, y)) return;
    if (this.fingerWrites() && this.tool() !== 'hand' && this.tool() !== 'text') {
      this.startMark(e, x, y);
      return;
    }
    this.samples = [{ x, y, at: performance.now() }];
    this.armFingerHold(e.pointerId);
  };

  private tool() {
    return this.tools.tool;
  }

  private isMarking(penOnly = false) {
    if (penOnly) return (!!this.wet && !this.wet.isFinger) || (!!this.erasing && this.penDown) || (!!this.lasso && this.penDown) || (!!this.selection?.drag && this.penDown) || (this.scratchedPointer !== null && this.penDown) || (!!this.tapPointer && this.penDown);
    return !!this.wet || !!this.erasing || !!this.lasso || !!this.selection?.drag || this.scratchedPointer !== null || !!this.tapPointer;
  }

  private penDown = false;

  private startMark(e: PointerEvent, x: number, y: number) {
    this.scratchedPointer = null;
    this.penDown = e.pointerType !== 'touch';
    // The eraser end of a stylus that has one.
    const erasingEnd = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
    const tool = erasingEnd ? 'eraser' : this.tool();

    if (tool === 'hand') {
      this.touches.set(e.pointerId, { x, y, startX: x, startY: y, at: Date.now() });
      this.samples = [{ x, y, at: performance.now() }];
      return;
    }
    if (this.editing) {
      this.finishEditing();
      this.penDown = false;
      return;
    }
    if (tool === 'text') {
      // A text box picked with the Text tool has the lasso's handles: drag them to move, resize
      // or turn it, or press it again to type in it. A press anywhere else lets it go.
      if (this.selection) {
        if (this.startSelectionDrag(e, x, y)) return;
        this.commitSelection();
        this.penDown = false;
        return;
      }
      this.tapPointer = { pointer: e.pointerId, x, y, at: Date.now() };
      return;
    }
    if (tool === 'lasso') {
      if (this.selection && this.startSelectionDrag(e, x, y)) return;
      this.commitSelection();
      const rect = this.pageAt(x, y);
      if (!rect) return;
      const [px, py] = this.toPage(rect, x, y);
      this.lasso = { pointer: e.pointerId, page: rect.page, points: [px, py] };
      return;
    }
    const rect = this.pageAt(x, y);
    if (!rect) return;
    if (tool === 'eraser') {
      const [px, py] = this.toPage(rect, x, y);
      this.erasing = { pointer: e.pointerId, page: rect.page, lastX: px, lastY: py, steps: [] };
      this.eraseTo(px, py);
      return;
    }
    this.beginStroke(e, tool, rect, x, y);
  }

  private beginStroke(e: PointerEvent, tool: ToolName, rect: PageRect, x: number, y: number) {
    const t = this.tools;
    const [px, py] = this.toPage(rect, x, y);
    const look: { style: StrokeStyle; color: string; width: number } =
      tool === 'marker' ? { style: 'marker', color: t.markerColor, width: t.markerWidth }
        : tool === 'tape' ? { style: 'tape', color: t.tapeColor, width: t.tapeWidth }
          : tool === 'shape' ? { style: t.shapeKind === 'auto' ? 'ball' : 'shape', color: t.shapeColor, width: t.shapeWidth }
            : { style: t.penStyle, color: t.penColor, width: t.penWidth };
    this.wet = {
      pointer: e.pointerId, page: rect.page, pts: [px, py, pressureOf(e)], ...look,
      snapped: null, snappedKind: null, startedAt: Date.now(), anchorX: x, anchorY: y, isFinger: e.pointerType === 'touch', settledPoints: 0, smoothing: null, detail: detailAt(this.z),
    };
    if (tool === 'shape' && t.shapeKind !== 'auto') {
      this.wet.snapped = shapeFromDrag(t.shapeKind, px, py, px, py, t.shapeWidth);
      this.wet.snappedKind = t.shapeKind;
    }
    if (tool === 'pen' || tool === 'marker' || tool === 'tape') this.armHold();
    this.noteStrokeStart(performance.now());
    setWriting(true);
    this.requestLive();
  }

  private liveFrame = 0;
  private requestLive() {
    if (!this.liveFrame) this.liveFrame = requestAnimationFrame((at) => {
      this.liveFrame = 0;
      const log = this.strokeLog;
      if (log.start) {
        if (log.lastFrameAt) log.slowestFrame = Math.max(log.slowestFrame, at - log.lastFrameAt);
        if (log.lastFrameAt && at - log.lastFrameAt > 24) {
          log.longFrames += 1;
          // Late because no pencil update came in time, rather than because the screen fell behind.
          if (log.pendingSince - log.lastFrameAt > 16) log.quietFrames += 1;
        }
        log.pendingSince = 0;
        log.lastFrameAt = at;
        log.paints += 1;
      }
      this.paintLive();
    });
  }

  /** Hold the pencil still at the end of a line and it snaps to the shape you were drawing, or erases what was crossed out. */
  private armHold() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    const wet = this.wet;
    if (!wet) return;
    const isPen = wet.style === 'ball' || wet.style === 'fountain' || wet.style === 'brush';
    if (!this.settings.snapShapes && !isPen) return;
    this.holdTimer = setTimeout(() => {
      const current = this.wet;
      if (!current || current !== wet || current.snapped) return;
      if (isPen) {
        const { strokes, texts } = scratchOutTargets(current.pts, current.width, this.doc.elementsOf(current.page.id));
        if (strokes.length || texts.length) {
          this.applyScratchOut(current, strokes, texts);
          return;
        }
      }
      if (!this.settings.snapShapes) return;
      const shape = recognizeShape(current.pts);
      if (!shape) return;
      // A highlighter or tape only ever goes straight.
      if (!isPen && shape.kind !== 'line') return;
      current.snapped = shape.pts;
      current.snappedKind = shape.kind;
      this.events.onSay(shape.kind === 'ellipse' ? 'Circle' : shape.kind === 'rect' ? 'Rectangle' : shape.kind === 'triangle' ? 'Triangle' : 'Straight line');
      this.requestLive();
    }, HOLD_MS);
  }

  private applyScratchOut(wet: Wet, strokes: StrokeElement[], texts: TextElement[]) {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    const pageId = wet.page.id;
    this.wet = null;
    this.scratchedPointer = wet.pointer;
    this.touches.delete(wet.pointer);
    this.strokeLog.start = 0;
    setWriting(false);

    const now = Date.now();
    const steps: Step[] = [
      ...strokes.map((el): Step => ({ type: 'element', page: pageId, before: el, after: tombstone(el, now) })),
      ...texts.map((el): Step => ({ type: 'element', page: pageId, before: el, after: tombstone(el, now) })),
    ];
    if (this.editing && this.editing.page === pageId && texts.some((t) => t.id === this.editing!.element.id)) {
      const editing = this.editing;
      this.editing = null;
      editing.box.removeEventListener('input', this.onEditorInput);
      editing.box.remove();
      editing.grip.remove();
      this.events.onEditing(null);
    }
    this.doc.apply(steps);
    this.paintLive();
    this.requestPaint();
    this.events.onSay('Erased');
  }

  private extendStroke(e: PointerEvent) {
    const wet = this.wet!;
    const rect = this.rectOf(wet.page.id);
    if (!rect) return;
    const events = e.getCoalescedEvents?.() ?? [];
    const log = this.strokeLog;
    const nowAt = performance.now();
    log.events += 1;
    log.points += Math.max(1, events.length);
    if (events.length > 1) log.coalesced = true;
    log.slowestGap = Math.max(log.slowestGap, nowAt - log.lastEventAt);
    log.lastEventAt = nowAt;
    if (!log.pendingSince) log.pendingSince = nowAt;
    // How long the update waited before the app got to it: long means the page was busy.
    const waited = nowAt - e.timeStamp;
    if (waited >= 0 && waited < 1000) log.inputDelay = Math.max(log.inputDelay, waited);
    for (const event of events.length ? events : [e]) {
      const { x, y } = this.position(event);
      const [px, py] = this.toPage(rect, x, y);
      if (wet.snapped) {
        // Once it's a clean shape, moving only stretches a line, or a dragged-out shape.
        if (wet.snappedKind && this.tool() === 'shape' && this.tools.shapeKind !== 'auto') {
          wet.snapped = shapeFromDrag(wet.snappedKind, wet.pts[0], wet.pts[1], px, py, wet.width);
        } else if (wet.snappedKind === 'line') {
          wet.snapped = shapeFromDrag('line', wet.snapped[0], wet.snapped[1], px, py);
        }
        continue;
      }
      const lastX = wet.pts[wet.pts.length - 3];
      const lastY = wet.pts[wet.pts.length - 2];
      if (Math.hypot(px - lastX, py - lastY) * this.z < MIN_POINT_PIXELS) continue;
      wet.pts.push(px, py, pressureOf(event));
      if (Math.hypot(x - wet.anchorX, y - wet.anchorY) > HOLD_STILL_PIXELS) {
        wet.anchorX = x;
        wet.anchorY = y;
        this.armHold();
      }
      // A very long stroke is carried on as a new one, so no single record gets too big.
      if (wet.pts.length >= MAX_STROKE_POINTS * 3) {
        const carry = wet.pts.slice(-3);
        this.commitWet(false);
        wet.pts = carry;
        this.clearSettled();
      }
    }
    this.requestLive();
  }

  /** How the last stroke went, for the pencil check in Settings. */
  private stats = { upAt: 0, commitMs: 0 };
  private strokeLog = { start: 0, events: 0, points: 0, coalesced: false, slowestGap: 0, lastEventAt: 0, slowestFrame: 0, lastFrameAt: 0, paints: 0, longFrames: 0, quietFrames: 0, pendingSince: 0, inputDelay: 0, drawMs: 0 };
  private recentStrokes: { ms: number; events: number; points: number; coalesced: boolean; slowestGap: number; slowestFrame: number; longFrames: number; quietFrames: number; inputDelay: number; drawMs: number; paints: number; commitMs: number }[] = [];

  /** The last strokes, measured: how often the pencil reported, and how long the screen took. */
  pencilCheck() {
    return [...this.recentStrokes];
  }

  private noteStrokeStart(at: number) {
    this.strokeLog = { start: at, events: 0, points: 0, coalesced: false, slowestGap: 0, lastEventAt: at, slowestFrame: 0, lastFrameAt: 0, paints: 0, longFrames: 0, quietFrames: 0, pendingSince: 0, inputDelay: 0, drawMs: 0 };
  }

  private noteStrokeEnd() {
    const log = this.strokeLog;
    if (!log.start) return;
    this.recentStrokes.push({
      ms: Math.round(performance.now() - log.start), events: log.events, points: log.points, coalesced: log.coalesced,
      slowestGap: Math.round(log.slowestGap), slowestFrame: Math.round(log.slowestFrame), longFrames: log.longFrames, quietFrames: log.quietFrames, inputDelay: Math.round(log.inputDelay), drawMs: Math.round(log.drawMs * 10) / 10,
      paints: log.paints, commitMs: Math.round(this.stats.commitMs * 10) / 10,
    });
    if (this.recentStrokes.length > 12) this.recentStrokes.shift();
    log.start = 0;
  }

  private commitWet(clear = true) {
    const wet = this.wet;
    if (!wet) return;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    if (clear) this.wet = null;
    let pts: number[] = wet.snapped ?? wet.pts;
    let style = wet.style;
    if (wet.snapped && (style === 'ball' || style === 'fountain' || style === 'brush')) style = 'shape';

    // With the shape tool, what you drew becomes the shape if it looks like one.
    if (!wet.snapped && this.tool() === 'shape' && this.tools.shapeKind === 'auto') {
      const shape = recognizeShape(wet.pts);
      if (shape) {
        pts = shape.pts;
        style = 'shape';
      }
    }
    // Tapping with a shape drag that never moved leaves nothing behind.
    if (wet.snapped && boundsOf(pts).w < 0.5 && boundsOf(pts).h < 0.5) {
      this.requestPaint();
      return;
    }
    const now = Date.now();
    // A clean shape is drawn as plain lines: only freehand ink has smoothing to be finer.
    const detail = style === 'shape' ? 1 : wet.detail;
    const element: StrokeElement = { id: newId(), kind: 'stroke', style, color: wet.color, width: wet.width, p: packPoints(pts, detail), ...(detail > 1 ? { k: detail } : {}), createdAt: wet.startedAt, updatedAt: now };
    this.addToCache(wet.page.id, element);
    const drawnOnView = this.addToView(wet.page.id, element);
    this.doc.apply([{ type: 'element', page: wet.page.id, before: null, after: element }]);
    if (drawnOnView) this.viewKey = this.frameKey();
    this.stats.commitMs = performance.now() - this.stats.upAt;
    this.events.onUndoState();
    this.requestPaint();
  }

  /**
   * A new pen stroke goes on top of what's on screen, instead of the screen being drawn again for
   * one line of ink. Redrawing it all takes a while on a full page, zoomed in, or on an older iPad,
   * and the next stroke waits for it.
   */
  private addToView(page: string, element: StrokeElement) {
    const rect = this.rectOf(page);
    if (!rect || this.moving || !this.onTopOfEverything(page, element)) return false;
    if (this.viewKey !== this.frameKey()) return false;
    const ctx = this.viewCtx;
    const x = rect.x * this.z + this.camX;
    const y = rect.y * this.z + this.camY;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.beginPath();
    ctx.rect(x, y, rect.page.w * this.z, rect.page.h * this.z);
    ctx.clip();
    this.pageTransform(ctx, rect);
    drawStroke(ctx, element, isDark(rect.page.paper));
    ctx.restore();
    return true;
  }

  /** Whether a new stroke would be drawn last anyway: pen ink, with no tape, text or link over where it is. */
  private onTopOfEverything(page: string, element: StrokeElement) {
    if (element.style === 'marker' || element.style === 'tape') return false;
    const box = strokeBox(element);
    return !this.doc.elementsOf(page).some((other) => (other.kind === 'text' || other.kind === 'mark' || (other.kind === 'stroke' && other.style === 'tape')) && boxesTouch(elementBox(other), box));
  }

  /** What the screen showed after its last full paint: while nothing in this has changed, it can stay as it is. */
  private viewKey = '';

  private frameKey() {
    const pages = this.visibleRects().map((r) => `${r.page.id}:${this.pageStamp(r.page.id)}`).join();
    return `${this.camX}/${this.camY}/${this.z}/${this.width}/${this.height}/${this.cacheToken()}/${this.region?.key ?? ''}/${pages}`;
  }

  /** Save redrawing a page for one new line: add it to the page's picture if nothing else has changed. */
  private addToCache(page: string, element: StrokeElement) {
    const cached = this.caches.get(page);
    const rect = this.rectOf(page);
    if (!cached || !rect || !this.onTopOfEverything(page, element)) return;
    const expected = this.pageStamp(page);
    if (cached.version !== expected || cached.token !== this.cacheToken()) return;
    cached.ctx.setTransform(cached.scale, 0, 0, cached.scale, 0, 0);
    drawStroke(cached.ctx, element, isDark(rect.page.paper));
    cached.version = expected + 1;
  }

  private cancelMark() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    if (this.wet) setWriting(false);
    this.wet = null;
    this.scratchedPointer = null;
    this.lasso = null;
    this.tapPointer = null;
    if (this.erasing) this.discardErasing();
    this.requestPaint();
  }

  private eraseTo(px: number, py: number) {
    const erasing = this.erasing!;
    const mode = this.tools.eraserMode;
    const radius = Math.max(this.tools.eraserWidth, ERASER_MIN_PIXELS / this.z);
    const page = erasing.page.id;
    const reach: Box = { x: Math.min(px, erasing.lastX) - radius, y: Math.min(py, erasing.lastY) - radius, w: Math.abs(px - erasing.lastX) + radius * 2, h: Math.abs(py - erasing.lastY) + radius * 2 };
    const steps: Step[] = [];
    const now = Date.now();
    for (const element of this.doc.elementsOf(page)) {
      if (element.kind !== 'stroke' || !boxesTouch(strokeBox(element), reach)) continue;
      if (mode === 'marker' && element.style !== 'marker') continue;
      const reachWithThickness = radius + element.width / 2;
      if (mode === 'partial' && element.style !== 'shape' && element.style !== 'tape') {
        const runs = eraseFromStroke(strokePoints(element), [erasing.lastX, erasing.lastY], [px, py], reachWithThickness);
        if (!runs) continue;
        steps.push({ type: 'element', page, before: element, after: tombstone(element, now) });
        for (const run of runs) {
          if (run.length < 6) continue;
          const { seq: _seq, ...fields } = element;
          steps.push({ type: 'element', page, before: null, after: { ...fields, id: newId(), p: packPoints(run, fields.k), updatedAt: now } });
        }
      } else {
        const hit = strokeTouches(strokePoints(element), px, py, reachWithThickness) || strokeTouches(strokePoints(element), erasing.lastX, erasing.lastY, reachWithThickness);
        if (hit) steps.push({ type: 'element', page, before: element, after: tombstone(element, now) });
      }
    }
    if (steps.length) {
      this.doc.apply(steps, false);
      erasing.steps.push(...steps);
    }
    erasing.lastX = px;
    erasing.lastY = py;
  }

  private endErasing() {
    if (!this.erasing) return;
    this.doc.pushUndo(this.erasing.steps);
    this.erasing = null;
    this.events.onUndoState();
  }

  private discardErasing() {
    if (!this.erasing) return;
    const { steps } = this.erasing;
    this.erasing = null;
    if (steps.length) this.doc.revert(steps);
    this.events.onUndoState();
  }

  private onMove = (e: PointerEvent) => {
    // Kept up to date even while this finger's writing, in case a second one turns it into a pinch.
    const touch = this.touches.get(e.pointerId);
    const { x, y } = this.position(e);
    const dx = touch ? x - touch.x : 0;
    const dy = touch ? y - touch.y : 0;
    if (touch) {
      touch.x = x;
      touch.y = y;
    }
    if (this.scratchedPointer === e.pointerId) {
      this.scratchedPointer = null;
      this.penDown = false;
      this.touches.delete(e.pointerId);
      return;
    }
    if (this.wet?.pointer === e.pointerId) { this.extendStroke(e); return; }
    if (this.selection?.drag?.pointer === e.pointerId) { this.dragSelection(e); return; }
    if (this.erasing?.pointer === e.pointerId) {
      const rect = this.rectOf(this.erasing.page.id);
      if (!rect) return;
      for (const event of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const at = this.position(event);
        const [px, py] = this.toPage(rect, at.x, at.y);
        this.eraseTo(px, py);
      }
      return;
    }
    if (this.lasso?.pointer === e.pointerId) {
      const rect = this.rectOf(this.lasso.page.id);
      if (!rect) return;
      this.lasso.points.push(...this.toPage(rect, x, y));
      this.requestLive();
      return;
    }
    if (this.tapPointer?.pointer === e.pointerId) { this.dragTextBox(x, y); return; }
    if (!touch) return;
    if (this.fingerHold?.pointer === e.pointerId && Math.hypot(touch.x - touch.startX, touch.y - touch.startY) > TAP_PIXELS) this.cancelFingerHold();
    if (this.pinch && this.touches.size >= 2) {
      if (!this.pinchFrame) this.pinchFrame = requestAnimationFrame(() => this.applyPinch());
      return;
    }
    this.dragging = true;
    // Past the first or last page, the page gives a little, but there's nowhere to go.
    const rect = this.paged ? this.turnedRect() : null;
    const { lo, hi } = rect ? this.pageRange(rect) : { lo: 0, hi: 0 };
    const stiff = rect && ((this.camX > hi && dx > 0 && rect === this.rects[0]) || (this.camX < lo && dx < 0 && rect === this.rects[this.rects.length - 1]));
    const stiffY = !this.paged && this.settings.direction === 'vertical' && !this.pinch?.zoomed && this.camY < this.verticalBounds().lo && dy < 0;
    this.camX += stiff ? dx * 0.35 : dx;
    this.camY += stiffY ? dy * 0.5 : dy;
    this.samples.push({ x, y, at: performance.now() });
    if (this.samples.length > 6) this.samples.shift();
    this.cameraMoved();
  };

  // Measured once per frame: each finger's move arrives on its own, and between the two,
  // a pan would look like the fingers spreading apart.
  private applyPinch() {
    this.pinchFrame = 0;
    if (!this.pinch || this.touches.size < 2) return;
    const [a, b] = [...this.touches.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const factor = distance / Math.max(1, this.pinch.distance);
    const next = Math.max(this.minZ, Math.min(this.fitZ * MAX_ZOOM_FACTOR, this.z * factor));
    const applied = next / this.z;
    this.dragging = true;
    // Keep the point between the fingers under them, and follow them as they move together.
    this.camX = midX - (this.pinch.midX - this.camX) * applied;
    this.camY = midY - (this.pinch.midY - this.camY) * applied;
    this.z = next;
    if (Math.abs(next / this.pinch.startZ - 1) > 0.08) this.pinch.zoomed = true;
    if (Math.hypot(a.x - a.startX, a.y - a.startY) > QUICK_TAP_MOVE_PIXELS || Math.hypot(b.x - b.startX, b.y - b.startY) > QUICK_TAP_MOVE_PIXELS) this.pinch.moved = true;
    this.pinch.distance = distance;
    this.pinch.midX = midX;
    this.pinch.midY = midY;
    this.samples.push({ x: midX, y: midY, at: performance.now() });
    if (this.samples.length > 6) this.samples.shift();
    this.cameraMoved();
    this.sayZoom();
  }

  private onUp = (e: PointerEvent) => {
    this.palms.delete(e.pointerId);
    if (this.fingerHold?.pointer === e.pointerId) this.cancelFingerHold();
    const cancelled = e.type === 'pointercancel';
    if (e.pointerType === 'pen') this.lastPenAt = Date.now();

    if (this.scratchedPointer === e.pointerId) {
      this.scratchedPointer = null;
      this.penDown = false;
      this.touches.delete(e.pointerId);
      return;
    }
    if (this.wet?.pointer === e.pointerId) {
      this.penDown = false;
      this.touches.delete(e.pointerId);
      const { x, y } = this.position(e);
      // A tap isn't always a dot: on ink while listening it jumps there, and on tape it lifts it.
      if (this.wet.pts.length <= 6 && !this.wet.snapped) {
        const hit = this.playback ? this.strokeAt(x, y) : null;
        const link = hit ? null : this.linkAt(x, y);
        const tape = hit || link ? null : this.tapeAt(x, y);
        if (hit || link || tape) {
          this.wet = null;
          setWriting(false);
          if (hit) this.events.onInkTap(hit);
          else if (link) this.events.onFollow(link);
          else this.toggleTape(tape!);
          this.requestLive();
          return;
        }
      }
      // Whatever was already drawn is kept, even if the system took the pencil away.
      this.stats.upAt = performance.now();
      this.commitWet();
      this.noteStrokeEnd();
      setWriting(false);
      return;
    }
    if (this.selection?.drag?.pointer === e.pointerId) {
      this.penDown = false;
      this.touches.delete(e.pointerId);
      this.endSelectionDrag();
      return;
    }
    if (this.erasing?.pointer === e.pointerId) {
      this.penDown = false;
      this.touches.delete(e.pointerId);
      this.endErasing();
      return;
    }
    if (this.lasso?.pointer === e.pointerId) {
      this.penDown = false;
      this.touches.delete(e.pointerId);
      const lasso = this.lasso;
      this.lasso = null;
      if (!cancelled) this.finishLasso(lasso, e);
      this.requestLive();
      return;
    }
    if (this.tapPointer?.pointer === e.pointerId) {
      const tap = this.tapPointer;
      this.tapPointer = null;
      this.penDown = false;
      const { x, y } = this.position(e);
      if (tap.box) {
        this.requestLive();
        if (!cancelled) this.drawnTextBox(tap.box);
        return;
      }
      if (!cancelled && Math.hypot(x - tap.x, y - tap.y) < TAP_PIXELS * 2) this.placeText(x, y);
      return;
    }

    const touch = this.touches.get(e.pointerId);
    if (!touch) return;
    if (this.pinchFrame) {
      cancelAnimationFrame(this.pinchFrame);
      this.applyPinch();
    }
    this.touches.delete(e.pointerId);

    if (this.pinch) {
      const gesture = this.pinch;
      const other = [...this.touches.values()];
      if (other.length >= 2) {
        const [a, b] = other;
        gesture.distance = Math.hypot(a.x - b.x, a.y - b.y);
        gesture.midX = (a.x + b.x) / 2;
        gesture.midY = (a.y + b.y) / 2;
        return;
      }
      // Done, as soon as the first finger's up. The other one lifting too shouldn't count as anything.
      this.touches.clear();
      this.pinch = null;
      this.dragging = false;
      this.flingOrTurn(!gesture.zoomed);
      if (!gesture.moved && !cancelled && Date.now() - gesture.at < TAP_MS && Date.now() - this.lastPenAt > PEN_QUIET_MS) this.fingerTap(gesture.fingers);
      this.settle();
      return;
    }

    this.dragging = false;
    const moved = Math.hypot(touch.x - touch.startX, touch.y - touch.startY);
    if (cancelled || (moved < TAP_PIXELS && Date.now() - touch.at < TAP_MS)) {
      // Anything pulled past the edge goes back.
      if (this.paged || (this.settings.direction === 'vertical' && this.rects.length && this.camY < this.verticalBounds().lo)) this.cameraMoved();
      if (!cancelled) this.handleTap(touch.x, touch.y);
      return;
    }
    this.flingOrTurn(true);
    this.settle();
  };

  private gesture(name: GestureName) {
    const action = this.settings.gestures[name];
    if (action && action !== 'none') this.events.onGesture(action, name);
  }

  private twoTapTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * A tap with two or three fingers. A two-finger tap waits a moment to see if a second one
   * follows, but only when the double tap has a job: otherwise it acts straight away.
   */
  private fingerTap(fingers: number) {
    if (fingers >= 3) {
      this.gesture('threeFingerTap');
      return;
    }
    if (this.settings.gestures.twoFingerDoubleTap === 'none') {
      this.gesture('twoFingerTap');
      return;
    }
    if (this.twoTapTimer) {
      clearTimeout(this.twoTapTimer);
      this.twoTapTimer = null;
      this.gesture('twoFingerDoubleTap');
      return;
    }
    this.twoTapTimer = setTimeout(() => {
      this.twoTapTimer = null;
      this.gesture('twoFingerTap');
    }, DOUBLE_TAP_MS);
  }

  /** A finger held still on the page, when fingers don't write. */
  private fingerHold: { pointer: number; timer: ReturnType<typeof setTimeout> } | null = null;

  private armFingerHold(pointer: number) {
    this.cancelFingerHold();
    if (this.settings.gestures.fingerHold === 'none') return;
    this.fingerHold = {
      pointer,
      timer: setTimeout(() => {
        const touch = this.touches.get(pointer);
        this.fingerHold = null;
        if (!touch || this.touches.size !== 1 || Math.hypot(touch.x - touch.startX, touch.y - touch.startY) > TAP_PIXELS) return;
        // Used up: lifting this finger isn't a tap, and moving it doesn't move the page.
        this.touches.delete(pointer);
        this.samples = [];
        this.gesture('fingerHold');
      }, HOLD_FINGER_MS),
    };
  }

  private cancelFingerHold() {
    if (this.fingerHold) clearTimeout(this.fingerHold.timer);
    this.fingerHold = null;
  }

  private handleTap(x: number, y: number) {
    const now = Date.now();
    const again = now - this.lastTap.at < 320 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30;
    this.lastTap = { at: now, x, y };

    if (this.editing) { this.finishEditing(); return; }
    if (this.playback) {
      const hit = this.strokeAt(x, y);
      if (hit) { this.events.onInkTap(hit); return; }
    }
    if (this.selection) { this.commitSelection(); return; }
    if (this.tool() === 'text') { this.placeText(x, y); return; }
    if (this.tool() === 'lasso') {
      const target = this.elementAt(x, y);
      if (target) { this.select(target.page, [target.element.id]); return; }
    }
    // A link goes where it says, with any tool but the lasso, which picks it up to change it.
    const link = this.linkAt(x, y);
    if (link) {
      this.events.onFollow(link);
      return;
    }
    // Tape lifts when it's tapped, and goes back when it's tapped again.
    const tape = this.tapeAt(x, y);
    if (tape) {
      this.toggleTape(tape);
      return;
    }
    if (again) this.toggleFit(x, y);
  }

  private toggleTape(tape: StrokeElement) {
    if (this.revealed.has(tape.id)) this.revealed.delete(tape.id);
    else this.revealed.add(tape.id);
    this.requestPaint();
  }

  /** Double-tap: zoom in on that spot, or back out to the whole width. */
  private toggleFit(x: number, y: number) {
    const target = Math.abs(this.z / this.fitZ - 1) < 0.05 ? this.fitZ * 2 : this.fitZ;
    const applied = target / this.z;
    this.camX = x - (x - this.camX) * applied;
    this.camY = y - (y - this.camY) * applied;
    this.z = target;
    this.cameraMoved();
    this.sayZoom();
    this.settle();
  }

  private strokeAt(x: number, y: number) {
    const rect = this.pageAt(x, y);
    if (!rect) return null;
    const [px, py] = this.toPage(rect, x, y);
    const radius = 10 / this.z;
    return this.doc.elementsOf(rect.page.id).find((element): element is StrokeElement => element.kind === 'stroke' && strokeTouches(strokePoints(element), px, py, radius + element.width / 2)) ?? null;
  }

  private linkAt(x: number, y: number) {
    const rect = this.pageAt(x, y);
    if (!rect) return null;
    const [px, py] = this.toPage(rect, x, y);
    return this.doc.elementsOf(rect.page.id).find((element): element is MarkElement => element.kind === 'mark' && element.role === 'link' && pointInBox(px, py, markBox(element), 4 / this.z)) ?? null;
  }

  private tapeAt(x: number, y: number) {
    const rect = this.pageAt(x, y);
    if (!rect) return null;
    const [px, py] = this.toPage(rect, x, y);
    return this.doc.elementsOf(rect.page.id).find((element): element is StrokeElement => element.kind === 'stroke' && element.style === 'tape' && strokeTouches(strokePoints(element), px, py, element.width / 2 + 2)) ?? null;
  }

  private elementAt(x: number, y: number) {
    const rect = this.pageAt(x, y);
    if (!rect) return null;
    const [px, py] = this.toPage(rect, x, y);
    const radius = 8 / this.z;
    const all = sortForDrawing(this.doc.elementsOf(rect.page.id)).reverse();
    for (const element of all) {
      const hit = element.kind === 'stroke' ? strokeTouches(strokePoints(element), px, py, radius + element.width / 2) : pointInBox(px, py, element);
      if (hit) return { page: rect.page.id, element };
    }
    return null;
  }

  private stopMomentum() {
    if (this.momentum) cancelAnimationFrame(this.momentum);
    this.momentum = 0;
    this.turning = false;
  }

  /** Side to side, a swipe past the edge of the page turns it (or adds one at the end); vertically, overscrolling past the last page adds one too. */
  private flingOrTurn(allowNewPage = true) {
    allowNewPage = allowNewPage && this.settings.swipeNewPage !== false;
    if (!this.rects.length) {
      this.samples = [];
      return;
    }
    const speed = this.sampleSpeed();
    this.samples = [];
    if (!this.paged) {
      if (this.settings.direction === 'vertical') {
        const { lo } = this.verticalBounds();
        const overscroll = lo - this.camY;
        // Beyond `lo`, camY moves at 0.5x finger travel, so overscroll > 45 corresponds to > 90px pulled past the bottom.
        if (allowNewPage && overscroll > 0 && (overscroll > 45 || (overscroll > 8 && speed.y < -TURN_SPEED))) {
          const last = this.rects[this.rects.length - 1];
          const prevCamX = this.camX;
          const prevCamY = this.camY;
          const created = this.doc.addPage(last.page.id);
          this.layout();
          const target = this.rectOf(created.id) ?? this.rects[this.rects.length - 1];
          if (target) {
            const { lo: newLo, hi: newHi } = this.verticalBounds();
            const targetY = Math.max(newLo, Math.min(newHi, this.topInset + SIDE_PAD - target.y * this.z));
            this.camX = prevCamX;
            this.camY = prevCamY;
            this.slideTo(this.camX, targetY);
          }
          this.events.onSay('New page');
          return;
        }
        if (overscroll > 0.5) {
          this.slideTo(this.camX, lo);
          return;
        }
      }
      this.flingWith(speed);
      return;
    }
    const rect = this.turnedRect();
    const index = this.rects.indexOf(rect);
    const { lo, hi } = this.pageRange(rect);
    const back = this.camX - hi;
    const ahead = lo - this.camX;
    const far = this.width * TURN_FRACTION;
    if (index > 0 && (back > far || (back > 8 && speed.x > TURN_SPEED))) this.turnTo(index - 1);
    else if (index < this.rects.length - 1 && (ahead > far || (ahead > 8 && speed.x < -TURN_SPEED))) this.turnTo(index + 1);
    else if (allowNewPage && index === this.rects.length - 1 && (ahead > far || (ahead > 8 && speed.x < -TURN_SPEED))) {
      const prevCamX = this.camX;
      const prevCamY = this.camY;
      const created = this.doc.addPage(rect.page.id);
      this.layout();
      const newIndex = this.rects.findIndex((r) => r.page.id === created.id);
      this.turnedTo = rect.page.id;
      this.camX = prevCamX;
      this.camY = prevCamY;
      this.turnTo(newIndex >= 0 ? newIndex : this.rects.length - 1);
      this.events.onSay('New page');
    } else if (back > 0.5 || ahead > 0.5) this.slideTo(Math.max(lo, Math.min(hi, this.camX)), this.camY);
    else this.flingWith(speed);
  }

  /** Turn to a page, sliding there: going forward shows its left edge, going back its right. */
  private turnTo(index: number) {
    const rect = this.rects[index];
    if (!rect) return;
    const forward = index > this.rects.indexOf(this.turnedRect());
    this.commitSelection();
    this.turnedTo = rect.page.id;
    const { lo, hi } = this.pageRange(rect);
    this.slideTo(forward ? hi : lo, this.camY);
  }

  /** One page on or back, from a trackpad or a key. */
  turnBy(step: number) {
    const index = this.rects.indexOf(this.turnedRect()) + step;
    if (index >= 0 && index < this.rects.length) this.turnTo(index);
  }

  private slideTo(x: number, y: number) {
    this.stopMomentum();
    const fromX = this.camX;
    const fromY = this.camY;
    const start = performance.now();
    this.turning = true;
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - start) / PAGE_TURN_MS));
      const eased = 1 - Math.pow(1 - t, 3);
      this.camX = fromX + (x - fromX) * eased;
      this.camY = fromY + (y - fromY) * eased;
      if (t >= 1) {
        this.turning = false;
        this.momentum = 0;
        this.cameraMoved();
        this.settle();
        return;
      }
      this.cameraMoved();
      this.momentum = requestAnimationFrame(step);
    };
    this.momentum = requestAnimationFrame(step);
  }

  /** How fast the fingers were going as they lifted, in pixels a millisecond. */
  private sampleSpeed() {
    const samples = this.samples;
    if (samples.length < 2) return { x: 0, y: 0 };
    const first = samples[0];
    const last = samples[samples.length - 1];
    if (performance.now() - last.at > 80) return { x: 0, y: 0 };
    const dt = Math.max(1, last.at - first.at);
    return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
  }

  private flingWith(speed: { x: number; y: number }) {
    this.velocity = { ...speed };
    if (Math.hypot(this.velocity.x, this.velocity.y) < 0.25) return;
    let lastTime = performance.now();
    const step = (time: number) => {
      const elapsed = time - lastTime;
      lastTime = time;
      const decay = Math.pow(0.996, elapsed);
      this.velocity.x *= decay;
      this.velocity.y *= decay;
      this.camX += this.velocity.x * elapsed;
      this.camY += this.velocity.y * elapsed;
      this.cameraMoved();
      if (Math.hypot(this.velocity.x, this.velocity.y) < 0.03) {
        this.momentum = 0;
        this.settle();
        return;
      }
      this.momentum = requestAnimationFrame(step);
    };
    this.momentum = requestAnimationFrame(step);
  }

  private onWheel = (e: WheelEvent) => {
    if ((e.target as Element | null)?.closest?.('.nt-text-edit')) return;
    e.preventDefault();
    // A trackpad keeps sending after a flick: that mustn't stop a page mid-turn, or turn another.
    if (this.turning && !(e.ctrlKey || e.metaKey)) {
      this.waitForWheelToStop();
      return;
    }
    this.stopMomentum();
    const { x, y } = this.position(e as unknown as PointerEvent);
    if (e.ctrlKey || e.metaKey) {
      const next = Math.max(this.minZ, Math.min(this.fitZ * MAX_ZOOM_FACTOR, this.z * Math.exp(-e.deltaY / 240)));
      const applied = next / this.z;
      this.camX = x - (x - this.camX) * applied;
      this.camY = y - (y - this.camY) * applied;
      this.z = next;
      this.sayZoom();
    } else {
      const scale = e.deltaMode === 1 ? 24 : 1;
      const beforeX = this.camX;
      const beforeY = this.camY;
      this.camX -= e.deltaX * scale;
      this.camY -= e.deltaY * scale;
      this.cameraMoved();
      // Side to side, scrolling on at the edge of a page turns it, once a scroll.
      if (this.paged) {
        if (Math.abs(this.camX - beforeX) + Math.abs(this.camY - beforeY) > 0.5) this.wheelPush = 0;
        else {
          this.wheelPush += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * scale;
          if (!this.wheelTurned && Math.abs(this.wheelPush) > 60) {
            this.wheelTurned = true;
            this.turnBy(Math.sign(this.wheelPush));
          }
        }
      }
    }
    this.cameraMoved();
    this.waitForWheelToStop();
  };

  /** A scroll is over once the wheel has been quiet for a moment: the next one can turn a page again. */
  private waitForWheelToStop() {
    window.clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => {
      this.wheelPush = 0;
      this.wheelTurned = false;
      this.settle();
    }, SETTLE_MS * 1.5);
  }

  private onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (isFormField(target)) {
      if (e.key === 'Escape' && this.editing) this.finishEditing();
      return;
    }
    const command = e.ctrlKey || e.metaKey;
    if (command && lowerKey(e) === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (command && lowerKey(e) === 'y') { e.preventDefault(); this.redo(); return; }
    if (command && lowerKey(e) === 'c' && this.selection) { e.preventDefault(); this.copySelection(); return; }
    if (command && lowerKey(e) === 'x' && this.selection) { e.preventDefault(); this.cutSelection(); return; }
    if (command && lowerKey(e) === 'd' && this.selection) { e.preventDefault(); this.duplicateSelection(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selection) { e.preventDefault(); this.deleteSelection(); return; }
    if (e.key === 'Escape') { this.commitSelection(); return; }
    if (command) return;
    const pageKeys: Record<string, number> = { PageDown: 1, PageUp: -1, ArrowRight: 1, ArrowLeft: -1 };
    if (pageKeys[e.key]) {
      e.preventDefault();
      if (this.paged) this.turnBy(pageKeys[e.key]);
      else this.goToPage(Math.max(0, this.currentIndex) + pageKeys[e.key]);
      return;
    }
    if (e.key === ' ' && target?.tagName === 'BUTTON') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ') {
      e.preventDefault();
      this.camY += (e.key === 'ArrowUp' ? 1 : -1) * this.height * (e.key === ' ' ? 0.85 : 0.2);
      this.cameraMoved();
      return;
    }
    const tool = KEY_TOOLS[lowerKey(e)];
    if (tool) this.events.onTool(tool);
  };

  undo() {
    this.commitSelection();
    this.finishEditing();
    const pages = this.doc.undo();
    if (pages?.length) this.revealChange(pages);
    this.events.onUndoState();
  }

  redo() {
    this.commitSelection();
    this.finishEditing();
    const pages = this.doc.redo();
    if (pages?.length) this.revealChange(pages);
    this.events.onUndoState();
  }

  /** An undo on a page you've scrolled away from takes you to it, or it'd look like nothing happened. */
  private revealChange(pages: string[]) {
    const visible = new Set(this.visibleRects().map((r) => r.page.id));
    if (!pages.some((page) => visible.has(page))) this.goToPageId(pages[0]);
  }

  // ── Lasso and selection ──────────────────────────────────────────────────────

  private finishLasso(lasso: NonNullable<NoteCanvas['lasso']>, e: PointerEvent) {
    const { x, y } = this.position(e);
    const box = boundsOf(lasso.points.flatMap((v, i) => (i % 2 ? [v, 0] : [v])));
    // A tap with the lasso picks what's under it.
    if (box.w * this.z < TAP_PIXELS && box.h * this.z < TAP_PIXELS) {
      const target = this.elementAt(x, y);
      if (target) this.select(target.page, [target.element.id]);
      return;
    }
    const ids = this.doc.elementsOf(lasso.page.id).filter((element) => (element.kind === 'stroke'
      ? lassoCatchesStroke(strokePoints(element), lasso.points)
      : lassoCatchesBox(element, lasso.points))).map((element) => element.id);
    if (ids.length) this.select(lasso.page.id, ids);
  }

  select(page: string, ids: string[]) {
    const elements = ids.map((id) => this.doc.element(page, id)).filter((element): element is PageElement => !!element);
    if (!elements.length) return;
    const box = unionBoxes(elements.map(elementBox));
    this.selection = { page, ids: new Set(elements.map((element) => element.id)), box, move: { ...NO_MOVE, cx: box.x + box.w / 2, cy: box.y + box.h / 2 }, drag: null };
    this.emitSelection();
    this.requestPaint();
  }

  private clearSelection() {
    this.selection = null;
    this.events.onSelection(null);
    this.requestPaint();
  }

  private startSelectionDrag(e: PointerEvent, x: number, y: number) {
    const selection = this.selection!;
    const rect = this.rectOf(selection.page);
    if (!rect) return false;
    const [px, py] = this.toPage(rect, x, y);
    const reach = HANDLE_PIXELS / this.z;
    const { move } = selection;
    const center = movePoint(move.cx, move.cy, move);
    const start = { pointer: e.pointerId, startX: px, startY: py, start: { ...move }, startAngle: Math.atan2(py - center[1], px - center[0]), startDistance: Math.hypot(px - center[0], py - center[1]), moved: false };
    const [rx, ry] = this.rotateHandle();
    if (Math.hypot(px - rx, py - ry) < reach) {
      selection.drag = { ...start, kind: 'rotate' };
      this.penDown = e.pointerType !== 'touch';
      return true;
    }
    if (this.selectionCorners().some(([cx, cy]) => Math.hypot(px - cx, py - cy) < reach)) {
      selection.drag = { ...start, kind: 'scale' };
      this.penDown = e.pointerType !== 'touch';
      return true;
    }
    // Corners first, so a small selection still scales; the sides take a closer press.
    const side = this.sideHandles().find(([, sx, sy]) => Math.hypot(px - sx, py - sy) < reach * 0.75);
    if (side) {
      selection.drag = { ...start, kind: 'stretch', side: side[0] };
      this.penDown = e.pointerType !== 'touch';
      return true;
    }
    const w = selection.box.w * move.scale * (move.sx ?? 1);
    const h = selection.box.h * move.scale * (move.sy ?? 1);
    const [middleX, middleY] = movePoint(selection.box.x + selection.box.w / 2, selection.box.y + selection.box.h / 2, move);
    if (pointInBox(px, py, { x: middleX - w / 2, y: middleY - h / 2, w, h, rot: move.rot }, SELECT_PAD / this.z)) {
      const held = this.selectedElements();
      const editOnTap = this.tool() === 'text' && held.length === 1 && held[0].kind === 'text';
      selection.drag = { ...start, kind: 'move', ...(editOnTap ? { editOnTap } : {}) };
      this.penDown = e.pointerType !== 'touch';
      return true;
    }
    return false;
  }

  private dragSelection(e: PointerEvent) {
    const selection = this.selection!;
    const drag = selection.drag!;
    const rect = this.rectOf(selection.page);
    if (!rect) return;
    const { x, y } = this.position(e);
    const [px, py] = this.toPage(rect, x, y);
    drag.moved = true;
    const center = movePoint(drag.start.cx, drag.start.cy, drag.start);
    if (drag.kind === 'move') {
      selection.move = { ...drag.start, dx: drag.start.dx + px - drag.startX, dy: drag.start.dy + py - drag.startY };
    } else if (drag.kind === 'scale') {
      const scale = Math.max(0.05, drag.start.scale * (Math.hypot(px - center[0], py - center[1]) / Math.max(1, drag.startDistance)));
      selection.move = { ...drag.start, scale };
    } else if (drag.kind === 'stretch') {
      selection.move = stretchMove(drag.start, selection.box, drag.side!, [drag.startX, drag.startY], [px, py], 8 / this.z);
    } else {
      let rot = drag.start.rot + Math.atan2(py - center[1], px - center[0]) - drag.startAngle;
      // Close to square is meant to be square.
      const quarter = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(rot - quarter) < 0.05) rot = quarter;
      selection.move = { ...drag.start, rot };
    }
    this.emitSelection();
    this.requestLive();
  }

  private endSelectionDrag() {
    const selection = this.selection!;
    const drag = selection.drag;
    selection.drag = null;
    if (drag && !drag.moved) {
      if (drag.editOnTap) { this.editSelectedText(); return; }
      this.requestLive();
      return;
    }
    this.bakeSelection(true);
  }

  private isIdentity(move: Move) {
    return Math.abs(move.dx) < 0.01 && Math.abs(move.dy) < 0.01 && Math.abs(move.scale - 1) < 0.001 && Math.abs(move.rot) < 0.001
      && Math.abs((move.sx ?? 1) - 1) < 0.001 && Math.abs((move.sy ?? 1) - 1) < 0.001;
  }

  /** Put a moved selection's new positions into the elements. It can land on another page. */
  private bakeSelection(keepSelected: boolean) {
    const selection = this.selection;
    if (!selection) return;
    const { move, page } = selection;
    if (this.isIdentity(move)) return;
    const rect = this.rectOf(page);
    if (!rect) return;
    const now = Date.now();
    const elements = this.selectedElements();
    const [centerX, centerY] = movePoint(selection.box.x + selection.box.w / 2, selection.box.y + selection.box.h / 2, move);
    const landing = this.rects.find((r) => {
      const wx = rect.x + centerX;
      const wy = rect.y + centerY;
      return wx >= r.x && wx <= r.x + r.page.w && wy >= r.y && wy <= r.y + r.page.h;
    }) ?? rect;
    const shiftX = rect.x - landing.x;
    const shiftY = rect.y - landing.y;
    const samePage = landing.page.id === page;
    const steps: Step[] = [];
    const newIds: string[] = [];
    for (const element of elements) {
      let moved: PageElement;
      if (element.kind === 'stroke') {
        const pts = movePoints(strokePoints(element), move);
        for (let i = 0; i < pts.length; i += 3) {
          pts[i] += shiftX;
          pts[i + 1] += shiftY;
        }
        moved = { ...element, p: packPoints(pts, element.k), width: element.width * move.scale, updatedAt: now };
      } else {
        const placed = moveBox(element, move);
        placed.x += shiftX;
        placed.y += shiftY;
        if (element.kind === 'text') {
          // Stretched, a text box wraps to its new width; its letters only grow with an even scale.
          const size = Math.min(300, Math.max(4, element.size * move.scale));
          const w = Math.max(20, placed.w);
          // A box drawn to a height keeps it, scaled; pulling its top or bottom sets one.
          const minH = resizedMinH(element, move.scale, element.h > 0 ? placed.h / (element.h * move.scale) : 1);
          const { minH: _minH, ...rest } = element;
          const sized: TextElement = { ...rest, ...placed, w, size, ...(minH ? { minH } : {}) };
          moved = { ...sized, h: textHeight(sized), updatedAt: now };
        } else {
          moved = { ...element, ...placed, updatedAt: now } as ImageElement;
        }
      }
      if (samePage) {
        steps.push({ type: 'element', page, before: element, after: moved });
        newIds.push(moved.id);
      } else {
        // Each page keeps its own file, so moving across means gone from one and new on the other.
        steps.push({ type: 'element', page, before: element, after: tombstone(element, now) });
        const { seq: _seq, ...fields } = moved;
        const copy = { ...fields, id: newId() } as PageElement;
        steps.push({ type: 'element', page: landing.page.id, before: null, after: copy });
        newIds.push(copy.id);
      }
    }
    this.selection = null;
    this.doc.apply(steps);
    if (keepSelected) this.select(landing.page.id, newIds);
    else this.events.onSelection(null);
    this.events.onUndoState();
  }

  commitSelection() {
    if (!this.selection) return;
    this.bakeSelection(false);
    this.clearSelection();
  }

  copySelection() {
    this.bakeSelection(true);
    const held = this.selectedElements();
    if (!held.length) return;
    noteClipboard.elements = held.map((element) => ({ ...element }));
    noteClipboard.notebook = this.doc.notebook;
    this.events.onSay(held.length === 1 ? 'Copied' : `Copied ${held.length} things`);
    this.events.onUndoState();
  }

  cutSelection() {
    this.copySelection();
    this.deleteSelection();
  }

  deleteSelection() {
    const selection = this.selection;
    if (!selection) return;
    this.bakeSelection(true);
    const page = this.selection?.page ?? selection.page;
    const now = Date.now();
    const steps = this.selectedElements().map((element): Step => ({ type: 'element', page, before: element, after: tombstone(element, now) }));
    this.selection = null;
    this.doc.apply(steps);
    this.events.onSelection(null);
    this.events.onUndoState();
  }

  duplicateSelection() {
    if (!this.selection) return;
    this.bakeSelection(true);
    const page = this.selection.page;
    const placed = this.placeCopies(page, this.selectedElements(), 18, 18);
    this.select(page, placed);
    this.events.onUndoState();
  }

  /** New copies of things on a page, moved a little, written down as one step. */
  private placeCopies(page: string, elements: PageElement[], dx: number, dy: number) {
    const now = Date.now();
    const ids: string[] = [];
    const steps: Step[] = elements.map((element) => {
      const { seq: _seq, ...fields } = element;
      const id = newId();
      ids.push(id);
      let copy: PageElement;
      if (element.kind === 'stroke') {
        copy = { ...fields, id, p: packPoints(movePoints(strokePoints(element), { ...NO_MOVE, dx, dy }), element.k), createdAt: now, updatedAt: now } as PageElement;
      } else {
        copy = { ...fields, id, x: element.x + dx, y: element.y + dy, createdAt: now, updatedAt: now } as PageElement;
      }
      return { type: 'element', page, before: null, after: copy };
    });
    this.commitSelectionQuietly();
    this.doc.apply(steps);
    return ids;
  }

  private commitSelectionQuietly() {
    if (this.selection) {
      this.bakeSelection(false);
      this.selection = null;
    }
  }

  /** What's on the clipboard, in the middle of the page you're on. */
  async paste(prepare: (elements: PageElement[]) => Promise<PageElement[]>) {
    if (!noteClipboard.elements.length) return;
    const rect = this.rects[Math.max(0, this.currentIndex)];
    if (!rect) return;
    const elements = await prepare(noteClipboard.elements);
    const box = unionBoxes(elements.map(elementBox));
    const [viewX, viewY] = this.toPage(rect, this.width / 2, this.height / 2);
    const middleX = Math.max(box.w / 2, Math.min(rect.page.w - box.w / 2, viewX));
    const middleY = Math.max(box.h / 2, Math.min(rect.page.h - box.h / 2, viewY));
    const ids = this.placeCopies(rect.page.id, elements, middleX - box.x - box.w / 2, middleY - box.y - box.h / 2);
    this.events.onTool('lasso');
    this.select(rect.page.id, ids);
    this.events.onUndoState();
  }

  recolorSelection(color: string) {
    if (!this.selection) return;
    this.bakeSelection(true);
    if (!this.selection) return;
    const page = this.selection.page;
    const now = Date.now();
    const steps: Step[] = [];
    for (const element of this.selectedElements()) {
      if (element.kind === 'image' || element.kind === 'mark') continue;
      steps.push({ type: 'element', page, before: element, after: { ...element, color, updatedAt: now } });
    }
    const ids = [...this.selection.ids];
    this.selection = null;
    this.doc.apply(steps);
    this.select(page, ids);
    this.events.onUndoState();
  }

  bringForward() {
    if (!this.selection) return;
    const page = this.selection.page;
    const now = Date.now();
    const steps: Step[] = [];
    for (const element of this.selectedElements()) {
      if (element.kind === 'image') steps.push({ type: 'element', page, before: element, after: { ...element, z: now, updatedAt: now } });
    }
    const ids = [...this.selection.ids];
    this.selection = null;
    this.doc.apply(steps);
    this.select(page, ids);
  }

  /** The chosen text box, opened for typing, if one thing is selected and it's text. */
  /** What the selected text boxes say, to name a link or heading after. */
  selectionText() {
    return this.selectedElements()
      .filter((element): element is TextElement => element.kind === 'text')
      .map((element) => element.text.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 200);
  }

  /** The selected pen strokes, as stored, for the server to read. */
  selectionInk() {
    return this.selectedElements()
      .filter((element): element is StrokeElement => element.kind === 'stroke' && element.style !== 'marker' && element.style !== 'tape')
      .map((stroke) => ({ id: stroke.id, p: stroke.p, width: stroke.width }));
  }

  /** Mark the selection as a link, heading or keyword. The mark sits over the ink, which stays as it was. */
  markSelection(role: MarkRole, label: string, extra: { level?: 1 | 2 | 3; target?: MarkTarget } = {}) {
    if (!this.selection) return;
    this.bakeSelection(true);
    const selection = this.selection;
    if (!selection) return;
    // Over typed text, the mark covers the words, not the whole width of the box.
    const box = unionBoxes(this.selectedElements().filter((element) => element.kind !== 'mark').map((element) => (element.kind === 'text' ? textBox(element) : elementBox(element))));
    const now = Date.now();
    const mark: MarkElement = { id: newId(), kind: 'mark', role, x: box.x, y: box.y, w: box.w, h: box.h, rot: 0, label, ...extra, createdAt: now, updatedAt: now };
    this.selection = null;
    this.doc.apply([{ type: 'element', page: selection.page, before: null, after: mark }]);
    this.events.onSelection(null);
    this.events.onUndoState();
    this.requestPaint();
  }

  updateMark(mark: MarkElement, changes: Partial<MarkElement>) {
    const page = this.selection?.page ?? this.rects.find((r) => this.doc.element(r.page.id, mark.id))?.page.id;
    if (!page) return;
    const held = this.doc.element(page, mark.id);
    if (!held) return;
    const next = { ...held, ...changes, updatedAt: Date.now() } as MarkElement;
    if (changes.target === undefined && 'target' in changes) delete next.target;
    this.selection = null;
    this.doc.apply([{ type: 'element', page, before: held, after: next }]);
    this.select(page, [mark.id]);
    this.events.onUndoState();
  }

  /** Swap the selected handwriting for typed text that says the same, about the same size. */
  convertSelectionToText(text: string) {
    if (!this.selection || !text.trim()) return;
    this.bakeSelection(true);
    const selection = this.selection;
    if (!selection) return;
    const page = selection.page;
    const strokes = this.selectedElements().filter((element): element is StrokeElement => element.kind === 'stroke');
    if (!strokes.length) return;
    const box = unionBoxes(strokes.map(elementBox));
    const lineCount = Math.max(1, text.split('\n').length);
    const size = Math.round(Math.max(9, Math.min(48, (box.h / lineCount) * 0.62)));
    const now = Date.now();
    const typed: TextElement = {
      id: newId(), kind: 'text', x: box.x, y: box.y, w: Math.max(box.w, 60), h: 0, rot: 0,
      text: text.trim(), size, color: strokes[0].color, font: 'sans', createdAt: now, updatedAt: now,
    };
    typed.h = textHeight(typed);
    this.selection = null;
    this.doc.apply([
      ...strokes.map((stroke): Step => ({ type: 'element', page, before: stroke, after: tombstone(stroke, now) })),
      { type: 'element', page, before: null, after: typed },
    ]);
    this.select(page, [typed.id]);
    this.events.onUndoState();
  }

  editSelectedText() {
    const held = this.selectedElements();
    if (held.length !== 1 || held[0].kind !== 'text') return;
    const page = this.selection!.page;
    const element = held[0];
    this.commitSelection();
    this.openEditor(page, this.doc.element(page, element.id) as TextElement, false);
  }

  /** A new look for the selected text boxes, from the text bar: only what was changed there. */
  restyleSelectedText(style: TextStyle, changed: (keyof TextStyle)[]) {
    if (!this.selection || !changed.length) return;
    this.bakeSelection(true);
    const selection = this.selection;
    if (!selection) return;
    const now = Date.now();
    const steps: Step[] = [];
    for (const element of this.selectedElements()) {
      if (element.kind !== 'text') continue;
      const own = styleOfText(element);
      const next = { ...own } as Record<keyof TextStyle, unknown>;
      for (const key of changed) next[key] = style[key];
      const restyled = withStyle(element, next as TextStyle);
      steps.push({ type: 'element', page: selection.page, before: element, after: { ...restyled, h: textHeight(restyled), updatedAt: now } });
    }
    if (!steps.length) return;
    const ids = [...selection.ids];
    this.selection = null;
    this.doc.apply(steps);
    this.select(selection.page, ids);
    this.events.onUndoState();
  }

  /** Put a picture on the current page, and select it so it can be placed. */
  insertImage(file: string, naturalW: number, naturalH: number) {
    const rect = this.rects[Math.max(0, this.currentIndex)];
    if (!rect) return;
    const fit = Math.min(1, (rect.page.w * 0.7) / naturalW, (rect.page.h * 0.6) / naturalH);
    const w = naturalW * fit;
    const h = naturalH * fit;
    const [viewX, viewY] = this.toPage(rect, this.width / 2, this.height / 2);
    const now = Date.now();
    const element: ImageElement = {
      id: newId(), kind: 'image', file, w, h, rot: 0,
      x: Math.max(0, Math.min(rect.page.w - w, viewX - w / 2)),
      y: Math.max(0, Math.min(rect.page.h - h, viewY - h / 2)),
      createdAt: now, updatedAt: now,
    };
    this.commitSelection();
    this.doc.apply([{ type: 'element', page: rect.page.id, before: null, after: element }]);
    this.events.onTool('lasso');
    this.select(rect.page.id, [element.id]);
    this.events.onUndoState();
  }

  // ── Text boxes ───────────────────────────────────────────────────────────────

  private placeText(x: number, y: number) {
    if (this.editing) { this.finishEditing(); return; }
    const rect = this.pageAt(x, y);
    if (!rect) return;
    const [px, py] = this.toPage(rect, x, y);
    const existing = sortForDrawing(this.doc.elementsOf(rect.page.id)).reverse().find((element): element is TextElement => element.kind === 'text' && pointInBox(px, py, element, 4));
    if (existing) {
      this.select(rect.page.id, [existing.id]);
      return;
    }
    const style = this.tools.text;
    const now = Date.now();
    const w = Math.min(rect.page.w - px - 12, Math.max(220, rect.page.w * 0.5));
    const pad = textPad({ size: style.size, fill: isColor(style.fill) ? style.fill : undefined, border: isColor(style.border) ? style.border : undefined });
    const h = style.size * TEXT_LINE_HEIGHT + pad * 2;
    const element = withStyle({
      id: newId(), kind: 'text', x: px, y: py - h / 2, w: Math.max(60, w), h, rot: 0,
      text: '', size: style.size, color: style.color, font: style.font,
      createdAt: now, updatedAt: now,
    }, style);
    this.openEditor(rect.page.id, element, true);
  }

  /** A press with the Text tool that's moving: past a few pixels on empty paper, it's drawing a box. */
  private dragTextBox(x: number, y: number) {
    const tap = this.tapPointer!;
    if (!tap.box) {
      if (Math.hypot(x - tap.x, y - tap.y) < BOX_DRAG_PIXELS) return;
      const rect = this.pageAt(tap.x, tap.y);
      if (!rect) return;
      const [px, py] = this.toPage(rect, tap.x, tap.y);
      // Pressing on a text box that's there already is for that box, not for a new one.
      if (this.doc.elementsOf(rect.page.id).some((element) => element.kind === 'text' && pointInBox(px, py, element, 4))) return;
      tap.box = { page: rect.page, x0: px, y0: py, x1: px, y1: py };
    }
    const rect = this.rectOf(tap.box.page.id);
    if (!rect) return;
    [tap.box.x1, tap.box.y1] = this.toPage(rect, x, y);
    this.requestLive();
  }

  /** A box drawn with the Text tool, opened for typing: as wide as drawn, and never shorter than drawn. */
  private drawnTextBox(draft: { page: PageRecord; x0: number; y0: number; x1: number; y1: number }) {
    if (this.editing) { this.finishEditing(); return; }
    const page = this.rectOf(draft.page.id)?.page ?? draft.page;
    const box = boxFromDrag(draft.x0, draft.y0, draft.x1, draft.y1, page);
    const now = Date.now();
    const style = this.tools.text;
    const element = withStyle({
      id: newId(), kind: 'text', x: box.x, y: box.y, w: box.w, h: box.h, minH: box.h, rot: 0,
      text: '', size: style.size, color: style.color, font: style.font, createdAt: now, updatedAt: now,
    }, style);
    this.openEditor(page.id, { ...element, h: textHeight(element) }, true);
  }

  private openEditor(page: string, element: TextElement, isNew: boolean) {
    this.finishEditing();
    const box = document.createElement('textarea');
    box.className = 'nt-text-edit';
    box.value = element.text;
    box.setAttribute('aria-label', 'Text box');
    box.spellcheck = true;
    box.autocapitalize = 'sentences';
    // One row when empty, so it's as tall as its words (a textarea starts two rows tall), as on the page.
    box.rows = 1;
    const grip = document.createElement('div');
    grip.className = 'nt-text-grip';
    grip.setAttribute('aria-hidden', 'true');
    this.host.append(box, grip);
    this.editing = { page, element: { ...element, rot: 0 }, isNew, box, grip };
    // Hidden from the page while it's being edited (see hiddenFor), so it isn't there twice.
    this.requestPaint();
    box.addEventListener('input', this.onEditorInput);
    grip.addEventListener('pointerdown', this.onGripDown);
    this.positionEditor();
    this.events.onEditing(styleOfText(element));
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
    // Once the keyboard is up, make sure what you're typing isn't under it.
    setTimeout(() => this.keepEditorVisible(), 350);
  }

  private keepEditorVisible() {
    const editing = this.editing;
    if (!editing) return;
    const viewportHeight = window.visualViewport?.height ?? this.height;
    const box = editing.box.getBoundingClientRect();
    const hostTop = this.host.getBoundingClientRect().top;
    const over = box.bottom - hostTop - (viewportHeight - hostTop) + 24;
    if (over > 0) {
      this.camY -= over;
      this.cameraMoved();
      this.settle();
    }
  }

  private onEditorInput = () => {
    const editing = this.editing;
    if (!editing) return;
    editing.element = { ...editing.element, text: editing.box.value };
    this.positionEditor();
  };

  private onGripDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const editing = this.editing;
    if (!editing) return;
    const startX = e.clientX;
    const startW = editing.element.w;
    const grip = editing.grip;
    try { grip.setPointerCapture?.(e.pointerId); } catch { /* It just isn't captured. */ }
    const move = (event: PointerEvent) => {
      if (!this.editing) return;
      this.editing.element = { ...this.editing.element, w: Math.max(40, startW + (event.clientX - startX) / this.z) };
      this.positionEditor();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      this.editing?.box.focus({ preventScroll: true });
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  };

  private positionEditor() {
    const editing = this.editing;
    if (!editing) return;
    const rect = this.rectOf(editing.page);
    if (!rect) return;
    const { element, box, grip } = editing;
    const x = (rect.x + element.x) * this.z + this.camX;
    const y = (rect.y + element.y) * this.z + this.camY;
    // A framed box looks the same while it's typed in as once it's done: its fill, its border
    // (drawn inside its edge, so it takes no room) and the room round the words.
    const pad = textPad(element) * this.z;
    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    box.style.width = `${Math.max(1, element.w * this.z - pad * 2)}px`;
    box.style.padding = pad ? `${pad}px` : '';
    box.style.background = element.fill ?? '';
    box.style.boxShadow = element.border ? `inset 0 0 0 ${TEXT_BORDER_WIDTH * this.z}px ${element.border}` : '';
    box.style.borderRadius = isFramed(element) ? `${frameRadius(element) * this.z}px` : '';
    box.style.font = textFont(element, this.z);
    box.style.lineHeight = String(TEXT_LINE_HEIGHT);
    box.style.color = element.color;
    box.style.textAlign = element.align ?? 'left';
    box.style.fontFamily = FONT_STACKS[element.font];
    box.style.height = 'auto';
    // The words' height (scrollHeight counts the padding too), and never less than the box was drawn.
    const words = Math.max(box.scrollHeight - pad * 2, element.size * TEXT_LINE_HEIGHT * this.z);
    const content = frameHeight(words / this.z, element) * this.z - pad * 2;
    box.style.height = `${content}px`;
    grip.style.left = `${x + element.w * this.z}px`;
    grip.style.top = `${y}px`;
    grip.style.height = `${content + pad * 2}px`;
  }

  /** New look for what's being typed, from the bar above the keyboard. */
  setTextStyle(style: TextStyle) {
    const editing = this.editing;
    if (!editing) return;
    editing.element = withStyle(editing.element, style);
    this.positionEditor();
    editing.box.focus({ preventScroll: true });
  }

  finishEditing() {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    const text = editing.box.value.replace(/\s+$/, '');
    editing.box.removeEventListener('input', this.onEditorInput);
    editing.box.remove();
    editing.grip.remove();
    // iPads can leave the page scrolled up after the keyboard goes.
    window.scrollTo(0, 0);
    this.events.onEditing(null);
    const original = this.doc.element(editing.page, editing.element.id);
    const now = Date.now();
    if (!text) {
      if (original) this.doc.apply([{ type: 'element', page: editing.page, before: original, after: tombstone(original, now) }]);
    } else {
      const finished: TextElement = { ...editing.element, text, h: textHeight({ ...editing.element, text }), rot: original?.kind === 'text' ? original.rot : 0, updatedAt: now };
      const changed = !original || JSON.stringify({ ...original, updatedAt: 0, seq: 0 }) !== JSON.stringify({ ...finished, updatedAt: 0, seq: 0 });
      if (changed) this.doc.apply([{ type: 'element', page: editing.page, before: original ?? null, after: finished }]);
    }
    this.events.onUndoState();
    this.requestPaint();
  }
}
