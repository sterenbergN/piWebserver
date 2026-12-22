'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from './useSheet';
import './ui.css';

type SheetProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling body, usually the main action. */
  footer?: ReactNode;
  wide?: boolean;
};

/**
 * A sheet over the page: from the bottom on phones, a centred card on wider screens. Rendered into
 * <body> so an animated parent can't clip it. For a section with its own look, keep its markup and
 * use useSheet().
 */
export default function Sheet(props: SheetProps) {
  // The hook needs the panel in the page from its first effect, and <body> doesn't exist on the server.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  return mounted ? createPortal(<OpenSheet {...props} />, document.body) : null;
}

function OpenSheet({ title, subtitle, onClose, children, footer, wide }: SheetProps) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useSheet({ overlay, panel, onClose });
  return (
    <div ref={overlay} className="ui-sheet-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} className={`ui-sheet${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="ui-sheet-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="ui-sheet-close" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="ui-sheet-body">{children}</div>
        {footer && <div className="ui-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
