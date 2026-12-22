'use client';

import { useEffect, useRef } from 'react';
import HabitEditor from '@/components/habits/HabitEditor';
import type { HabitInput } from '@/lib/habits/habits';
import '@/app/habits/habits.css';

/** The habit editor with a note's words filled in, over whatever page the note is shown on. */
export default function HabitFromNote({ name, onSave, onClose }: { name: string; onSave: (habit: HabitInput) => void; onClose: () => void }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  // The Explore panel listens to the same keys: start inside the sheet, so they're the sheet's.
  useEffect(() => {
    const t = setTimeout(() => document.querySelector<HTMLElement>('.hb-sheet .hb-icon-btn')?.focus(), 30);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="qn-over" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close.current(); }}>
      <HabitEditor habit={null} start={{ name }} onSave={(habit) => { onSave(habit); return true; }} onClose={onClose} />
    </div>
  );
}
