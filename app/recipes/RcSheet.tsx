'use client';

import { useRef, type FormEvent, type ReactNode } from 'react';
import { useSheet } from '@/components/ui/useSheet';

/**
 * The recipes sheet: the shell every one here shares. Escape or a tap outside closes it, focus
 * stays in it, and it sits above the phone's keyboard (components/ui/useSheet). Render it only
 * while it's open.
 */
export default function RcSheet({ label, className, onClose, onSubmit, children }: {
  /** Its name for screen readers. */
  label: string;
  className?: string;
  onClose: () => void;
  /** Makes the whole sheet a form. */
  onSubmit?: (e: FormEvent) => void;
  children: ReactNode;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useSheet({ overlay, panel, onClose });
  return (
    <div ref={overlay} className="rc-sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} className={`rc-sheet${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={label}>
        {onSubmit ? <form className="rc-sheet-form" onSubmit={onSubmit}>{children}</form> : children}
      </div>
    </div>
  );
}
