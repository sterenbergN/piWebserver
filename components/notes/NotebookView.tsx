'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/study/Icon';
import { useTheme } from '@/components/ThemeProvider';
import { useWakeLock } from '@/components/useWakeLock';
import type { ShapeKind } from '@/lib/notes/geometry';
import { isDark, TEXT_FONTS, type MarkElement, type MarkRole, type Notebook, type PageRecord, type StrokeElement, type TextFont } from '@/lib/notes/items';
import { getKv, getLibraryRecord, placeKey, putKv } from './db';
import { NotebookDoc, newId } from './doc';
import { GESTURE_ACTIONS, GESTURES, KEY_TOOLS, NoteCanvas, noteClipboard, type EngineSettings, type GestureAction, type GestureName, type SelectionInfo, type TextStyle, type ToolName, type Tools } from './engine';
import { exportPdf, exportPng, parsePageRange, safeFileName, shareOrSave } from './export';
import { ConnectDialog, Glyph, type ConnectRequest } from './Connect';
import { linksToQuestion, missingTitleLinks, questionHref } from './daily';
import { addPdfToNotebook, bringFilesAcross, linksTo, preparePicture, searchNotebook, type PagePlace, type SearchHit } from './notebooks';
import PagesPanel from './PagesPanel';
import { RecordingBar, RecordingsPanel, useRecorder } from './Recorder';
import { keepNewFile, newFileId, scheduleSync, syncNow, watchNews, watchSync, type SyncState } from './sync';
import { TemplateGrid, PaperSwatches } from './TemplatePicker';
import FeedbackLink from '@/components/tickets/FeedbackLink';
import WorkLogDay from '@/components/worklog/WorkLogDay';
import { localToday } from '@/lib/habits/dates';
import { isWorklogTemplate } from '@/lib/worklog/layout';
import { dayOfPage, headingBox, nextWorklogPage } from '@/lib/worklog/pages';
import { pageFull, stampFor } from '@/lib/worklog/rows';
import { keepsTextFocus } from '@/lib/notes/fields';
import { TEXT_FILLS } from '@/lib/notes/text-frame';

// A notebook, full screen: the canvas (engine.ts), with the toolbar, tool settings and panels
// around it. The canvas draws outside React and tells this what's changed through its events.

type Panel = 'pages' | 'search' | 'export' | 'settings' | 'recordings' | 'add-page' | 'links-here' | 'worklog' | null;


/** Where you were before following a link, to come back to. */
export type Place = { notebook: string; page: string };

const TOOLS_KEY = 'notes-tools';
const SETTINGS_KEY = 'notes-settings';
/** The height of the tool options under the toolbar, with the gap above them. */
const OPTIONS_ROOM = 58;
const HINT_KEY = 'notes-gesture-hint';
const NIGHT_KEY = 'notes-night';

const PEN_COLORS = ['#1d1f27', '#d13a32', '#2a6bd1', '#2c8a57', '#7b3fc9', '#e07b1a', '#ffffff'];
const MARKER_COLORS = ['#ffe14d', '#9ff0b4', '#ffb3d1', '#a6d8ff', '#ffc078', '#d0b3ff'];
const TAPE_COLORS = ['#c9ccd3', '#f2c14e', '#7fb8d8', '#e58fa6'];
const PEN_WIDTHS = [0.8, 1.3, 2, 3.2];
const MARKER_WIDTHS = [9, 14, 22];
const SHAPE_WIDTHS = [0.8, 1.5, 2.5];
const TAPE_WIDTHS = [12, 20, 34];
const ERASER_WIDTHS = [4, 10, 22];
const TEXT_SIZES = [10, 12, 14, 18, 24, 32, 48];

const DEFAULT_TOOLS: Tools = {
  tool: 'pen',
  penStyle: 'fountain',
  penColor: PEN_COLORS[0],
  penWidth: PEN_WIDTHS[1],
  markerColor: MARKER_COLORS[0],
  markerWidth: MARKER_WIDTHS[1],
  eraserMode: 'partial',
  eraserWidth: ERASER_WIDTHS[1],
  shapeKind: 'auto',
  shapeColor: PEN_COLORS[0],
  shapeWidth: SHAPE_WIDTHS[1],
  tapeColor: TAPE_COLORS[0],
  tapeWidth: TAPE_WIDTHS[1],
  text: { size: 14, color: PEN_COLORS[0], font: 'sans', bold: false, italic: false, align: 'left' },
};

const DEFAULT_GESTURES: EngineSettings['gestures'] = { twoFingerTap: 'eraser', twoFingerDoubleTap: 'none', threeFingerTap: 'undo', fingerHold: 'none' };
const DEFAULT_SETTINGS: EngineSettings = { direction: 'vertical', fingerDraws: 'auto', gestures: DEFAULT_GESTURES, snapShapes: true, swipeNewPage: true };

const GESTURE_LABELS: Record<GestureName, string> = {
  twoFingerTap: 'Two-finger tap',
  twoFingerDoubleTap: 'Two-finger double tap',
  threeFingerTap: 'Three-finger tap',
  fingerHold: 'Hold a finger still',
};
const ACTION_LABELS: Record<GestureAction, string> = {
  none: 'Nothing',
  undo: 'Undo',
  redo: 'Redo',
  eraser: 'Pen and eraser',
  lasso: 'Lasso, and back',
  marker: 'Highlighter, and back',
  shape: 'Shapes, and back',
  text: 'Text, and back',
  tape: 'Tape, and back',
  hand: 'Just move around, and back',
  previous: 'The tool before',
  fit: 'Fit the page',
  toolbar: 'Hide or show the toolbar',
};

/** Settings saved before gestures could be chosen had only the two-finger tap. */
function loadSettings(): EngineSettings {
  const saved = loadStored<EngineSettings & { twoFingerTap?: 'eraser' | 'undo' }>(SETTINGS_KEY, DEFAULT_SETTINGS);
  const gestures = { ...DEFAULT_GESTURES, ...(saved.gestures ?? {}) };
  if (saved.twoFingerTap && !(saved.gestures && 'twoFingerTap' in saved.gestures)) gestures.twoFingerTap = saved.twoFingerTap;
  const { twoFingerTap: _old, ...rest } = saved;
  return { ...rest, gestures };
}

function loadStored<T extends object>(key: string, fallback: T): T {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved) return { ...fallback, ...saved };
  } catch { /* Private browsing, or something unreadable: defaults are fine. */ }
  return fallback;
}

