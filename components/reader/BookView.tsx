'use client';

import { lowerKey } from '@/lib/keys';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/study/Icon';
import { useWakeLock } from '@/components/useWakeLock';
import { formatBookmarkText, isBookmarkItem, roundStroke, strokeTouches, type Anchor, type BookMeta, type InkColor, type ReaderItem } from '@/lib/reader/items';
import { openEngine, type BookFile } from './bookinfo';
import { getFile, getProgress } from './db';
import { drawPixels, drawStroke, inkColor, MARKER_COLORS, MARKER_PIXELS, PEN_COLORS, PEN_PIXELS, sizeCanvas } from './ink';
import NotesPanel from './NotesPanel';
import type { BookSearchHit, Engine, ReaderSettings } from './source';
import { bookFileUrl, downloadBook, flushNow, ReaderSignedOut, saveProgressHere } from './sync';
import { useBookItems } from './useBookItems';
import FeedbackLink from '@/components/tickets/FeedbackLink';

// A book, full screen. The page sits under two canvases, one for saved pen marks and
// one for the stroke being drawn, and under a clear layer that takes every touch. That
// layer decides what a touch means: a pencil writes, a finger turns the page (or writes,
// in draw mode, until a pencil has been seen, after which a resting palm does nothing).

type Tool = 'pen' | 'marker' | 'eraser';

/**
 * A PDF bigger than this, not kept on this device, is read from the Pi a page at a time. The
 * first page shows in a moment, where fetching all of a textbook first takes minutes and can
 * be more than a phone will hold. Smaller ones are fetched whole and kept, so they open offline.
 */
const READ_FROM_PI_BYTES = 20 * 1024 * 1024;
type Panel = 'contents' | 'search' | 'notes' | 'notes-here' | 'look' | null;
type Undo = { kind: 'added' | 'removed'; item: ReaderItem };

const SWIPE_PIXELS = 44;
const TAP_PIXELS = 10;
const TAP_MS = 350;
const SIDE_ZONE = 0.28;
const ERASER_PIXELS = 11;
/** How close to the right edge a swipe has to start to pull out the notes. */
const EDGE_PIXELS = 34;
const QUICK_SWIPE_PIXELS = 70;
const QUICK_TAP_MOVE_PIXELS = 18;
/** Fingers touching just after the pencil lifts are a palm settling, not a gesture. */
const PEN_QUIET_MS = 400;
const GESTURE_HINT_KEY = 'reader-gesture-hint';
/** How much two fingers have to spread or close, as a share of their distance, to count as a pinch. */
const PINCH_START = 0.14;

const isStandalone = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true;

function fullscreenTarget() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  return el.requestFullscreen ? () => el.requestFullscreen() : el.webkitRequestFullscreen ? async () => el.webkitRequestFullscreen?.() : null;
}

