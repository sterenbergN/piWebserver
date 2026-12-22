'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createToastStore, toastTime, type Toast } from '@/lib/ui/toast';
import './ui.css';

const store = createToastStore();
const api = { show: store.show, hide: store.hide };

/**
 * A short message at the bottom of the screen:
 *   const toast = useToast();
 *   toast.show('Deleted the grinder.', { action: { label: 'Undo', run: putBack } });
 * It outlives the page or sheet that sent it. For something that must be answered, use useSitePopup.
 */
export const useToast = () => api;

/** Draws the message. Mounted once, in the root layout. */
export function Toaster() {
  const toast = useSyncExternalStore(store.subscribe, store.get, () => null);
  // Always in the page: screen readers only announce what changes inside a region they already know.
  return (
    <div className="ui-toasts" role="status">
      {toast && <ToastCard key={toast.id} toast={toast} />}
    </div>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const left = useRef(toastTime(toast.message, !!toast.action));
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) return;
    const from = Date.now();
    const timer = setTimeout(() => store.hide(toast.id), left.current);
    // Coming back to it leaves at least a moment to act on what's left.
    return () => { clearTimeout(timer); left.current = Math.max(1500, left.current - (Date.now() - from)); };
  }, [paused, toast.id]);

  return (
    <div
      className="ui-toast"
      // A tap on a phone counts as hovering and never ends, so only a mouse pauses it this way.
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span>{toast.message}</span>
      {toast.action && (
        <button type="button" onClick={() => { const { run } = toast.action!; store.hide(toast.id); run(); }}>{toast.action.label}</button>
      )}
    </div>
  );
}
