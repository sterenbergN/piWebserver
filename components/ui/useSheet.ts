'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { lowerKey } from '@/lib/keys';
import { nextSheetFit, type SheetFit } from '@/lib/tickets/sheet-fit';
import { dropLayer, panelCap, pushLayer, returnTarget, trapTab, type Layer } from '@/lib/ui/layers';

// What every sheet and popup shares: the top one takes Escape and Tab, focus moves in and comes
// back, the page behind doesn't scroll, and the panel stays above an iPhone's keyboard. Shells
// keep their own markup and styles and call useSheet() (or use components/ui/Sheet.tsx whole).

type OpenLayer = Layer<HTMLElement> & { kind: 'sheet' | 'popup'; panel: () => HTMLElement | null; escape: () => void };

const stack: OpenLayer[] = [];

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, audio[controls], video[controls], [contenteditable="true"], [tabindex]';

/** What Tab stops on inside a panel, in order. */
function tabStops(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if (el.tabIndex < 0 || el.matches(':disabled') || !el.getClientRects().length) return false;
    // Tab reaches only the picked radio of a group.
    if (el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && el.name) {
      return !panel.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`);
    }
    return true;
  });
}

const isTextField = (el: Element) => el.matches('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="file"])');
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

function onTab(e: KeyboardEvent, layer: OpenLayer) {
  const panel = layer.panel();
  const active = document.activeElement;
  if (!panel) return;
  // Focus in something opened over it (the launcher, a photo viewer) is that thing's business.
  if (active && active !== document.body && !panel.contains(active)) return;
  const stops = tabStops(panel);
  const to = trapTab(stops.indexOf(active as HTMLElement), stops.length, e.shiftKey);
  // From an item that isn't a stop (a focused heading), the browser finds the next one itself.
  if (to === null || (active && active !== panel && active !== document.body && !stops.includes(active as HTMLElement))) return;
  e.preventDefault();
  (stops[to] ?? panel).focus();
}

// A popup is above everything and holds nothing but its own buttons, so it takes the keys before
// any other listener. Without that, Escape closed the popup and then also the sheet under it.
function onKeyFirst(e: KeyboardEvent) {
  const top = stack[stack.length - 1];
  if (top?.kind !== 'popup' || e.isComposing) return;
  const key = lowerKey(e);
  if (key === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); top.escape(); }
  else if (key === 'tab') { e.stopImmediatePropagation(); onTab(e, top); }
}

// Sheets listen last, so a menu or picker inside one can take Escape for itself.
function onKeyLast(e: KeyboardEvent) {
  const top = stack[stack.length - 1];
  if (top?.kind !== 'sheet' || e.isComposing) return;
  const key = lowerKey(e);
  if (key === 'tab') onTab(e, top);
  else if (key === 'escape' && !document.querySelector('.site-popup-backdrop, .share-viewer')) top.escape();
}

/**
 * Put a panel on top while it's shown: Escape and Tab go to it, focus moves in, and goes back to
 * where it was when it closes. The panel needs tabIndex={-1}. For a sheet use useSheet().
 */
export function useLayer(panel: RefObject<HTMLElement | null>, onEscape: () => void, { kind = 'sheet', initial }: {
  kind?: 'sheet' | 'popup';
  /** What to focus first, instead of the panel. */
  initial?: RefObject<HTMLElement | null>;
} = {}) {
  const escape = useRef(onEscape);
  useEffect(() => { escape.current = onEscape; });
  // Read while rendering, before an autoFocus field in the panel takes focus. Only ever rendered in the browser.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null));
  const [layer] = useState<OpenLayer>(() => ({ kind, opener, under: null, panel: () => panel.current, escape: () => escape.current() }));

  // Before the sheet is painted, so there's no moment where keys still go to the page behind.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!stack.length) {
      window.addEventListener('keydown', onKeyFirst, true);
      window.addEventListener('keydown', onKeyLast);
    }
    pushLayer(stack, layer);

    const active = document.activeElement;
    const inside = !!el && !!active && active !== el && el.contains(active);
    const first = initial?.current ?? (inside ? (active as HTMLElement) : null);
    // Focusing a text box opens the keyboard over half of a phone's screen, so a sheet waits for a tap.
    // (A popup's own box is why it opened.)
    const target = first && !(kind === 'sheet' && isTextField(first) && isTouch()) ? first : el;
    if (target && target !== active) target.focus({ preventScroll: true });

    return () => {
      dropLayer(stack, layer);
      if (!stack.length) {
        window.removeEventListener('keydown', onKeyFirst, true);
        window.removeEventListener('keydown', onKeyLast);
      }
    };
  }, [layer, panel, initial, kind]);

  // Focus goes back once the sheet has left the page (React ignores focus moves while it's removing things).
  useEffect(() => {
    const el = panel.current;
    return () => {
      const now = document.activeElement;
      // Something else has taken focus already (the next sheet): leave it there.
      if (now && now !== document.body && !el?.contains(now)) return;
      const back = returnTarget(layer, (node) => node.isConnected);
      if (back && !(isTextField(back) && isTouch())) back.focus({ preventScroll: true });
    };
  }, [layer, panel]);
}

// One lock for all sheets: the first in locks the page, the last out puts back what was there.
let locks = 0;
let overflowBefore = '';

function useScrollLock() {
  useLayoutEffect(() => {
    if (locks++ === 0) { overflowBefore = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    return () => { if (--locks === 0) document.body.style.overflow = overflowBefore; };
  }, []);
}

/**
 * On iPhone the keyboard shrinks the visual viewport but not the layout one, so a sheet pinned
 * to the bottom of the screen ended up behind the keyboard. This sizes the overlay to what is
 * visible, and brings the focused field into view only when that space changes size (never on
 * iOS's own caret-following scrolls, which froze typing when the two fought).
 */
export function useVisibleViewport(overlay: RefObject<HTMLElement | null>, panel?: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    const el = overlay.current;
    if (!vv || !el) return;
    let last: SheetFit | null = null;
    let frame = 0;
    const apply = () => {
      frame = 0;
      // Zoomed in with two fingers: the page moves around under the reader, the sheet stays put.
      if (vv.scale > 1.05) return;
      const next = nextSheetFit(last, vv.height, vv.offsetTop);
      if (!next) return;
      const opening = !last;
      last = next.fit;
      el.style.height = `${next.fit.height}px`;
      el.style.transform = next.fit.offset ? `translateY(${next.fit.offset}px)` : '';
      const box = panel?.current;
      if (box) {
        box.style.maxHeight = '';
        const pad = getComputedStyle(el);
        const cap = panelCap(getComputedStyle(box).maxHeight, box.offsetHeight, el.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom));
        if (cap !== null) box.style.maxHeight = `${cap}px`;
      }
      const active = document.activeElement;
      if (next.reveal && !opening && active instanceof HTMLElement && el.contains(active) && /^(TEXTAREA|INPUT|SELECT)$/.test(active.tagName)) active.scrollIntoView({ block: 'nearest' });
    };
    const fit = () => { if (!frame) frame = requestAnimationFrame(apply); };
    apply();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { cancelAnimationFrame(frame); vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [overlay, panel]);
}

/**
 * Everything a sheet does besides looking like one. Call it in the component that renders the
 * overlay and panel (so it runs while the sheet is open), and give the panel role="dialog", a
 * label and tabIndex={-1}.
 */
export function useSheet({ overlay, panel, onClose, initial }: {
  /** The full-screen backdrop, sized to the visible screen. */
  overlay: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  onClose: () => void;
  initial?: RefObject<HTMLElement | null>;
}) {
  useLayer(panel, onClose, { initial });
  useScrollLock();
  useVisibleViewport(overlay, panel);
}

/** useSheet() with its two refs made for you, for shells that don't need them elsewhere. */
export function useSheetRefs<O extends HTMLElement = HTMLDivElement, P extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const overlay = useRef<O>(null);
  const panel = useRef<P>(null);
  useSheet({ overlay, panel, onClose });
  return [overlay, panel] as const;
}
