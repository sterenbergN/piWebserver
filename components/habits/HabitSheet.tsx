'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '@/components/ui/useSheet';

type Props = { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode };

/** Bottom sheet on phones, a centred card on wider screens. */
export default function HabitSheet(props: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  return mounted ? createPortal(<OpenSheet {...props} />, document.body) : null;
}

function OpenSheet({ title, onClose, children, footer }: Props) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useSheet({ overlay, panel, onClose });
  return (
    <div ref={overlay} className="hb-sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} className="hb-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="hb-sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="hb-icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="hb-sheet-body">{children}</div>
        {footer && <div className="hb-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
