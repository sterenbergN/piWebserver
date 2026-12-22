'use client';

import type { FormEvent, ReactNode } from 'react';
import Modal from '@/components/ui/Modal';

/**
 * The recipes sheet: the shell every one here shares. Escape or a tap outside closes it, focus
 * stays in it, and it sits above the phone's keyboard (components/ui/Modal). Render it only while
 * it's open.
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
  return (
    <Modal label={label} onClose={onClose} onSubmit={onSubmit} backdrop={{ className: 'rc-sheet-backdrop' }} panel={{ className: `rc-sheet${className ? ` ${className}` : ''}` }}>
      {children}
    </Modal>
  );
}
