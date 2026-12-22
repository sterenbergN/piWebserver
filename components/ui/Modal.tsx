'use client';

import { useRef, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useSheet } from './useSheet';

type Look = { className?: string; style?: CSSProperties };

/**
 * The backdrop and panel of a dialog that has its own look: it's announced as one, holds focus,
 * and closes on Escape or a tap outside. Render it only while it's open, in a portal if the page
 * around it is animated.
 */
export default function Modal({ label, onClose, backdrop, panel, onSubmit, children }: {
  /** Its name for screen readers. */
  label: string;
  onClose: () => void;
  backdrop?: Look;
  panel?: Look;
  /** Makes the panel's contents a form. */
  onSubmit?: (e: FormEvent) => void;
  children: ReactNode;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSheet({ overlay: overlayRef, panel: panelRef, onClose });
  return (
    <div ref={overlayRef} {...backdrop} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} {...panel}>
        {onSubmit ? <form onSubmit={onSubmit}>{children}</form> : children}
      </div>
    </div>
  );
}