export default function BookView({ book, startAt, settings, other, onSwitch, onSettings, onExit, onSignedOut }: {
  book: BookMeta;
  startAt: Anchor | null;
  settings: ReaderSettings;
  onSettings: (settings: ReaderSettings) => void;
  /** Its audio book, if you have it too. */
  other?: BookMeta;
  onSwitch?: (book: BookMeta) => void;
  onExit: () => void;
  onSignedOut: () => void;
}) {
  // Read straight from the public Library with no account: there's nowhere for notes or pen marks to go.
  const readOnly = !!book.publicUrl;
  const stageRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);

  const [phase, setPhase] = useState<'getting' | 'opening' | 'ready' | 'error'>('getting');
  const [fetched, setFetched] = useState(0);
  const [errorText, setErrorText] = useState('');
  const [, setTick] = useState(0);
  const [chrome, setChrome] = useState(true);
  const [panel, setPanel] = useState<Panel>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [pencilOnly, setPencilOnly] = useState(false);
  const [tool, setTool] = useState<Tool>('pen');
  const [penColor, setPenColor] = useState<InkColor>('ink');
  const [markerColor, setMarkerColor] = useState<InkColor>('yellow');
  const [undoCount, setUndoCount] = useState(0);
  const [isFull, setIsFull] = useState(false);
  const [canFull, setCanFull] = useState(false);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<BookSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<{ done: number; total: number } | null>(null);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [searchReason, setSearchReason] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((text: string, ms = 1400) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), ms);
  }, []);
  /** Which tool the eraser gives way to. */
  const lastInk = useRef<'pen' | 'marker'>('pen');
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  useWakeLock(phase === 'ready');

  useEffect(() => {
    setCanFull(!isStandalone() && !!fullscreenTarget());
    const onChange = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // ── Pen marks ────────────────────────────────────────────────────────────────

  const redrawRef = useRef<() => void>(() => {});
  const { all, version, addInk, addNote, addSketch, editNote, makeTyped, remove, restore } = useBookItems(book.id, () => redrawRef.current());
  const allRef = useRef(all);
  const settingsRef = useRef(settings);

  const redraw = useCallback(() => {
    const canvas = baseRef.current;
    const engine = engineRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!engine) return;
    const onPage = allRef.current().filter((item) => item.kind === 'ink' && !item.deleted && item.stroke);
    // Marker goes underneath, so it never dulls the pen on top of it.
    for (const tool of ['marker', 'pen'] as const) {
      for (const item of onPage) {
        if (item.stroke?.tool !== tool) continue;
        const origin = engine.project(item.anchor);
        if (origin) drawStroke(ctx, item.stroke, origin, settingsRef.current.theme);
      }
    }
  }, []);

  useLayoutEffect(() => {
    allRef.current = all;
    settingsRef.current = settings;
    redrawRef.current = redraw;
  });

  const fitCanvases = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    for (const canvas of [baseRef.current, liveRef.current]) {
      if (canvas) sizeCanvas(canvas, stage.clientWidth, stage.clientHeight);
    }
    redraw();
  }, [redraw]);

  const undoStack = useRef<Undo[]>([]);
  const pushUndo = (entry: Undo) => {
    undoStack.current.push(entry);
    if (undoStack.current.length > 200) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  };
  const undo = () => {
    const last = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!last) return;
    if (last.kind === 'added') remove(last.item);
    else restore(last.item);
  };

  // ── Opening the book ─────────────────────────────────────────────────────────

  useEffect(() => {
    let live = true;
    let lastPlace = '';
    // A phone can show a page number across several screens, so it's the exact spot that counts.
    const placeKey = (anchor: Anchor) => `${anchor.page}/${anchor.s ?? ''}/${anchor.o ?? ''}/${anchor.col ?? ''}`;
    let progressTimer: ReturnType<typeof setTimeout> | null = null;

    const pageChanged = () => {
      setTick((t) => t + 1);
      redrawRef.current();
      const engine = engineRef.current;
      if (!engine) return;
      if (progressTimer) clearTimeout(progressTimer);
      progressTimer = setTimeout(() => {
        const anchor = engine.here();
        if (placeKey(anchor) === lastPlace) return;
        lastPlace = placeKey(anchor);
        void saveProgressHere(book.id, { anchor, pct: engine.fraction(), total: engine.totalPages, atEnd: engine.atEnd() });
      }, 600);
    };

    (async () => {
      const kept = await getFile(book.id);
      const fromPi = !kept && book.format === 'pdf' && (!!book.publicUrl || book.size > READ_FROM_PI_BYTES);
      const file: BookFile = kept ?? (fromPi ? { url: bookFileUrl(book), size: book.size } : await downloadBook(book, (fraction) => { if (live) setFetched(fraction); }));
      if (!live) return;
      setPhase('opening');
      const at = startAt ?? (await getProgress(book.id))?.anchor ?? null;
      if (at) lastPlace = placeKey(at);
      const engine = await openEngine(book.format, file, stageRef.current!, settingsRef.current, pageChanged, (err) => {
        if (!live) return;
        if ((err as { status?: number })?.status === 401) { onSignedOut(); return; }
        setPhase('error');
        setErrorText(err.message || 'This book couldn’t be loaded.');
      });
      if (!live) { engine.destroy(); return; }
      engineRef.current = engine;
      fitCanvases();
      await engine.open(at);
      if (!live) return;
      setEngine(engine);
      setPhase('ready');
      redrawRef.current();
      if (fromPi && !book.publicUrl) say('Reading this from the Pi, a page at a time. To read it with no connection, keep it on this device from its ⋯ menu on the shelf.', 6000);
    })().catch((error) => {
      if (!live) return;
      if (error instanceof ReaderSignedOut || (error as { status?: number })?.status === 401) { onSignedOut(); return; }
      setPhase('error');
      setErrorText(error instanceof TypeError ? 'This book isn’t on this device yet, and there’s no connection to fetch it.' : error instanceof Error ? error.message : 'This book wouldn’t open.');
    });

    return () => {
      live = false;
      if (progressTimer) clearTimeout(progressTimer);
      const engine = engineRef.current;
      if (engine) {
        void saveProgressHere(book.id, { anchor: engine.here(), pct: engine.fraction(), total: engine.totalPages, atEnd: engine.atEnd() }).then(flushNow);
        engine.destroy();
      }
      engineRef.current = null;
    };
  }, [book.id]);

  // New settings or a turned device lay the book out again, keeping your place.
  const lastSettings = useRef(settings);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || lastSettings.current === settings) return;
    lastSettings.current = settings;
    void engine.layout(settings).then(() => redrawRef.current());
  }, [settings]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let size = `${stage.clientWidth}x${stage.clientHeight}`;
    const observer = new ResizeObserver(() => {
      const now = `${stage.clientWidth}x${stage.clientHeight}`;
      if (now === size) return;
      size = now;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fitCanvases();
        void engineRef.current?.layout(settingsRef.current).then(() => redrawRef.current());
      }, 200);
    });
    observer.observe(stage);
    return () => { observer.disconnect(); if (timer) clearTimeout(timer); };
  }, [fitCanvases]);

  // ── Touch, pencil, mouse and keys ────────────────────────────────────────────

  const drawRef = useRef({ drawMode, tool, penColor, markerColor, panel, chrome, pencilOnly });
  useLayoutEffect(() => {
    drawRef.current = { drawMode, tool, penColor, markerColor, panel, chrome, pencilOnly };
    if (tool !== 'eraser') lastInk.current = tool;
  });

  // The gestures aren't visible anywhere, so say what they are once, on devices that can do them.
  useEffect(() => {
    if (phase !== 'ready' || navigator.maxTouchPoints < 2 || readOnly) return;
    try {
      if (localStorage.getItem(GESTURE_HINT_KEY)) return;
      localStorage.setItem(GESTURE_HINT_KEY, 'seen');
    } catch { return; }
    say('Two fingers: tap to switch pen and eraser, swipe left for notes.', 5000);
  }, [phase, say, readOnly]);

  // Reading from the Library with no account: the ways into notes (a swipe, a key) lead to the contents.
  useEffect(() => {
    if (readOnly && (panel === 'notes' || panel === 'notes-here')) setPanel('contents');
  }, [panel, readOnly]);

  useEffect(() => {
    const layer = layerRef.current;
    const stage = stageRef.current;
    if (!layer || !stage) return;

    type Touch = { x: number; y: number; startX: number; startY: number; at: number };
    const touches = new Map<number, Touch>();
    let stroke: { pointer: number; points: number[]; tool: 'pen' | 'marker'; color: InkColor; width: number; fromPen: boolean } | null = null;
    let erasing: number | null = null;
    /** Two fingers down: a pinch once they've spread or closed enough, otherwise maybe a tap or swipe. */
    let pinch: { first: number; distance: number; zooming: boolean; at: number } | null = null;
    let pinchFrame = 0;
    let liveFrame = 0;
    let lastPenAt = 0;

    // Measured once per frame: each finger's move arrives on its own, and between the
    // two, a swipe would look like the fingers spreading apart.
    const applyPinch = () => {
      pinchFrame = 0;
      if (!pinch || touches.size !== 2) return;
      const [a, b] = [...touches.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      // Two fingers swiping never hold quite the same distance, so that alone isn't a pinch.
      if (!pinch.zooming && Math.abs(distance / Math.max(1, pinch.first) - 1) > PINCH_START) pinch.zooming = true;
      if (pinch.zooming) engineRef.current?.zoomBy(distance / Math.max(1, pinch.distance), (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.distance = distance;
    };

    /** Two-finger tap: into draw mode for a finger, then between the pen and the eraser. */
    const switchTool = () => {
      if (readOnly) return;
      const state = drawRef.current;
      if (!state.drawMode && !state.pencilOnly) {
        setDrawMode(true);
        setChrome(false);
        if (state.tool === 'eraser') setTool(lastInk.current);
        say('Drawing. Two-finger tap for the eraser.');
        return;
      }
      if (state.tool === 'eraser') {
        setTool(lastInk.current);
        say(lastInk.current === 'marker' ? 'Highlighter' : 'Pen');
      } else {
        setTool('eraser');
        say('Eraser');
      }
    };

    // Where the page sits, measured when a touch starts rather than on every pencil event:
    // measuring just after the screen has changed makes the browser lay it out mid-stroke.
    let origin = { left: 0, top: 0 };
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      origin = { left: rect.left, top: rect.top };
    };
    measure();
    const position = (e: PointerEvent) => ({ x: e.clientX - origin.left, y: e.clientY - origin.top });

    const paintLive = () => {
      liveFrame = 0;
      const ctx = liveRef.current?.getContext('2d');
      if (!ctx || !liveRef.current) return;
      ctx.clearRect(0, 0, liveRef.current.clientWidth, liveRef.current.clientHeight);
      if (stroke) drawPixels(ctx, stroke.tool, inkColor(stroke.color, settingsRef.current.theme), stroke.width, stroke.points);
    };
    const clearLive = () => {
      if (liveFrame) cancelAnimationFrame(liveFrame);
      paintLive();
    };

    const beginStroke = (e: PointerEvent) => {
      const { x, y } = position(e);
      const state = drawRef.current;
      const useMarker = state.tool === 'marker';
      stroke = {
        pointer: e.pointerId,
        points: [x, y, e.pointerType === 'pen' ? e.pressure : 0.5],
        tool: useMarker ? 'marker' : 'pen',
        color: useMarker ? state.markerColor : state.penColor,
        width: useMarker ? MARKER_PIXELS : PEN_PIXELS,
        fromPen: e.pointerType === 'pen',
      };
    };

    const extendStroke = (e: PointerEvent) => {
      if (!stroke) return;
      const events = e.getCoalescedEvents?.() ?? [];
      for (const event of events.length ? events : [e]) {
        const { x, y } = position(event);
        const lastX = stroke.points[stroke.points.length - 3];
        const lastY = stroke.points[stroke.points.length - 2];
        if (Math.hypot(x - lastX, y - lastY) < 0.7) continue;
        stroke.points.push(x, y, event.pointerType === 'pen' ? event.pressure : 0.5);
      }
      if (!liveFrame) liveFrame = requestAnimationFrame(paintLive);
    };

    const finishStroke = () => {
      const engine = engineRef.current;
      const done = stroke;
      stroke = null;
      clearLive();
      if (!engine || !done) return;
      const { anchor, origin } = engine.anchorAt(done.points[0], done.points[1]);
      const pts = new Array<number>(done.points.length);
      for (let i = 0; i < done.points.length; i += 3) {
        pts[i] = (done.points[i] - origin.ox) / origin.scale;
        pts[i + 1] = (done.points[i + 1] - origin.oy) / origin.scale;
        pts[i + 2] = done.points[i + 2];
      }
      const item = addInk(anchor, { tool: done.tool, color: done.color, width: done.width / origin.scale, pts: roundStroke(pts) });
      pushUndo({ kind: 'added', item });
    };

    const eraseAt = (e: PointerEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const { x, y } = position(e);
      for (const item of allRef.current()) {
        if (item.kind !== 'ink' || item.deleted || !item.stroke) continue;
        const origin = engine.project(item.anchor);
        if (!origin) continue;
        if (strokeTouches(item.stroke.pts, (x - origin.ox) / origin.scale, (y - origin.oy) / origin.scale, ERASER_PIXELS / origin.scale)) {
          pushUndo({ kind: 'removed', item });
          remove(item);
        }
      }
    };

    const startMark = (e: PointerEvent) => {
      if (drawRef.current.tool === 'eraser') {
        erasing = e.pointerId;
        eraseAt(e);
      } else {
        beginStroke(e);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (!stroke && erasing === null && !touches.size) measure();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // It throws for a pointer that's already gone, and that mustn't cost a stroke.
      try { layer.setPointerCapture?.(e.pointerId); } catch { /* Then it just isn't captured. */ }
      const { x, y } = position(e);
      if (e.pointerType === 'pen' && !readOnly) {
        // The pencil always writes, and switches to Pencil-only unless the user toggles back.
        if (!drawRef.current.pencilOnly) {
          drawRef.current.pencilOnly = true;
          setPencilOnly(true);
        }
        lastPenAt = Date.now();
        touches.clear();
        pinch = null;
        startMark(e);
        return;
      }
      // Fingers write only in draw mode, and not when Pencil-only is active.
      if (drawRef.current.drawMode && !drawRef.current.pencilOnly && !touches.size && !stroke && erasing === null) {
        touches.set(e.pointerId, { x, y, startX: x, startY: y, at: Date.now() });
        startMark(e);
        return;
      }
      touches.set(e.pointerId, { x, y, startX: x, startY: y, at: Date.now() });
      if (touches.size === 2) {
        // A second finger means a pinch, so the first one's stroke was a false start.
        stroke = null;
        erasing = null;
        clearLive();
        const [a, b] = [...touches.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        pinch = { first: distance, distance, zooming: false, at: Date.now() };
      }
    };

    const onMove = (e: PointerEvent) => {
      if (stroke?.pointer === e.pointerId) { extendStroke(e); return; }
      if (erasing === e.pointerId) { eraseAt(e); return; }
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      const { x, y } = position(e);
      const dx = x - touch.x;
      const dy = y - touch.y;
      touch.x = x;
      touch.y = y;
      const engine = engineRef.current;
      if (pinch && touches.size === 2) {
        if (!pinchFrame) pinchFrame = requestAnimationFrame(applyPinch);
      } else if (engine?.zoomed()) {
        engine.panBy(dx, dy);
      }
    };

    /** The first of two fingers has lifted: what did the pair of them just do? */
    const finishTwoFingers = (one: Touch, other: Touch | undefined, gesture: NonNullable<typeof pinch>) => {
      if (!other || Date.now() - lastPenAt < PEN_QUIET_MS || engineRef.current?.zoomed()) return;
      const dxOne = one.x - one.startX;
      const dyOne = one.y - one.startY;
      const dxOther = other.x - other.startX;
      const dyOther = other.y - other.startY;
      if (Math.max(Math.hypot(dxOne, dyOne), Math.hypot(dxOther, dyOther)) < QUICK_TAP_MOVE_PIXELS) {
        if (Date.now() - gesture.at < TAP_MS) switchTool();
        return;
      }
      const dx = (dxOne + dxOther) / 2;
      const dy = (dyOne + dyOther) / 2;
      if (Math.abs(dx) < QUICK_SWIPE_PIXELS || Math.abs(dx) < Math.abs(dy) * 1.4 || Math.sign(dxOne) !== Math.sign(dxOther)) return;
      setChrome(false);
      setPanel(dx < 0 ? 'notes' : 'contents');
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'pen') lastPenAt = Date.now();
      if (stroke?.pointer === e.pointerId) {
        // A quick touch of the pencil outside draw mode is a tap, not a dot.
        const tapped = stroke.fromPen && !drawRef.current.drawMode && stroke.points.length <= 12;
        if (tapped) {
          const { x, y } = position(e);
          stroke = null;
          clearLive();
          handleTap(x, y);
        } else {
          finishStroke();
        }
        touches.delete(e.pointerId);
        return;
      }
      if (erasing === e.pointerId) { erasing = null; touches.delete(e.pointerId); return; }
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      // Whatever the fingers did in this last frame still counts.
      if (pinchFrame) {
        cancelAnimationFrame(pinchFrame);
        applyPinch();
      }
      touches.delete(e.pointerId);
      const engine = engineRef.current;
      if (pinch) {
        const gesture = pinch;
        const other = [...touches.values()][0];
        pinch = null;
        // The other finger lifting too shouldn't count as a tap or swipe.
        touches.clear();
        if (gesture.zooming) engine?.settle();
        // Judged by where the fingers ended up, in case one slow frame looked like a pinch.
        const heldApart = Math.abs(gesture.distance / Math.max(1, gesture.first) - 1) <= PINCH_START;
        if (heldApart && e.type !== 'pointercancel') finishTwoFingers(touch, other, gesture);
        return;
      }
      if (e.type === 'pointercancel') return;
      if (engine?.zoomed()) {
        engine.settle();
      }
      const dx = touch.x - touch.startX;
      const dy = touch.y - touch.startY;
      const moved = Math.hypot(dx, dy);
      const quick = Date.now() - touch.at < TAP_MS;
      if (moved < TAP_PIXELS && quick) handleTap(touch.x, touch.y);
      else if (touch.startX > stage.clientWidth - EDGE_PIXELS && dx < -SWIPE_PIXELS && Math.abs(dx) > Math.abs(dy)) {
        // Pulled in from the right edge: the notes, in draw mode or out of it.
        setChrome(false);
        setPanel('notes');
      } else if (drawRef.current.drawMode && !drawRef.current.pencilOnly) return;
      else if (!engine?.zoomed() && Date.now() - lastPenAt >= PEN_QUIET_MS && Math.abs(dx) > SWIPE_PIXELS && Math.abs(dx) > Math.abs(dy) * 1.4) {
        void (dx < 0 ? engine?.next() : engine?.prev());
        if (!drawRef.current.drawMode) setChrome(false);
      }
    };

    const handleTap = (x: number, y: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const state = drawRef.current;
      if (state.drawMode) {
        if (!state.pencilOnly || Date.now() - lastPenAt < PEN_QUIET_MS) return;
        if (engine.tap(x, y)) return;
        const share = x / stage.clientWidth;
        if (share < SIDE_ZONE) void engine.prev();
        else if (share > 1 - SIDE_ZONE) void engine.next();
        return;
      }
      if (state.chrome) { setChrome(false); return; }
      if (engine.tap(x, y)) return;
      const share = x / stage.clientWidth;
      if (engine.zoomed() || (share >= SIDE_ZONE && share <= 1 - SIDE_ZONE)) setChrome(true);
      else void (share < SIDE_ZONE ? engine.prev() : engine.next());
    };

    const onWheel = (e: WheelEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      e.preventDefault();
      if (e.ctrlKey) {
        engine.zoomBy(Math.exp(-e.deltaY / 200), e.offsetX, e.offsetY);
        window.clearTimeout(wheelTimer);
        wheelTimer = window.setTimeout(() => engine.settle(), 200);
      } else if (engine.zoomed()) {
        engine.panBy(-e.deltaX, -e.deltaY);
      } else if (Date.now() - lastWheel > 300 && Math.abs(e.deltaY) + Math.abs(e.deltaX) > 20) {
        lastWheel = Date.now();
        void (e.deltaY + e.deltaX > 0 ? engine.next() : engine.prev());
      }
    };
    let lastWheel = 0;
    let wheelTimer = 0;

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && lowerKey(e) === 'f') {
        e.preventDefault();
        setChrome(false);
        setPanel('search');
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        if (e.key === 'Escape' && drawRef.current.panel === 'search') setPanel(null);
        return;
      }
      const engine = engineRef.current;
      if (e.key === 'Escape') {
        if (drawRef.current.panel) setPanel(null);
        else if (drawRef.current.drawMode) setDrawMode(false);
        else onExit();
        return;
      }
      if (!engine || drawRef.current.panel) return;
      if (e.key === 'n') { setChrome(false); setPanel('notes'); return; }
      if (e.key === 'e') { setTool('eraser'); say('Eraser'); return; }
      if (e.key === 'p') { setTool(lastInk.current); say(lastInk.current === 'marker' ? 'Highlighter' : 'Pen'); return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); void engine.next(); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); void engine.prev(); }
    };

    // iPhones scroll and zoom the whole page under a finger unless they're told not to.
    const stopScroll = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };

    layer.addEventListener('pointerdown', onDown);
    layer.addEventListener('pointermove', onMove);
    layer.addEventListener('pointerup', onUp);
    layer.addEventListener('pointercancel', onUp);
    layer.addEventListener('wheel', onWheel, { passive: false });
    layer.addEventListener('touchstart', stopScroll, { passive: false });
    layer.addEventListener('touchmove', stopScroll, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      layer.removeEventListener('pointerdown', onDown);
      layer.removeEventListener('pointermove', onMove);
      layer.removeEventListener('pointerup', onUp);
      layer.removeEventListener('pointercancel', onUp);
      layer.removeEventListener('wheel', onWheel);
      layer.removeEventListener('touchstart', stopScroll);
      layer.removeEventListener('touchmove', stopScroll);
      window.removeEventListener('keydown', onKey);
      if (liveFrame) cancelAnimationFrame(liveFrame);
      if (pinchFrame) cancelAnimationFrame(pinchFrame);
    };
  }, [addInk, remove]);

  // ── What's on screen ─────────────────────────────────────────────────────────

  const ready = phase === 'ready' && !!engine;
  const here = ready ? engine.here() : undefined;
  // `version` is what says these have changed: the list itself lives outside React.
  const items = useMemo(() => all(), [all, version]);
  const isOnPage = useCallback((anchor: Anchor) => engineRef.current?.onScreen(anchor) ?? false, []);
  const notesHere = ready ? items.filter((item) => (item.kind === 'note' || item.kind === 'sketch') && !item.deleted && engine.onScreen(item.anchor)).length : 0;
  const bookmarkHere = ready && !readOnly ? items.find((item) => isBookmarkItem(item) && engine.onScreen(item.anchor)) : undefined;
  const fraction = dragFraction ?? (ready ? engine.fraction() : 0);
  const pageLabel = ready && here ? `${engine.kind === 'fixed' ? '' : 'p. '}${here.page} of ${engine.totalPages}` : '';

  useEffect(() => {
    if (panel !== 'search' || !ready) return;
    if (!engine.searchable) {
      setSearching(false);
      setSearchHits([]);
      setSearchProgress(null);
      setSearchTruncated(false);
      void engine.searchText('').then((r) => setSearchReason(r.reason || 'This book cannot be searched.'));
      return;
    }
    setSearchReason('');
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearching(false);
      setSearchHits([]);
      setSearchProgress(null);
      setSearchTruncated(false);
      return;
    }

    const ac = new AbortController();
    setSearching(true);
    setSearchHits([]);
    setSearchProgress(null);
    setSearchTruncated(false);
    const timer = setTimeout(() => {
      void engine.searchText(q, {
        signal: ac.signal,
        maxHits: 80,
        onProgress: (done, total, hits) => {
          if (ac.signal.aborted) return;
          setSearchProgress({ done, total });
          setSearchHits(hits);
        },
      }).then((res) => {
        if (ac.signal.aborted) return;
        setSearchHits(res.hits);
        setSearchTruncated(!!res.truncated);
        setSearchReason(res.reason || '');
        setSearching(false);
        setSearchProgress(null);
      }).catch(() => {
        if (!ac.signal.aborted) setSearching(false);
      });
    }, 220);

    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [panel, ready, engine, searchQuery]);

  const toggleBookmark = () => {
    const eng = engineRef.current;
    if (!eng || readOnly) return;
    if (bookmarkHere) {
      remove(bookmarkHere);
      say('Bookmark removed');
    } else {
      addNote(eng.here(), formatBookmarkText(eng.here()));
      say('Bookmarked');
    }
  };

  const jump = (anchor: Anchor) => {
    setPanel(null);
    setChrome(false);
    void engineRef.current?.goTo(anchor);
  };

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void fullscreenTarget()?.();
  };

  const { theme, fontSize, lineHeight, font } = settings;
  const toolColors = tool === 'marker' ? MARKER_COLORS : PEN_COLORS;

  return (
    <div className="rd-book" data-rd-theme={theme}>
      <div className="rd-stage" ref={stageRef}>
        <canvas className="rd-ink" ref={baseRef} />
        <canvas className="rd-ink" ref={liveRef} />
        <div className={`rd-touch${drawMode ? ' is-drawing' : ''}`} ref={layerRef} aria-hidden />
      </div>

      {phase !== 'ready' && (
        <div className="rd-status">
          {phase === 'error' ? (
            <>
              <p>{errorText}</p>
              <button type="button" className="rd-btn" onClick={onExit}>Back to your books</button>
            </>
          ) : phase === 'getting' ? (
            <>
              <p>Fetching {book.title}…</p>
              <div className="rd-meter"><span style={{ width: `${Math.round(fetched * 100)}%` }} /></div>
            </>
          ) : (
            <p>Opening {book.title}…</p>
          )}
        </div>
      )}

      {ready && here && !chrome && !drawMode && !panel && (
        <div className="rd-folio" aria-live="off">
          {pageLabel}
        </div>
      )}

      {ready && notesHere > 0 && !chrome && !drawMode && !panel && (
        <button type="button" className="rd-page-note" onClick={() => setPanel('notes-here')} aria-label={`${notesHere} note${notesHere === 1 ? '' : 's'} on this page`}>
          <Icon name="note" /> {notesHere}
        </button>
      )}

      {ready && tool === 'eraser' && !drawMode && !panel && (
        <button type="button" className="rd-tool-pill" onClick={() => setTool(lastInk.current)}><Icon name="eraser" /> Eraser on. Back to pen</button>
      )}

      {toast && <div className="rd-toast" role="status">{toast}</div>}

      {chrome && !drawMode && (
        <header className="rd-bar rd-top">
          <button type="button" className="rd-back" onClick={onExit} aria-label="Back to your books"><Icon name="chevron" className="is-flipped" /><span>Books</span></button>
          <div className="rd-bar-title">
            <strong>{book.title}</strong>
            {here?.chapter && <span>{here.chapter}</span>}
          </div>
          {other && onSwitch && <button type="button" className="rd-icon-btn" onClick={() => onSwitch(other)} aria-label="Listen to the audio book"><Icon name="play" /></button>}
          <button type="button" className="rd-icon-btn" onClick={() => setPanel('search')} aria-label="Search in book" title="Search in book (Ctrl+F)" disabled={!ready}><Icon name="search" /></button>
          {!readOnly && (
            <button
              type="button"
              className={`rd-icon-btn rd-bookmark-btn${bookmarkHere ? ' is-on' : ''}`}
              aria-pressed={!!bookmarkHere}
              onClick={toggleBookmark}
              aria-label={bookmarkHere ? 'Remove bookmark' : 'Bookmark this page'}
              title={bookmarkHere ? 'Remove bookmark' : 'Bookmark this page'}
              disabled={!ready}
            >
              <Icon name="bookmark" />
            </button>
          )}
          <button type="button" className="rd-icon-btn" onClick={() => setPanel('contents')} aria-label="Contents" disabled={!ready}><Icon name="list" /></button>
          {!readOnly && <button type="button" className="rd-icon-btn" onClick={() => setPanel('notes')} aria-label="Notes" disabled={!ready}><Icon name="note" /></button>}
          <button type="button" className="rd-icon-btn" onClick={() => setPanel('look')} aria-label="How the page looks" disabled={!ready}><Icon name="text" /></button>
          {canFull && <button type="button" className="rd-icon-btn" onClick={toggleFull} aria-label={isFull ? 'Leave full screen' : 'Full screen'}><Icon name={isFull ? 'shrink' : 'expand'} /></button>}
        </header>
      )}

      {chrome && !drawMode && ready && (
        <footer className="rd-bar rd-bottom">
          <input
            type="range" min={0} max={1000} aria-label="Move through the book" className="rd-slider"
            value={Math.round(fraction * 1000)}
            onChange={(e) => setDragFraction(Number(e.target.value) / 1000)}
            onPointerUp={() => { if (dragFraction !== null) { void engine.goToFraction(dragFraction); setDragFraction(null); } }}
            onPointerCancel={() => setDragFraction(null)}
            onKeyUp={() => { if (dragFraction !== null) { void engine.goToFraction(dragFraction); setDragFraction(null); } }}
          />
          <span className="rd-bar-page">{pageLabel}</span>
          {!readOnly && <button type="button" className="rd-btn is-primary" onClick={() => { setChrome(false); setDrawMode(true); }}><Icon name="pencil" /> Draw</button>}
        </footer>
      )}

      {drawMode && (
        <div className="rd-tools" role="toolbar" aria-label="Pen">
          <button type="button" className={`rd-icon-btn${tool === 'pen' ? ' is-on' : ''}`} aria-pressed={tool === 'pen'} aria-label="Pen" onClick={() => setTool('pen')}><Icon name="pencil" /></button>
          <button type="button" className={`rd-icon-btn${tool === 'marker' ? ' is-on' : ''}`} aria-pressed={tool === 'marker'} aria-label="Highlighter" onClick={() => setTool('marker')}><Icon name="marker" /></button>
          <button type="button" className={`rd-icon-btn${tool === 'eraser' ? ' is-on' : ''}`} aria-pressed={tool === 'eraser'} aria-label="Eraser" onClick={() => setTool('eraser')}><Icon name="eraser" /></button>
          {tool !== 'eraser' && <span className="rd-tools-gap" />}
          {tool !== 'eraser' && toolColors.map((color) => {
            const current = tool === 'marker' ? markerColor : penColor;
            return (
              <button
                key={color} type="button" className={`rd-swatch${current === color ? ' is-on' : ''}`} aria-label={color} aria-pressed={current === color}
                style={{ background: inkColor(color, theme) }}
                onClick={() => (tool === 'marker' ? setMarkerColor(color) : setPenColor(color))}
              />
            );
          })}
          <span className="rd-tools-gap" />
          <button
            type="button"
            className={`rd-btn is-small${!pencilOnly ? ' is-primary' : ''}`}
            aria-pressed={!pencilOnly}
            title={pencilOnly ? 'Pencil only (fingers turn pages). Tap to allow finger drawing.' : 'Finger + Pencil can draw. Tap to switch to Pencil only.'}
            onClick={() => {
              const next = !pencilOnly;
              setPencilOnly(next);
              drawRef.current.pencilOnly = next;
              say(next ? 'Pencil only — fingers turn pages' : 'Finger + Pencil can draw');
            }}
          >
            {pencilOnly ? '✏️ Pencil only' : '👆 Finger + Pencil'}
          </button>
          <button type="button" className="rd-icon-btn" aria-label="Undo" disabled={!undoCount} onClick={undo}><Icon name="undo" /></button>
          <button type="button" className="rd-btn is-primary" onClick={() => { setDrawMode(false); if (tool === 'eraser') setTool(lastInk.current); }}>Done</button>
        </div>
      )}

      {panel && ready && here && (
        <div className="rd-sheet-wrap" onClick={() => setPanel(null)}>
          <aside
            className="rd-sheet"
            onClick={(e) => e.stopPropagation()}
            aria-label={panel === 'contents' ? 'Contents' : panel === 'search' ? 'Search in book' : panel === 'look' ? 'How the page looks' : 'Notes'}
            onPointerDown={(e) => {
              // Not from anything that uses a drag for itself: the handwriting card, a text box, the sliders.
              const own = (e.target as Element).closest('canvas, textarea, input');
              swipeStart.current = e.pointerType !== 'mouse' && !own ? { x: e.clientX, y: e.clientY } : null;
            }}
            onPointerUp={(e) => {
              const start = swipeStart.current;
              swipeStart.current = null;
              if (start && e.clientX - start.x > QUICK_SWIPE_PIXELS && Math.abs(e.clientY - start.y) < QUICK_SWIPE_PIXELS / 2) setPanel(null);
            }}
          >
            <div className="rd-sheet-head">
              <div className="rd-tabs">
                <button type="button" className={panel === 'contents' ? 'is-on' : ''} onClick={() => setPanel('contents')}>Contents</button>
                <button type="button" className={panel === 'search' ? 'is-on' : ''} onClick={() => setPanel('search')}>Search</button>
                {!readOnly && <button type="button" className={panel === 'notes' || panel === 'notes-here' ? 'is-on' : ''} onClick={() => setPanel('notes')}>Notes</button>}
                <button type="button" className={panel === 'look' ? 'is-on' : ''} onClick={() => setPanel('look')}>Page</button>
              </div>
              <span className="rd-grow" />
              <button type="button" className="rd-icon-btn" onClick={() => setPanel(null)} aria-label="Close"><Icon name="x" /></button>
            </div>
            <div className="rd-sheet-body">
              {panel === 'search' && (
                <div className="rd-search-panel">
                  {!engine.searchable ? (
                    <p className="rd-empty">{searchReason || 'This book is made of images, so there is no text to search.'}</p>
                  ) : (
                    <>
                      <input
                        ref={searchInputRef}
                        type="search"
                        className="rd-input"
                        placeholder="Search in this book…"
                        aria-label="Search in this book"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                      {searchQuery.trim().length > 0 && searchQuery.trim().length < 2 && (
                        <p className="rd-hint">Type at least 2 characters to search.</p>
                      )}
                      {searching && (
                        <p className="rd-search-status" role="status">
                          {searchProgress ? `Searching ${searchProgress.done} / ${searchProgress.total}… (${searchHits.length} found)` : 'Searching…'}
                        </p>
                      )}
                      {!searching && searchQuery.trim().length >= 2 && (
                        <p className="rd-search-status" role="status">
                          {searchHits.length
                            ? `${searchHits.length}${searchTruncated ? '+' : ''} match${searchHits.length === 1 ? '' : 'es'}`
                            : 'No matches found.'}
                        </p>
                      )}
                      {searchHits.length > 0 && (
                        <ul className="rd-notes-results rd-search-results">
                          {searchHits.map((hit, i) => (
                            <li key={`${hit.anchor.page}-${hit.anchor.s ?? 0}-${hit.anchor.o ?? i}-${i}`}>
                              <button type="button" className="rd-search-hit" onClick={() => jump(hit.anchor)}>
                                <small>{hit.chapter ? `${hit.chapter} · p. ${hit.anchor.page}` : `p. ${hit.anchor.page}`}</small>
                                <span>
                                  {hit.before}
                                  <mark>{hit.match}</mark>
                                  {hit.after}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              )}
              {panel === 'contents' && (
                engine.toc.length ? (
                  <ul className="rd-toc">
                    {engine.toc.map((entry, i) => (
                      <li key={i} style={{ paddingLeft: `${entry.depth * 0.9}rem` }}>
                        <button type="button" onClick={() => { setPanel(null); setChrome(false); void engineRef.current?.goToToc(entry); }}>
                          <span>{entry.label}</span>
                          {entry.page !== undefined && <span className="rd-toc-page">{entry.page}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="rd-empty">This book doesn’t list its chapters. The slider moves through it.</p>
              )}
              {(panel === 'notes' || panel === 'notes-here') && (
                <NotesPanel
                  key={panel}
                  items={items}
                  theme={theme}
                  here={here}
                  isOnPage={isOnPage}
                  startOnPage={panel === 'notes-here'}
                  onJump={jump}
                  onAddNote={(text) => addNote(engineRef.current!.here(), text)}
                  onAddSketch={(strokes, aspect) => addSketch(engineRef.current!.here(), strokes, aspect)}
                  onEdit={editNote}
                  onDelete={remove}
                  onMakeTyped={makeTyped}
                />
              )}
              {panel === 'look' && (
                <div className="rd-look">
                  <div className="rd-label">Colour</div>
                  <div className="rd-themes">
                    {(['paper', 'sepia', 'night'] as const).map((value) => (
                      <button type="button" key={value} data-rd-swatch={value} className={theme === value ? 'is-on' : ''} aria-pressed={theme === value} onClick={() => onSettings({ ...settings, theme: value })}>{value[0].toUpperCase() + value.slice(1)}</button>
                    ))}
                  </div>
                  {engine.kind === 'flow' ? (
                    <>
                      <div className="rd-label">Text size</div>
                      <div className="rd-stepper">
                        <button type="button" className="rd-btn" aria-label="Smaller text" disabled={fontSize <= 12} onClick={() => onSettings({ ...settings, fontSize: fontSize - 1 })}>A−</button>
                        <span>{fontSize}</span>
                        <button type="button" className="rd-btn" aria-label="Bigger text" disabled={fontSize >= 34} onClick={() => onSettings({ ...settings, fontSize: fontSize + 1 })}>A+</button>
                      </div>
                      <div className="rd-label">Line spacing</div>
                      <div className="rd-tabs">
                        {([['Tight', 1.3], ['Normal', 1.5], ['Loose', 1.75]] as const).map(([label, value]) => (
                          <button type="button" key={label} className={lineHeight === value ? 'is-on' : ''} aria-pressed={lineHeight === value} onClick={() => onSettings({ ...settings, lineHeight: value })}>{label}</button>
                        ))}
                      </div>
                      <div className="rd-label">Font</div>
                      <div className="rd-tabs">
                        {([['The book’s', 'book'], ['Serif', 'serif'], ['Sans', 'sans']] as const).map(([label, value]) => (
                          <button type="button" key={value} className={font === value ? 'is-on' : ''} aria-pressed={font === value} onClick={() => onSettings({ ...settings, font: value })}>{label}</button>
                        ))}
                      </div>
                      <p className="rd-hint">Page numbers and your notes stay put when you change these, and your pen marks stay with their words.</p>
                    </>
                  ) : (
                    <p className="rd-hint">Pinch to zoom in, and drag to move around the page.</p>
                  )}
                  <div className="rd-label">Quick gestures</div>
                  <ul className="rd-gestures">
                    <li><strong>Apple Pencil</strong><span>Just write. You don’t need to open anything first.</span></li>
                    <li><strong>Two-finger tap</strong><span>Switches between the pen and the eraser. Without a pencil, the first one starts drawing.</span></li>
                    <li><strong>Swipe left with two fingers, or in from the right edge</strong><span>Opens your notes. Swipe right on them to close.</span></li>
                    <li><strong>Swipe right with two fingers</strong><span>Opens the contents.</span></li>
                  </ul>
                  <FeedbackLink className="rd-btn rd-feedback" />
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