const TOOL_BUTTONS: { tool: ToolName; icon: IconName; label: string }[] = [
  { tool: 'pen', icon: 'pencil', label: 'Pen' },
  { tool: 'marker', icon: 'marker', label: 'Highlighter' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
  { tool: 'lasso', icon: 'lasso', label: 'Lasso: select and move' },
  { tool: 'shape', icon: 'shapes', label: 'Shapes' },
  { tool: 'text', icon: 'text', label: 'Text' },
  { tool: 'tape', icon: 'tape', label: 'Tape: hide things, tap to show' },
  { tool: 'hand', icon: 'hand', label: 'Just move around' },
];

const SHAPE_KINDS: { kind: 'auto' | ShapeKind; label: string }[] = [
  { kind: 'auto', label: 'Auto' }, { kind: 'line', label: 'Line' }, { kind: 'arrow', label: 'Arrow' }, { kind: 'rect', label: 'Box' }, { kind: 'ellipse', label: 'Oval' }, { kind: 'triangle', label: 'Triangle' },
];

/** `value` empty: none of them is chosen (a text box's fill or border left off). */
function Swatches({ colors, value, onPick }: { colors: string[]; value: string; onPick: (color: string) => void }) {
  const known = !value || colors.includes(value.toLowerCase());
  return (
    <>
      {colors.map((color) => (
        <button key={color} type="button" className={`nt-swatch${value.toLowerCase() === color ? ' is-on' : ''}`} aria-label={`Colour ${color}`} aria-pressed={value.toLowerCase() === color} style={{ background: color }} onClick={() => onPick(color)} />
      ))}
      <label className={`nt-swatch is-custom${known ? '' : ' is-on'}`} style={{ background: known ? undefined : value }} title="Any colour">
        <span className="sr-only">Any colour</span>
        <input type="color" value={value || '#000000'} onChange={(e) => onPick(e.target.value)} />
      </label>
    </>
  );
}

function Widths({ widths, value, scale, onPick }: { widths: number[]; value: number; scale: number; onPick: (width: number) => void }) {
  return (
    <>
      {widths.map((width) => (
        <button key={width} type="button" className={`nt-width${value === width ? ' is-on' : ''}`} aria-label={`Width ${width}`} aria-pressed={value === width} onClick={() => onPick(width)}>
          <span style={{ width: `${Math.max(3, width * scale)}px`, height: `${Math.max(3, width * scale)}px` }} />
        </button>
      ))}
    </>
  );
}

export default function NotebookView({ notebook, startPage, returnTo, returnUrl, onExit, onOpen }: {
  notebook: string;
  startPage: string | null;
  /** Followed a link here from another notebook: the way back. */
  returnTo: Place | null;
  /** Returned from another page (e.g. ?from=/daily) in standalone/same-tab navigation. */
  returnUrl?: string | null;
  onExit: () => void;
  onOpen: (notebook: string, page: string | null, from: Place | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const engineRef = useRef<NoteCanvas | null>(null);
  const [doc] = useState(() => new NotebookDoc(notebook));
  const [engine, setEngine] = useState<NoteCanvas | null>(null);
  const [info, setInfo] = useState<Notebook | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [tools, setTools] = useState<Tools>(DEFAULT_TOOLS);
  const [settings, setSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [night, setNight] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [atEnd, setAtEnd] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [editing, setEditing] = useState<TextStyle | null>(null);
  /** The text bar's fill or border colours, opened in a row under it. */
  const [boxPicker, setBoxPicker] = useState(false);
  const [toast, setToast] = useState('');
  const [undoState, setUndoState] = useState({ undo: false, redo: false, paste: false });
  const [chrome, setChrome] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(true);
  const [sync, setSync] = useState<SyncState>('idle');
  const [recolor, setRecolor] = useState(false);
  const [connect, setConnect] = useState<ConnectRequest | null>(null);
  const [connectInk, setConnectInk] = useState<{ id: string; p: number[]; width: number }[]>([]);
  const [connectText, setConnectText] = useState('');
  /** Followed a link within this notebook: the page to go back to. */
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const [linksHere, setLinksHere] = useState<(PagePlace & { label: string })[]>([]);
  const followRef = useRef<(mark: MarkElement) => void>(() => {});
  const [, setDocTick] = useState(0);
  const pictureRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolsRef = useRef(tools);
  const { theme, toggleTheme } = useTheme();

  const say = useCallback((text: string, ms = 1400) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), ms);
  }, []);

  useWakeLock(phase === 'ready');

  const recorder = useRecorder(notebook, doc, say, () => doc.pages[pageIndex]?.id);
  const recorderRef = useRef(recorder);
  useEffect(() => { recorderRef.current = recorder; });

  // While a recording plays, the canvas lights up what was being written, and a tap on ink jumps there.
  const heard = recorder.playing;
  useEffect(() => {
    engine?.setPlayback(heard ? { startedAt: heard.record.startedAt, at: heard.at } : null);
  }, [engine, heard]);

  // Called after every stroke, so it only redraws the screen when the buttons really change.
  const refreshUndo = useCallback(() => {
    const next = { undo: doc.canUndo, redo: doc.canRedo, paste: noteClipboard.elements.length > 0 };
    setUndoState((held) => (held.undo === next.undo && held.redo === next.redo && held.paste === next.paste ? held : next));
  }, [doc]);

  const applyTools = useCallback((next: Tools) => {
    if (next.tool !== toolsRef.current.tool) previousTool.current = toolsRef.current.tool;
    toolsRef.current = next;
    setTools(next);
    engineRef.current?.setTools(next);
    try { localStorage.setItem(TOOLS_KEY, JSON.stringify(next)); } catch { /* It still applies for now. */ }
  }, []);

  const lastInk = useRef<ToolName>('pen');
  /** The tool before this one, for gestures that go to a tool and back. */
  const previousTool = useRef<ToolName>('pen');
  const gestureRef = useRef<(action: GestureAction) => void>(() => {});
  const chooseTool = useCallback((tool: ToolName) => {
    const current = toolsRef.current;
    if (tool === current.tool) {
      setOptionsOpen((open) => !open);
      return;
    }
    if (tool !== 'eraser') lastInk.current = tool;
    setOptionsOpen(true);
    applyTools({ ...current, tool });
  }, [applyTools]);

  // ── Opening the notebook ─────────────────────────────────────────────────────

  useEffect(() => {
    let live = true;
    // Always open on Pen rather than resuming a previous modal tool like Shapes/Eraser/Lasso.
    const savedTools: Tools = { ...loadStored(TOOLS_KEY, DEFAULT_TOOLS), tool: 'pen' };
    const savedSettings = loadSettings();
    lastInk.current = 'pen';
    previousTool.current = 'pen';
    toolsRef.current = savedTools;
    setTools(savedTools);
    setSettings(savedSettings);
    let savedNight = false;
    try { savedNight = localStorage.getItem(NIGHT_KEY) === 'yes'; } catch { /* Fine. */ }
    setNight(savedNight);
    try {
      if (navigator.maxTouchPoints > 1 && !localStorage.getItem(HINT_KEY)) {
        localStorage.setItem(HINT_KEY, 'seen');
        setTimeout(() => say('Pencil writes. One finger moves the page. Two-finger tap for the eraser, three-finger tap to undo.', 5500), 800);
      }
    } catch { /* No hint, then. */ }

    let canvas: NoteCanvas | null = null;
    let stopDoc = () => {};

    (async () => {
      const record = await getLibraryRecord(notebook);
      if (!live) return;
      if (record?.kind === 'notebook' && !record.deleted) setInfo(record as Notebook);
      await doc.load();
      if (!doc.pages.length) {
        // Just signed in on a new device, and not synced yet.
        await syncNow();
        await doc.load();
      }
      if (!live) return;
      if (!doc.pages.length || !hostRef.current) {
        setPhase('missing');
        return;
      }
      canvas = new NoteCanvas(hostRef.current, doc, savedTools, savedSettings, {
        onPage: setPageIndex,
        onSelection: setSelection,
        onZoom: setZoom,
        onEnd: setAtEnd,
        onTool: (tool) => {
          if (tool !== toolsRef.current.tool) {
            setOptionsOpen(false);
            applyTools({ ...toolsRef.current, tool: tool === 'pen' && lastInk.current !== 'eraser' ? lastInk.current : tool });
            say(tool === 'eraser' ? 'Eraser' : tool === 'pen' ? 'Pen' : TOOL_BUTTONS.find((b) => b.tool === tool)?.label.split(':')[0] ?? '');
          }
        },
        onGesture: (action) => gestureRef.current(action),
        onSay: say,
        onEditing: setEditing,
        onInkTap: (stroke: StrokeElement) => recorderRef.current.seekToStroke(stroke),
        onFollow: (mark) => followRef.current(mark),
        onUndoState: refreshUndo,
      });
      canvas.setNight(savedNight);
      canvas.setTopInset(barRef.current?.offsetHeight ?? 0);
      engineRef.current = canvas;
      setEngine(canvas);
      canvas.start();
      const place = startPage ? { page: startPage, fx: 0.5, fy: 0.5 } : await getKv<{ page: string; fx: number; fy: number }>(placeKey(notebook));
      if (live && place) canvas.restorePlace(place);
      if (startPage) canvas.goToPageId(startPage);
      setPhase('ready');
      setPageCount(doc.pages.length);
      // Only changes to the pages themselves show here. A stroke is the canvas's business, and
      // redrawing all of this after each one would hold up the next.
      stopDoc = doc.subscribe((page) => {
        if (page !== null) return;
        setPageCount(doc.pages.length);
        setDocTick((tick) => tick + 1);
      });
      void doc.ensure(doc.pages[0].id);
    })();

    const stopNews = watchNews((news) => {
      if (news.notebook !== notebook) return;
      void doc.reload(news.pages ?? []);
    });
    const stopSync = watchSync(setSync);
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      const place = engineRef.current?.place();
      if (place) void putKv(placeKey(notebook), place);
      void doc.touchLibrary();
    };
    document.addEventListener('visibilitychange', onHide);

    return () => {
      live = false;
      stopDoc();
      stopNews();
      stopSync();
      document.removeEventListener('visibilitychange', onHide);
      const place = canvas?.place();
      if (place) void putKv(placeKey(notebook), place);
      canvas?.destroy();
      engineRef.current = null;
      void doc.touchLibrary().then(() => doc.settled()).then(() => scheduleSync(200));
    };
    // Set up once for each notebook; everything else reaches the canvas through its methods.
  }, [notebook]);

  useEffect(() => { engine?.setNight(night); }, [engine, night, theme]);

  // Pages scroll clear of the toolbar, or right to the top with it hidden. Side to side, a page
  // can't scroll, so it also keeps clear of the tool options under the toolbar, whether or not
  // they're showing: a page that changed size with every tool would be worse.
  const paged = settings.direction === 'horizontal';
  useEffect(() => {
    if (!engine) return;
    const bar = barRef.current;
    if (!bar) { engine.setTopInset(0); return; }
    const inset = () => bar.offsetHeight + (paged ? OPTIONS_ROOM : 0);
    const observer = new ResizeObserver(() => engine.setTopInset(inset()));
    observer.observe(bar);
    engine.setTopInset(inset());
    return () => observer.disconnect();
  }, [engine, chrome, paged]);

  const applySettings = (next: EngineSettings) => {
    setSettings(next);
    engine?.setSettings(next);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* It still applies for now. */ }
  };

  // ── Things you can do ────────────────────────────────────────────────────────

  const here: PageRecord | undefined = doc.pages[pageIndex] ?? doc.pages[0];

  // The work log: the time goes beside a log line's first writing, in the same undo step
  // (lib/worklog/rows.ts), and a full page offers the day's next one.
  useEffect(() => {
    doc.extend = (steps) => {
      const [step] = steps;
      if (steps.length !== 1 || step.type !== 'element' || step.before || step.after?.kind !== 'stroke' || step.after.deleted) return [];
      const page = doc.pages.find((p) => p.id === step.page);
      if (!page || !isWorklogTemplate(page.template)) return [];
      const stamp = stampFor(page, doc.elementsOf(step.page), step.after);
      if (!stamp) return [];
      return [{ type: 'element', page: step.page, before: null, after: { ...stamp, id: newId(), kind: 'text', createdAt: step.after.createdAt, updatedAt: Date.now() } }];
    };
    return () => { doc.extend = null; };
  }, [doc]);
  const worklogVersion = here && isWorklogTemplate(here.template) && doc.isLoaded(here.id) ? doc.version(here.id) : -1;
  /** The number the day's next page would have, when this is the day's last page and it's full; else 0. */
  const worklogFull = useMemo(() => {
    if (!here || worklogVersion < 0) return 0;
    const day = dayOfPage(here);
    const ofDay = doc.pages.filter((page) => isWorklogTemplate(page.template) && dayOfPage(page) === day);
    if (ofDay[ofDay.length - 1]?.id !== here.id) return 0;
    const full = pageFull(here, doc.elementsOf(here.id));
    return full.log || full.todo ? ofDay.length + 1 : 0;
  }, [here?.id, worklogVersion, doc.pages.length]);
  // Today's daily and monthly to-dos (lib/worklog/repeats.ts) go onto its page once there is one.
  // It's sent up first, or the server would start a second page for the day.
  const worklogToday = !!info?.worklog && doc.pages.some((page) => isWorklogTemplate(page.template) && dayOfPage(page) === localToday());
  useEffect(() => {
    if (!worklogToday) return;
    void (async () => {
      await syncNow();
      const res = await fetch('/api/worklog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'due', date: localToday() }) });
      if (((await res.json()) as { put?: number }).put) scheduleSync(0);
    })().catch(() => { /* Offline or signed out: they go on when it's next opened. */ });
  }, [worklogToday]);
  /** Carry the page's day on over its next page. */
  const worklogNext = () => addPage({ template: 'worklog-more' });

  // A page's daily question is linked from its title. Pages from before then get that link
  // now; a question whose title has gone keeps a way back at the foot of the screen.
  const [untitled, setUntitled] = useState<string[]>([]);
  // Looked at after every change shown here, but only worked through when the page, its
  // questions or what's written on it have changed: what's on it can arrive after it opens.
  const titleChecked = useRef('');
  useEffect(() => {
    const page = here;
    const key = page?.questions?.length ? `${page.id}|${page.questions.map((link) => link.id).join(',')}|${doc.isLoaded(page.id) ? doc.version(page.id) : '-'}` : '';
    if (key === titleChecked.current) return;
    titleChecked.current = key;
    if (!page?.questions?.length) { setUntitled([]); return; }
    if (!doc.isLoaded(page.id)) {
      void doc.ensure(page.id).then(() => setDocTick((tick) => tick + 1));
      return;
    }
    const elements = doc.elementsOf(page.id);
    const marks = missingTitleLinks(page, elements);
    if (marks.length) doc.apply(marks.map((mark) => ({ type: 'element' as const, page: page.id, before: null, after: mark })), false);
    const linked = [...elements, ...marks];
    setUntitled(page.questions.filter((link) => !linked.some((element) => linksToQuestion(element, link.id))).map((link) => link.id));
  });
  const onDarkPaper = isDark(here?.paper ?? '#ffffff');

  // Black ink can't be seen on black paper. Arriving on a page where the pen wouldn't show
  // swaps it for its opposite, and only if it was plain black or white to begin with.
  useEffect(() => {
    const swap = (color: string) => (onDarkPaper ? (color === PEN_COLORS[0] ? '#ffffff' : color) : (color === '#ffffff' ? PEN_COLORS[0] : color));
    const now = toolsRef.current;
    const next = { ...now, penColor: swap(now.penColor), shapeColor: swap(now.shapeColor), text: { ...now.text, color: swap(now.text.color) } };
    if (next.penColor !== now.penColor || next.shapeColor !== now.shapeColor || next.text.color !== now.text.color) applyTools(next);
  }, [onDarkPaper, applyTools]);
  const bookmarked = !!here?.starred;

  /** What a gesture does, as chosen in Settings. */
  const runGesture = (action: GestureAction) => {
    const now = toolsRef.current.tool;
    if (action === 'undo') { engine?.undo(); say('Undo'); return; }
    if (action === 'redo') { engine?.redo(); say('Redo'); return; }
    if (action === 'fit') { engine?.fit(); return; }
    if (action === 'toolbar') { setChrome((on) => !on); return; }
    const pick = (tool: ToolName) => {
      if (tool === now) return;
      setOptionsOpen(false);
      applyTools({ ...toolsRef.current, tool });
      say(tool === 'pen' ? 'Pen' : TOOL_BUTTONS.find((b) => b.tool === tool)?.label.split(':')[0] ?? '');
    };
    if (action === 'previous') { pick(previousTool.current); return; }
    if (action === 'eraser') { pick(now === 'eraser' ? (lastInk.current === 'eraser' ? 'pen' : lastInk.current) : 'eraser'); return; }
    if (action !== 'none') pick(now === action ? previousTool.current : action);
  };
  useEffect(() => { gestureRef.current = runGesture; });

  const goTo = (place: Place) => {
    if (place.notebook !== notebook) { onOpen(place.notebook, place.page, { notebook, page: here?.id ?? '' }); return; }
    setCameFrom(here?.id ?? null);
    engine?.goToPageId(place.page);
  };

  // Following a link: to a page here, a page in another notebook, or out to the web.
  const follow = (mark: MarkElement) => {
    const target = mark.target;
    if (!target) return;
    if ('url' in target) {
      // Somewhere else on this site, like a daily question, opens here once the page is saved.
      if (new URL(target.url).origin === window.location.origin) { void doc.settled().then(() => window.location.assign(target.url)); return; }
      window.open(target.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (target.notebook === notebook) {
      const page = target.page ?? doc.pages[0]?.id;
      if (!page || !doc.pages.some((p) => p.id === page)) { say('That page isn’t there any more.', 2500); return; }
      setCameFrom(here?.id ?? null);
      engine?.goToPageId(page);
      return;
    }
    onOpen(target.notebook, target.page ?? null, { notebook, page: here?.id ?? '' });
  };
  useEffect(() => { followRef.current = follow; });

  const goBack = () => {
    if (cameFrom) {
      engine?.goToPageId(cameFrom);
      setCameFrom(null);
    } else if (returnTo) {
      onOpen(returnTo.notebook, returnTo.page, null);
    } else if (returnUrl) {
      void doc.settled().then(() => window.location.assign(returnUrl));
    }
  };

  const openConnect = (request: ConnectRequest) => {
    setConnectInk(request.mark ? [] : engine?.selectionInk() ?? []);
    setConnectText(request.mark ? '' : engine?.selectionText() ?? '');
    setConnect(request);
  };

  // Links from anywhere that come to this page.
  const herePage = here?.id;
  const firstPage = doc.pages[0]?.id;
  useEffect(() => {
    if (!herePage) return;
    let live = true;
    void linksTo(notebook, herePage, herePage === firstPage).then((links) => { if (live) setLinksHere(links); });
    return () => { live = false; };
  }, [notebook, herePage, firstPage, undoState]);

  const toggleBookmark = () => {
    const page = here;
    if (!page) return;
    const { starred: _starred, ...rest } = page;
    if (page.starred) doc.apply([{ type: 'book', before: page, after: { ...rest, updatedAt: Date.now() } }]);
    else doc.updatePage(page, { starred: true });
    say(page.starred ? 'Bookmark removed' : 'Bookmarked');
  };

  const addPage = (like: Partial<Pick<PageRecord, 'template' | 'paper' | 'w' | 'h'>> = {}) => {
    // In the work log a page added is today's day page, or (today has one) its next page, kept
    // with the day's other pages and headed with the day: lib/worklog/pages.ts.
    const log = info?.worklog ? nextWorklogPage(doc.pages, here, localToday(), like.template) : null;
    const made = log
      ? doc.addPage(log.after, { w: 612, h: 792, paper: '#ffffff', template: log.template, day: log.day, title: log.title })
      : doc.addPage(here?.id ?? null, like);
    if (log) {
      const { size, ...box } = headingBox(made);
      void doc.addText(made.id, { ...box, text: log.heading, size, color: '#1f2937', font: 'sans', bold: true });
    }
    setPanel(null);
    setTimeout(() => engine?.goToPageId(made.id), 0);
    say(`Page ${doc.pages.findIndex((p) => p.id === made.id) + 1} of ${doc.pages.length}`);
  };

  const insertPicture = async (file: Blob) => {
    try {
      const { blob, width, height } = await preparePicture(file);
      const id = newFileId();
      await keepNewFile(notebook, id, blob);
      engine?.insertImage(id, width, height);
    } catch (error) {
      say(error instanceof Error ? error.message : 'That picture wouldn’t open.', 3000);
    }
  };

  const pasteHere = () => {
    void engine?.paste((elements) => bringFilesAcross(elements, noteClipboard.notebook, notebook));
  };

  // Pictures pasted from anywhere else on the device.
  const pasteRef = useRef({ insertPicture, pasteHere });
  useEffect(() => { pasteRef.current = { insertPicture, pasteHere }; });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const image = [...(e.clipboardData?.files ?? [])].find((file) => file.type.startsWith('image/'));
      if (image) {
        e.preventDefault();
        void pasteRef.current.insertPicture(image);
      } else if (noteClipboard.elements.length) {
        e.preventDefault();
        pasteRef.current.pasteHere();
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const addPdf = async (file: File) => {
    const page = here;
    if (!page) return;
    say(`Adding ${file.name}…`, 8000);
    try {
      const index = doc.pages.findIndex((p) => p.id === page.id);
      const added = await addPdfToNotebook(notebook, file, { order: page.order, next: doc.pages[index + 1]?.order });
      await doc.load();
      await doc.reload([]);
      if (added[0]) engine?.goToPageId(added[0].id);
      say(`Added ${added.length} page${added.length === 1 ? '' : 's'}`);
    } catch {
      say('That PDF wouldn’t open.', 3000);
    }
  };

  const setText = (next: TextStyle) => {
    const before = editing ?? selection?.text ?? toolsRef.current.text;
    applyTools({ ...toolsRef.current, text: next });
    if (editing) {
      setEditing(next);
      engine?.setTextStyle(next);
    } else if (selection?.text) {
      // A text box picked with the Text tool takes what was just changed, as one step to undo.
      const changed = (Object.keys({ ...before, ...next }) as (keyof TextStyle)[]).filter((key) => before[key] !== next[key]);
      engine?.restyleSelectedText(next, changed);
    }
  };

  // Where the bar for what's selected sits: above it if there's room, otherwise below.
  const selectionStyle = useMemo(() => {
    if (!selection) return undefined;
    const middle = selection.rect.x + selection.rect.w / 2;
    // Clear of the turning handle, which stands above the top edge.
    const above = selection.rect.y - 96;
    const top = above >= 60 ? above : Math.min(selection.rect.y + selection.rect.h + 16, window.innerHeight - 120);
    return { left: `clamp(150px, ${middle}px, calc(100% - 150px))`, top: `${top}px` };
  }, [selection]);

  const canvasTool = tools.tool;
  const textStyle = editing ?? selection?.text ?? tools.text;
  const showBoxPicker = boxPicker && chrome && (editing || (optionsOpen && canvasTool === 'text'));
  const totalPages = pageCount;
  const title = info?.title ?? 'Notebook';

  return (
    <div className={`nt-book${chrome ? '' : ' is-focus'}`}>
      <div className="nt-host" ref={hostRef} />

      {phase === 'loading' && <div className="nt-status"><p>Opening…</p></div>}
      {phase === 'missing' && (
        <div className="nt-status">
          <p>This notebook isn’t on this device yet, and there’s no connection to fetch it.</p>
          <button type="button" className="nt-btn" onClick={onExit}>Back to your notes</button>
        </div>
      )}

      {toast && <div className="nt-toast" role="status">{toast}</div>}

      {chrome && (
        <header className="nt-bar" ref={barRef} role="toolbar" aria-label="Notebook tools">
          <div className="nt-bar-side">
            <button type="button" className="nt-back" aria-label="Back to your notes" onClick={onExit}><Icon name="chevron" className="is-flipped" /><span>Notes</span></button>
            <button type="button" className="nt-icon-btn" aria-label="Pages" onClick={() => setPanel('pages')}><Icon name="pages" /></button>
            <button type="button" className="nt-icon-btn" aria-label="Search this notebook" onClick={() => setPanel('search')}><Icon name="search" /></button>
            <button type="button" className={`nt-icon-btn${bookmarked ? ' is-marked' : ''}`} aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'} aria-pressed={bookmarked} onClick={toggleBookmark}><Icon name="bookmark" /></button>
          </div>
          <div className="nt-bar-tools">
            {TOOL_BUTTONS.map(({ tool, icon, label }) => (
              <button key={tool} type="button" className={`nt-icon-btn${canvasTool === tool ? ' is-on' : ''}`} aria-label={label} title={label} aria-pressed={canvasTool === tool} onClick={() => chooseTool(tool)}>
                <Icon name={icon} />
                {tool === 'pen' && <i className="nt-tool-dot" style={{ background: tools.penColor }} />}
                {tool === 'marker' && <i className="nt-tool-dot" style={{ background: tools.markerColor }} />}
              </button>
            ))}
            <span className="nt-bar-gap" />
            <button type="button" className="nt-icon-btn" aria-label="Add a picture" title="Add a picture" onClick={() => pictureRef.current?.click()}><Icon name="image" /></button>
            <button type="button" className={`nt-icon-btn${recorder.recording ? ' is-recording' : ''}`} aria-label={recorder.recording ? 'Stop recording' : 'Record sound'} title="Record sound while you write" onClick={() => (recorder.recording ? void recorder.stop() : setPanel('recordings'))}><Icon name={recorder.recording ? 'stop' : 'mic'} /></button>
          </div>
          <div className="nt-bar-side is-end">
            <button type="button" className="nt-icon-btn" aria-label="Undo" disabled={!undoState.undo} onClick={() => engine?.undo()}><Icon name="undo" /></button>
            <button type="button" className="nt-icon-btn" aria-label="Redo" disabled={!undoState.redo} onClick={() => engine?.redo()}><Icon name="redo" /></button>
            <button type="button" className="nt-icon-btn" aria-label="Add a page" onClick={() => setPanel('add-page')}><Icon name="plus" /></button>
            <button type="button" className="nt-icon-btn" aria-label="Export and share" onClick={() => setPanel('export')}><Icon name="share" /></button>
            <button type="button" className="nt-icon-btn" aria-label="Settings" onClick={() => setPanel('settings')}><Icon name="sliders" /></button>
          </div>
        </header>
      )}

      {chrome && optionsOpen && (canvasTool !== 'hand' && canvasTool !== 'lasso') && !editing && (
        <div className="nt-options" role="toolbar" aria-label="Tool settings">
          {canvasTool === 'pen' && (
            <>
              <div className="nt-tabs is-small">
                {([['ball', 'Ball'], ['fountain', 'Fountain'], ['brush', 'Brush']] as const).map(([style, label]) => (
                  <button key={style} type="button" className={tools.penStyle === style ? 'is-on' : ''} aria-pressed={tools.penStyle === style} onClick={() => applyTools({ ...tools, penStyle: style })}>{label}</button>
                ))}
              </div>
              <span className="nt-bar-gap" />
              <Widths widths={PEN_WIDTHS} value={tools.penWidth} scale={3} onPick={(penWidth) => applyTools({ ...tools, penWidth })} />
              <span className="nt-bar-gap" />
              <Swatches colors={PEN_COLORS} value={tools.penColor} onPick={(penColor) => applyTools({ ...tools, penColor })} />
            </>
          )}
          {canvasTool === 'marker' && (
            <>
              <Widths widths={MARKER_WIDTHS} value={tools.markerWidth} scale={0.8} onPick={(markerWidth) => applyTools({ ...tools, markerWidth })} />
              <span className="nt-bar-gap" />
              <Swatches colors={MARKER_COLORS} value={tools.markerColor} onPick={(markerColor) => applyTools({ ...tools, markerColor })} />
            </>
          )}
          {canvasTool === 'eraser' && (
            <>
              <div className="nt-tabs is-small">
                {([['partial', 'Rub out'], ['stroke', 'Whole stroke'], ['marker', 'Highlighter only']] as const).map(([mode, label]) => (
                  <button key={mode} type="button" className={tools.eraserMode === mode ? 'is-on' : ''} aria-pressed={tools.eraserMode === mode} onClick={() => applyTools({ ...tools, eraserMode: mode })}>{label}</button>
                ))}
              </div>
              <span className="nt-bar-gap" />
              <Widths widths={ERASER_WIDTHS} value={tools.eraserWidth} scale={0.9} onPick={(eraserWidth) => applyTools({ ...tools, eraserWidth })} />
            </>
          )}
          {canvasTool === 'shape' && (
            <>
              <div className="nt-tabs is-small">
                {SHAPE_KINDS.map(({ kind, label }) => (
                  <button key={kind} type="button" className={tools.shapeKind === kind ? 'is-on' : ''} aria-pressed={tools.shapeKind === kind} onClick={() => applyTools({ ...tools, shapeKind: kind })}>{label}</button>
                ))}
              </div>
              <span className="nt-bar-gap" />
              <Widths widths={SHAPE_WIDTHS} value={tools.shapeWidth} scale={3} onPick={(shapeWidth) => applyTools({ ...tools, shapeWidth })} />
              <span className="nt-bar-gap" />
              <Swatches colors={PEN_COLORS} value={tools.shapeColor} onPick={(shapeColor) => applyTools({ ...tools, shapeColor })} />
            </>
          )}
          {canvasTool === 'tape' && (
            <>
              <Widths widths={TAPE_WIDTHS} value={tools.tapeWidth} scale={0.6} onPick={(tapeWidth) => applyTools({ ...tools, tapeWidth })} />
              <span className="nt-bar-gap" />
              <Swatches colors={TAPE_COLORS} value={tools.tapeColor} onPick={(tapeColor) => applyTools({ ...tools, tapeColor })} />
              <span className="nt-options-note">Cover an answer, then tap it to peek.</span>
            </>
          )}
          {canvasTool === 'text' && <TextOptions style={textStyle} onChange={setText} boxOpen={boxPicker} onBox={() => setBoxPicker((open) => !open)} />}
        </div>
      )}

      {chrome && editing && (
        <div className="nt-options" role="toolbar" aria-label="Text style" onPointerDown={(e) => { if (keepsTextFocus(e.target as Element)) e.preventDefault(); }}>
          <TextOptions style={textStyle} onChange={setText} boxOpen={boxPicker} onBox={() => setBoxPicker((open) => !open)} />
          <button type="button" className="nt-btn is-small is-primary nt-options-done" onClick={() => engine?.finishEditing()}>Done</button>
        </div>
      )}

      {showBoxPicker && (
        <div className="nt-options is-sub" role="toolbar" aria-label="Box fill and border" onPointerDown={(e) => { if (editing && keepsTextFocus(e.target as Element)) e.preventDefault(); }}>
          <BoxPicker style={textStyle} onChange={setText} />
        </div>
      )}

      {selection && selection.count > 0 && (
        <div className="nt-selection" style={selectionStyle} role="toolbar" aria-label="Selection" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Cut" title="Cut" onClick={() => { engine?.cutSelection(); refreshUndo(); }}><Icon name="scissors" /></button>
          <button type="button" aria-label="Copy" title="Copy" onClick={() => { engine?.copySelection(); refreshUndo(); }}><Icon name="copy" /></button>
          <button type="button" aria-label="Duplicate" title="Duplicate" onClick={() => engine?.duplicateSelection()}><Icon name="pages" /></button>
          {selection.hasStroke && <button type="button" aria-label="Turn into typed text" title="Turn into typed text" onClick={() => openConnect({ role: 'text' })}><Glyph name="to-text" /></button>}
          {(selection.hasStroke || selection.hasText) && (
            <>
              <button type="button" aria-label="Make a link" title="Make a link" onClick={() => openConnect({ role: 'link' })}><Icon name="link" /></button>
              <button type="button" aria-label="Make a heading" title="Make a heading" onClick={() => openConnect({ role: 'heading' })}><Glyph name="heading" /></button>
              <button type="button" aria-label="Make a keyword" title="Make a keyword" onClick={() => openConnect({ role: 'keyword' })}><Glyph name="tag" /></button>
            </>
          )}
          {selection.mark && (
            <button type="button" aria-label={`Change ${selection.mark.role}`} title={`Change ${selection.mark.role}`} onClick={() => openConnect({ role: selection.mark!.role, mark: selection.mark! })}><Icon name="pencil" /></button>
          )}
          {selection.count === 1 && selection.hasText && <button type="button" aria-label="Edit text" title="Edit text" onClick={() => engine?.editSelectedText()}><Icon name="text" /></button>}
          {selection.hasImage && <button type="button" aria-label="Bring to front" title="Bring to front" onClick={() => engine?.bringForward()}><Icon name="layers" /></button>}
          {(selection.hasStroke || selection.hasText) && <button type="button" aria-label="Change colour" title="Change colour" aria-expanded={recolor} onClick={() => setRecolor((open) => !open)}><span className="nt-recolor-dot" /></button>}
          <button type="button" className="is-danger" aria-label="Delete" title="Delete" onClick={() => engine?.deleteSelection()}><Icon name="trash" /></button>
          {recolor && (
            <div className="nt-selection-colors">
              <Swatches colors={PEN_COLORS} value="#000001" onPick={(color) => { engine?.recolorSelection(color); setRecolor(false); }} />
            </div>
          )}
        </div>
      )}

      {phase === 'ready' && atEnd && !selection && (
        <button type="button" className="nt-add-end" onClick={() => addPage()}><Icon name="plus" /> New page</button>
      )}

      {phase === 'ready' && (
        <div className="nt-corner">
          {(cameFrom || returnTo || returnUrl) && (
            <button type="button" className="nt-chip is-back" onClick={goBack}>← Back</button>
          )}
          {linksHere.length > 0 && (
            <button type="button" className="nt-chip" onClick={() => setPanel('links-here')} aria-label={`${linksHere.length} link${linksHere.length === 1 ? '' : 's'} to this page`}><Icon name="link" /> {linksHere.length}</button>
          )}
          {zoom !== 100 && <button type="button" className="nt-chip" onClick={() => engine?.fit()} aria-label="Fit the page to the window">{zoom}%</button>}
          {sync === 'offline' && <span className="nt-chip is-quiet" title="Saved here. It’ll go up when there’s a connection."><Icon name="offline" /></span>}
          {undoState.paste && !selection && <button type="button" className="nt-chip" onClick={pasteHere}><Icon name="paste" /> Paste</button>}
          {here?.questions?.filter((link) => untitled.includes(link.id)).map((link) => (
            <a key={link.id} className="nt-chip is-question" href={questionHref(link)} target="_blank" rel="noopener" title="Open the daily question"><Icon name="tests" /> {link.title}</a>
          ))}
          {here && isWorklogTemplate(here.template) && worklogFull > 0 && (
            <button type="button" className="nt-chip is-back" onClick={() => worklogNext()} title="This page is full: carry the day on over a new page">
              <Icon name="plus" /> Page {worklogFull}
            </button>
          )}
          {here && isWorklogTemplate(here.template) && (
            <button type="button" className="nt-chip" onClick={() => setPanel('worklog')} title="This day’s to-dos and log, read as text"><Icon name="list" /> Log</button>
          )}
          <button type="button" className="nt-chip" onClick={() => setPanel('pages')} aria-label={`Page ${pageIndex + 1} of ${totalPages}. Open pages.`}>{pageIndex + 1} / {totalPages}</button>
          <button type="button" className="nt-chip" aria-label={chrome ? 'Hide the toolbar' : 'Show the toolbar'} aria-pressed={!chrome} onClick={() => setChrome((on) => !on)}><Icon name={chrome ? 'expand' : 'shrink'} /></button>
        </div>
      )}

      <RecordingBar recorder={recorder} onOpen={() => setPanel('recordings')} />

      {connect && (
        <div className="nt-sheet-wrap is-center" onClick={() => setConnect(null)}>
          <ConnectDialog
            request={connect}
            ink={connectInk}
            text={connectText}
            notebook={notebook}
            onCancel={() => setConnect(null)}
            onConvert={(text) => { engine?.convertSelectionToText(text); setConnect(null); }}
            onSave={(label, extra) => {
              if (connect.mark) engine?.updateMark(connect.mark, { label, ...extra });
              else engine?.markSelection(connect.role as MarkRole, label, extra);
              setConnect(null);
              say(connect.role === 'link' ? 'Linked. Tap it to follow.' : connect.role === 'heading' ? 'Heading added to the outline' : 'Keyword added');
            }}
          />
        </div>
      )}

      <input ref={pictureRef} type="file" hidden accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) void insertPicture(file); e.target.value = ''; }} />
      <input ref={pdfRef} type="file" hidden accept="application/pdf,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) void addPdf(file); e.target.value = ''; }} />

      {panel && (
        <div className="nt-sheet-wrap" onClick={() => setPanel(null)}>
          <aside className={`nt-sheet${panel === 'pages' ? ' is-left' : ''}`} onClick={(e) => e.stopPropagation()} aria-label="Panel">
            {panel === 'pages' && (
              <PagesPanel
                doc={doc}
                notebook={notebook}
                current={here?.id ?? ''}
                onGo={(page, box) => { setPanel(null); engine?.goToPageId(page); if (box) engine?.flash(page, box); }}
                onClose={() => setPanel(null)}
                onSay={say}
              />
            )}
            {panel === 'search' && <SearchPanel notebook={notebook} title={title} onGo={(page, box) => { setPanel(null); engine?.goToPageId(page); if (box) engine?.flash(page, box); }} onClose={() => setPanel(null)} />}
            {panel === 'links-here' && (
              <>
                <div className="nt-sheet-head"><strong>Links to this page</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={() => setPanel(null)}><Icon name="x" /></button></div>
                <div className="nt-sheet-body">
                  {linksHere.map((link, i) => (
                    <button type="button" key={`${link.page}/${i}`} className="nt-result" onClick={() => { setPanel(null); goTo({ notebook: link.notebook, page: link.page }); }}>
                      <strong>{link.label || 'A link'}</strong>
                      <small>{link.notebook === notebook ? 'This notebook' : link.title} · page {link.pageNumber}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === 'worklog' && here && (
              <>
                <div className="nt-sheet-head"><strong>Work log</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={() => setPanel(null)}><Icon name="x" /></button></div>
                <div className="nt-sheet-body nt-worklog"><WorkLogDay date={dayOfPage(here)} compact beforeLoad={syncNow} onChanged={() => scheduleSync(0)} onPage={(page) => { setPanel(null); engine?.goToPageId(page); }} onMorePage={worklogNext} /></div>
              </>
            )}
            {panel === 'export' && <ExportPanel doc={doc} notebook={notebook} title={title} current={here} onClose={() => setPanel(null)} />}
            {panel === 'recordings' && (
              <RecordingsPanel
                doc={doc}
                notebook={notebook}
                title={title}
                recorder={recorder}
                currentPage={here?.id}
                onGoToPage={(page) => { setPanel(null); engine?.goToPageId(page); }}
                onClose={() => setPanel(null)}
              />
            )}
            {panel === 'add-page' && (
              <AddPagePanel
                current={here}
                onAdd={addPage}
                onPdf={() => pdfRef.current?.click()}
                onClose={() => setPanel(null)}
              />
            )}
            {panel === 'settings' && (
              <>
                <div className="nt-sheet-head"><strong>Settings</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={() => setPanel(null)}><Icon name="x" /></button></div>
                <div className="nt-sheet-body">
                  <div className="nt-label">Pages scroll</div>
                  <div className="nt-tabs is-wide">
                    {([['vertical', 'Up and down'], ['horizontal', 'Side to side']] as const).map(([value, label]) => (
                      <button key={value} type="button" className={settings.direction === value ? 'is-on' : ''} aria-pressed={settings.direction === value} onClick={() => applySettings({ ...settings, direction: value })}>{label}</button>
                    ))}
                  </div>
                  <div className="nt-label">Fingers</div>
                  <div className="nt-tabs is-wide">
                    {([['auto', 'Write until a pencil is used'], ['on', 'Always write'], ['off', 'Never write']] as const).map(([value, label]) => (
                      <button key={value} type="button" className={settings.fingerDraws === value ? 'is-on' : ''} aria-pressed={settings.fingerDraws === value} onClick={() => applySettings({ ...settings, fingerDraws: value })}>{label}</button>
                    ))}
                  </div>
                  <div className="nt-label">Gestures</div>
                  <div className="nt-gesture-picks">
                    {GESTURES.map((name) => (
                      <label key={name}>
                        <span>{GESTURE_LABELS[name]}</span>
                        <select className="nt-select is-small" value={settings.gestures[name]} onChange={(e) => applySettings({ ...settings, gestures: { ...settings.gestures, [name]: e.target.value as GestureAction } })}>
                          {GESTURE_ACTIONS.map((action) => <option key={action} value={action}>{ACTION_LABELS[action]}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                  <p className="nt-hint">“And back” means the gesture goes to that tool, and doing it again goes back to the one you had. Holding a finger still only works when fingers don’t write.</p>
                  <label className="nt-check">
                    <input type="checkbox" checked={settings.snapShapes} onChange={(e) => applySettings({ ...settings, snapShapes: e.target.checked })} />
                    <span><strong>Hold to straighten</strong>Hold the pencil still at the end of a stroke, and it snaps to a straight line, circle, box or triangle.</span>
                  </label>
                  <label className="nt-check">
                    <input type="checkbox" checked={settings.swipeNewPage} onChange={(e) => applySettings({ ...settings, swipeNewPage: e.target.checked })} />
                    <span><strong>Swipe for a new page</strong>Swiping or pulling past the last page adds a new one. Off, the last page just springs back, and new pages come from the + button.</span>
                  </label>
                  <label className="nt-check">
                    <input type="checkbox" checked={night} onChange={(e) => { setNight(e.target.checked); try { localStorage.setItem(NIGHT_KEY, e.target.checked ? 'yes' : 'no'); } catch { /* For now, then. */ } }} />
                    <span><strong>Night view</strong>Shows every page in reverse, for reading in the dark. Only how it looks here: what’s saved and exported stays as it is.</span>
                  </label>
                  <label className="nt-check">
                    <input type="checkbox" checked={theme === 'light'} onChange={toggleTheme} />
                    <span><strong>Light toolbar</strong>The app’s bars and panels in the light theme.</span>
                  </label>
                  <ReadingStatus />
                  <PencilCheck engine={engine} />
                  <div className="nt-label">Keyboard</div>
                  <ul className="nt-gestures nt-keys">
                    {Object.entries(KEY_TOOLS).map(([key, tool]) => (
                      <li key={key}><strong><kbd>{key.toUpperCase()}</kbd> {TOOL_BUTTONS.find((b) => b.tool === tool)?.label.split(':')[0]}</strong></li>
                    ))}
                    <li><strong><kbd>Ctrl</kbd> <kbd>Z</kbd> / <kbd>Ctrl</kbd> <kbd>Y</kbd></strong><span>Undo, redo.</span></li>
                    <li><strong><kbd>Ctrl</kbd> <kbd>C</kbd> <kbd>X</kbd> <kbd>D</kbd></strong><span>Copy, cut or duplicate what’s selected. <kbd>Delete</kbd> removes it.</span></li>
                    <li><strong><kbd>Esc</kbd></strong><span>Lets go of what’s selected, or finishes typing.</span></li>
                    <li><strong><kbd>←</kbd> <kbd>→</kbd> <kbd>Page Up</kbd> <kbd>Page Down</kbd></strong><span>Previous and next page. <kbd>↑</kbd> <kbd>↓</kbd> and <kbd>Space</kbd> scroll.</span></li>
                  </ul>
                  <div className="nt-label">Quick gestures</div>
                  <ul className="nt-gestures">
                    <li><strong>Apple Pencil</strong><span>Always writes. Your palm can rest on the screen.</span></li>
                    <li><strong>One finger</strong><span>Moves the page, once a pencil has been used here.</span></li>
                    <li><strong>Two fingers</strong><span>Pinch to zoom, or drag to move. Double-tap to zoom in and back out.</span></li>
                    {GESTURES.filter((name) => settings.gestures[name] !== 'none').map((name) => (
                      <li key={name}><strong>{GESTURE_LABELS[name]}</strong><span>{ACTION_LABELS[settings.gestures[name]]}.</span></li>
                    ))}
                    <li><strong>Hold at the end of a stroke</strong><span>Straightens it.</span></li>
                  </ul>
                  <FeedbackLink className="nt-btn nt-feedback" onOpen={() => setPanel(null)} />
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

type FramePart = 'fill' | 'border';
const FRAME_LABELS: Record<FramePart, string> = { fill: 'Fill', border: 'Border' };

/** The text bar's button for a box's fill and border: a little box that looks like it. */
function BoxButton({ style, open, onClick }: { style: TextStyle; open: boolean; onClick: () => void }) {
  const label = `Box: fill ${style.fill ?? 'none'}, border ${style.border ?? 'none'}`;
  return (
    <button type="button" className={`nt-icon-btn is-small nt-frame-btn${open ? ' is-on' : ''}`} aria-label={label} title="Box fill and border" aria-expanded={open} onClick={onClick}>
      <span className={`nt-frame-chip${style.fill || style.border ? '' : ' is-none'}`} style={{ ...(style.fill ? { background: style.fill } : {}), ...(style.border ? { borderColor: style.border } : {}) }}>A</span>
    </button>
  );
}

/** None, or one of the colours, for a text box's fill and for its border: a row each. */
function BoxPicker({ style, onChange }: { style: TextStyle; onChange: (style: TextStyle) => void }) {
  return (
    <>
      {(['fill', 'border'] as const).map((part) => {
        const value = style[part] ?? '';
        return (
          <div key={part} className="nt-frame-row" role="group" aria-label={FRAME_LABELS[part]}>
            <span className="nt-options-note is-label">{FRAME_LABELS[part]}</span>
            <button type="button" className={`nt-swatch is-none${value ? '' : ' is-on'}`} aria-label={`No ${part}`} title={`No ${part}`} aria-pressed={!value} onClick={() => onChange({ ...style, [part]: undefined })} />
            <Swatches colors={part === 'fill' ? TEXT_FILLS : PEN_COLORS} value={value} onPick={(color) => onChange({ ...style, [part]: color })} />
          </div>
        );
      })}
    </>
  );
}

function TextOptions({ style, onChange, boxOpen, onBox }: { style: TextStyle; onChange: (style: TextStyle) => void; boxOpen: boolean; onBox: () => void }) {
  const FONT_LABELS: Record<TextFont, string> = { sans: 'Sans', serif: 'Serif', mono: 'Mono', hand: 'Hand' };
  return (
    <>
      <select className="nt-select is-small" aria-label="Font" value={style.font} onChange={(e) => onChange({ ...style, font: e.target.value as TextFont })}>
        {TEXT_FONTS.map((font) => <option key={font} value={font}>{FONT_LABELS[font]}</option>)}
      </select>
      <select className="nt-select is-small" aria-label="Size" value={style.size} onChange={(e) => onChange({ ...style, size: Number(e.target.value) })}>
        {[...new Set([...TEXT_SIZES, style.size])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{Math.round(size)}</option>)}
      </select>
      <button type="button" className={`nt-icon-btn is-small${style.bold ? ' is-on' : ''}`} aria-label="Bold" aria-pressed={style.bold} onClick={() => onChange({ ...style, bold: !style.bold })}><b>B</b></button>
      <button type="button" className={`nt-icon-btn is-small${style.italic ? ' is-on' : ''}`} aria-label="Italic" aria-pressed={style.italic} onClick={() => onChange({ ...style, italic: !style.italic })}><i>I</i></button>
      <button
        type="button"
        className={`nt-icon-btn is-small nt-md-btn${style.md ? ' is-on' : ''}`}
        aria-label="Markdown"
        title="Markdown: type # to ###### for headings, - for lists, - [ ] for tasks, **bold**, `code`, and \ before a character to show it as typed (\#). It shows formatted once you finish typing."
        aria-pressed={!!style.md}
        onClick={() => onChange({ ...style, md: !style.md })}
      >
        M↓
      </button>
      <div className="nt-tabs is-small">
        {([['left', 'Left'], ['center', 'Middle'], ['right', 'Right']] as const).map(([align, label]) => (
          <button key={align} type="button" className={style.align === align ? 'is-on' : ''} aria-pressed={style.align === align} onClick={() => onChange({ ...style, align })}>{label}</button>
        ))}
      </div>
      <span className="nt-bar-gap" />
      <Swatches colors={PEN_COLORS} value={style.color} onPick={(color) => onChange({ ...style, color })} />
      <BoxButton style={style} open={boxOpen} onClick={onBox} />
    </>
  );
}

/** Whether the server can read handwriting, and what to know about it. */
/**
 * How the pencil and the screen did on the last few strokes, measured on this device. A browser
 * can't be timed from outside, so this is how a slow pencil on a real iPad can be looked into.
 */
function PencilCheck({ engine }: { engine: NoteCanvas | null }) {
  const [copied, setCopied] = useState(false);
  const strokes = engine?.pencilCheck() ?? [];
  if (!strokes.length) {
    return (
      <>
        <div className="nt-label">Pencil check</div>
        <p className="nt-hint">Write a few lines, then come back here to see how quickly the pencil and the screen kept up.</p>
      </>
    );
  }
  const timed = strokes.filter((s) => s.ms > 80);
  const rate = (count: (s: typeof strokes[number]) => number) => {
    const rates = timed.map((s) => (count(s) * 1000) / s.ms).sort((a, b) => a - b);
    return rates.length ? Math.round(rates[Math.floor(rates.length / 2)]) : 0;
  };
  const rows: [string, string][] = [
    ['Pencil points a second', String(rate((s) => s.points))],
    ['Updates a second', String(rate((s) => s.events))],
    ['Extra points between updates', strokes.some((s) => s.coalesced) ? 'yes' : 'no'],
    ['Screen redraws a second', String(rate((s) => s.paints))],
    ['Longest wait for the pencil', `${Math.max(...strokes.map((s) => s.slowestGap))} ms`],
    ['Longest frame while writing', `${Math.max(...strokes.map((s) => s.slowestFrame))} ms`],
    ['Frames over 24 ms', String(strokes.reduce((total, s) => total + (s.longFrames ?? 0), 0))],
    ['…because no pencil update came', String(strokes.reduce((total, s) => total + (s.quietFrames ?? 0), 0))],
    ['Longest a pencil update waited for the app', `${Math.max(...strokes.map((s) => s.inputDelay ?? 0))} ms`],
    ['Drawing the ink, slowest frame', `${Math.max(...strokes.map((s) => s.drawMs ?? 0))} ms`],
    ['Saving a finished stroke', `${Math.max(...strokes.map((s) => s.commitMs))} ms`],
  ];
  const report = [`Pencil check (${strokes.length} strokes, ${navigator.userAgent})`, ...rows.map(([label, value]) => `${label}: ${value}`)].join('\n');
  return (
    <>
      <div className="nt-label">Pencil check</div>
      <dl className="nt-pencil-check">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <p className="nt-hint">From your last {strokes.length} strokes. Safari redraws a page about 60 times a second, so a frame over 24 ms is one it missed, which shows as a stutter.</p>
      <button type="button" className="nt-btn is-small nt-gap" onClick={() => { void navigator.clipboard?.writeText(report).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy these numbers'}</button>
    </>
  );
}

function ReadingStatus() {
  const [status, setStatus] = useState<{ state: string; problem: string } | null>(null);
  useEffect(() => {
    void fetch('/api/notes/read').then((res) => res.json()).then((body) => { if (body.success) setStatus(body); }).catch(() => {});
  }, []);
  const words: Record<string, string> = {
    ready: 'Ready. Pages are read about a minute after you stop writing on them.',
    idle: 'Ready. Pages are read about a minute after you stop writing on them.',
    downloading: 'Getting the handwriting model onto the server (63 MB, once).',
    unavailable: `Not available right now${status?.problem ? `: ${status.problem}` : '.'} It tries again in a few minutes.`,
  };
  return (
    <>
      <div className="nt-label">Reading handwriting</div>
      <p className="nt-hint">{status ? words[status.state] ?? words.idle : 'Needs a connection to check.'} Search finds what it reads, near misses included. It reads neat writing best.</p>
    </>
  );
}

const WHERE: Record<SearchHit['where'], string> = { title: '', page: ' · page title', text: '', pdf: ' · in the PDF', ink: ' · handwriting', mark: ' · link, heading or keyword', tag: ' · tag', question: ' · daily question' };

function SearchPanel({ notebook, title, onGo, onClose }: { notebook: string; title: string; onGo: (page: string, box?: SearchHit['box']) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  useEffect(() => {
    if (!query.trim()) { setHits(null); return; }
    let live = true;
    const timer = setTimeout(() => {
      void searchNotebook(notebook, title, query).then((found) => { if (live) setHits(found); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [query, notebook, title]);
  return (
    <>
      <div className="nt-sheet-head"><strong>Search this notebook</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
      <div className="nt-sheet-body">
        <input className="nt-input" type="search" autoFocus placeholder="Page titles, typed text, PDFs" aria-label="Search this notebook" value={query} onChange={(e) => setQuery(e.target.value)} />
        {hits && !hits.length && <p className="nt-empty">Nothing found. Handwriting can’t be searched, but page titles can, and you can give a page one in the Pages panel.</p>}
        {hits?.map((hit, i) => (
          <button type="button" key={`${hit.page}/${i}`} className="nt-result" onClick={() => hit.page && onGo(hit.page, hit.box)}>
            <small>Page {hit.pageNumber}{WHERE[hit.where]}</small>
            <span>{hit.snippet}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function AddPagePanel({ current, onAdd, onPdf, onClose }: { current: PageRecord | undefined; onAdd: (like: Partial<Pick<PageRecord, 'template' | 'paper' | 'w' | 'h'>>) => void; onPdf: () => void; onClose: () => void }) {
  const [paper, setPaper] = useState(current?.pdf ? '#ffffff' : current?.paper ?? '#ffffff');
  const w = current?.w ?? 612;
  const h = current?.h ?? 792;
  return (
    <>
      <div className="nt-sheet-head"><strong>Add a page</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
      <div className="nt-sheet-body">
        <p className="nt-hint">It goes after the page you’re on.</p>
        <div className="nt-row is-wrap">
          <button type="button" className="nt-btn is-primary" onClick={() => onAdd({})}><Icon name="plus" /> Same as this one</button>
          <button type="button" className="nt-btn" onClick={() => { onClose(); onPdf(); }}><Icon name="file" /> From a PDF</button>
        </div>
        <div className="nt-label">Paper colour</div>
        <PaperSwatches value={paper} onPick={setPaper} />
        <div className="nt-label">Or pick the paper</div>
        <TemplateGrid value={null} paper={paper} w={w} h={h} onPick={(template) => onAdd({ template, paper })} />
      </div>
    </>
  );
}

function ExportPanel({ doc, notebook, title, current, onClose }: { doc: NotebookDoc; notebook: string; title: string; current: PageRecord | undefined; onClose: () => void }) {
  const [range, setRange] = useState<'all' | 'this' | 'marked' | 'custom'>('all');
  const [custom, setCustom] = useState('');
  const [templates, setTemplates] = useState(true);
  const [state, setState] = useState<{ busy?: string; error?: string; ready?: { blob: Blob; name: string } }>({});
  const bookmarks = doc.pages.filter((page) => page.starred).length;

  const chosen = () => {
    if (range === 'this') return current ? [current] : [];
    if (range === 'marked') return doc.pages.filter((page) => page.starred);
    if (range === 'custom') return parsePageRange(custom, doc.pages.length).map((n) => doc.pages[n - 1]);
    return doc.pages;
  };

  const run = async (kind: 'pdf' | 'png') => {
    const pages = chosen();
    if (!pages.length) {
      setState({ error: 'Which pages? Try something like 1-3, 7.' });
      return;
    }
    await doc.settled();
    try {
      if (kind === 'png') {
        setState({ busy: 'Making a picture…' });
        const blob = await exportPng(notebook, pages[0]);
        setState({ ready: { blob, name: `${safeFileName(title)} page ${doc.pages.indexOf(pages[0]) + 1}.png` } });
      } else {
        setState({ busy: `Making a PDF: 0 of ${pages.length}` });
        const blob = await exportPdf(notebook, title, pages, { templates }, (done) => setState({ busy: `Making a PDF: ${done} of ${pages.length}` }));
        setState({ ready: { blob, name: `${safeFileName(title)}.pdf` } });
      }
    } catch (error) {
      setState({ error: error instanceof Error ? error.message : 'That didn’t work.' });
    }
  };

  return (
    <>
      <div className="nt-sheet-head"><strong>Export and share</strong><span className="nt-grow" /><button type="button" className="nt-icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
      <div className="nt-sheet-body">
        <div className="nt-label">Which pages</div>
        <div className="nt-tabs is-wide">
          <button type="button" className={range === 'all' ? 'is-on' : ''} onClick={() => setRange('all')}>All {doc.pages.length}</button>
          <button type="button" className={range === 'this' ? 'is-on' : ''} onClick={() => setRange('this')}>This one</button>
          <button type="button" className={range === 'marked' ? 'is-on' : ''} disabled={!bookmarks} onClick={() => setRange('marked')}>Bookmarked</button>
          <button type="button" className={range === 'custom' ? 'is-on' : ''} onClick={() => setRange('custom')}>Choose</button>
        </div>
        {range === 'custom' && <input className="nt-input nt-gap" placeholder="1-3, 7" aria-label="Page numbers" value={custom} onChange={(e) => setCustom(e.target.value)} />}
        <label className="nt-check">
          <input type="checkbox" checked={templates} onChange={(e) => setTemplates(e.target.checked)} />
          <span><strong>Include the paper’s lines</strong>Leave this off for just your writing on a plain page.</span>
        </label>
        <div className="nt-row is-wrap nt-gap">
          <button type="button" className="nt-btn is-primary" disabled={!!state.busy} onClick={() => void run('pdf')}>Make a PDF</button>
          <button type="button" className="nt-btn" disabled={!!state.busy} onClick={() => void run('png')}>First page as a picture</button>
        </div>
        {state.busy && <p className="nt-hint">{state.busy}</p>}
        {state.error && <p className="nt-hint is-error">{state.error}</p>}
        {state.ready && (
          <div className="nt-banner nt-gap">
            <p>{state.ready.name} is ready.</p>
            {/* A separate tap, because an iPad only opens the share sheet straight from one. */}
            <button type="button" className="nt-btn is-primary" onClick={() => void shareOrSave(state.ready!.blob, state.ready!.name)}><Icon name="share" /> Share or save</button>
          </div>
        )}
      </div>
    </>
  );
}

