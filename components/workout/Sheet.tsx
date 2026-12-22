'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '@/components/ui/useSheet';

type SheetProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling body — usually the primary action. */
  footer?: ReactNode;
};

/**
 * Full-height panel for forms on a phone (a centred card on wider screens).
 * Rendered into <body> so it isn't clipped or offset by animated parents. Stacking,
 * Escape, focus and the keyboard are in components/ui/useSheet.
 */
export default function Sheet(props: SheetProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  return mounted ? createPortal(<OpenSheet {...props} />, document.body) : null;
}

function OpenSheet({ title, subtitle, onClose, children, footer }: SheetProps) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useSheet({ overlay, panel, onClose });
  return (
    <div ref={overlay} className="workout-sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} className="workout-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="workout-sheet-header">
          <div style={{ minWidth: 0 }}>
            <h3 id={titleId} className="workout-sheet-title">{title}</h3>
            {subtitle && <div className="workout-hint">{subtitle}</div>}
          </div>
          <button type="button" className="workout-icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="workout-sheet-body">{children}</div>
        {footer && <div className="workout-sheet-footer">{footer}</div>}
      </div>
    </div>
  );
}
