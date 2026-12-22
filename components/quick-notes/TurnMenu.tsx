'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { localToday } from '@/lib/habits/dates';
import type { BecameKind, QuickNote } from '@/lib/quick-notes/quick-notes';
import { choreFrom, dueWords, groceriesFrom, TURNS } from '@/lib/quick-notes/turn-into';

/** "Turn into…" on a note: a small menu of what it can become. Arrow keys move, Escape closes. */
export default function TurnMenu({ note, busy, onPick }: { note: QuickNote; busy: boolean; onPick: (kind: BecameKind) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    menu.current?.scrollIntoView({ block: 'nearest' });
    const outside = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Tab') { setOpen(false); return; }
    const at = ['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key);
    if (e.key !== 'Escape' && at < 0) return;
    // The Explore panel moves and closes on these keys too.
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { setOpen(false); button.current?.focus(); return; }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const now = items.indexOf(document.activeElement as HTMLElement);
    items[[(now + 1) % items.length, (now - 1 + items.length) % items.length, 0, items.length - 1][at]]?.focus();
  };

  /** What it would be made with, so a day read from the note is no surprise. */
  const hint = (kind: BecameKind) => {
    if (kind === 'chore') {
      const { due, repeat } = choreFrom(note, localToday());
      return due ? `${repeat ? 'every week from' : 'due'} ${dueWords(due, localToday())}` : '';
    }
    const items = kind === 'grocery' ? groceriesFrom(note.text).length : 0;
    return items > 1 ? `${items} items, one a line` : '';
  };

  return (
    <div ref={wrap} className="qn-turn" onKeyDown={onKeyDown}>
      <button ref={button} type="button" className="qn-turn-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-busy={busy}
        disabled={busy} aria-label={`Turn “${note.text}” into something else`} title="Turn into…" onClick={() => setOpen(!open)}>{busy ? '…' : '➜'}</button>
      {open && (
        <div ref={menu} id={id} role="menu" aria-label="Turn into" className="qn-turn-menu">
          <span className="qn-turn-title" aria-hidden>Turn into</span>
          {TURNS.map((turn) => (
            <button key={turn.kind} type="button" role="menuitem" tabIndex={-1} onClick={() => { setOpen(false); button.current?.focus(); onPick(turn.kind); }}>
              <span aria-hidden>{turn.icon}</span>
              <span>{turn.label}{hint(turn.kind) && <small>{hint(turn.kind)}</small>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
