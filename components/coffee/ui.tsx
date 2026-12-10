'use client';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { lowerKey } from '@/lib/keys';
import { nextSheetFit, type SheetFit } from '@/lib/tickets/sheet-fit';

/** A sheet over the page: a bottom sheet on phones, a centred panel on wider screens. */
export function Sheet({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (lowerKey(e) === 'escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  const overlay = useRef<HTMLDivElement>(null);
  useVisibleViewport(overlay);
  return createPortal(
    <div ref={overlay} className="cf-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} className={`cf-sheet${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="cf-sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="cf-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="cf-sheet-body">{children}</div>
        {footer && <div className="cf-sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * On iPhone the keyboard shrinks the visual viewport but not the layout one, so a sheet pinned
 * to the bottom of the screen ended up behind the keyboard. This sizes the overlay to what is
 * visible, and brings the focused field into view only when that space changes size (never on
 * iOS's own caret-following scrolls, which froze typing when the two fought).
 */
export function useVisibleViewport(overlay: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = overlay.current;
    if (!vv || !el) return;
    let last: SheetFit | null = null;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const next = nextSheetFit(last, vv.height, vv.offsetTop);
      if (!next) return;
      last = next.fit;
      el.style.height = `${next.fit.height}px`;
      el.style.transform = `translateY(${next.fit.offset}px)`;
      const active = document.activeElement;
      if (next.reveal && active instanceof HTMLElement && el.contains(active) && /^(TEXTAREA|INPUT|SELECT)$/.test(active.tagName)) active.scrollIntoView({ block: 'nearest' });
    };
    const fit = () => { if (!frame) frame = requestAnimationFrame(apply); };
    apply();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { cancelAnimationFrame(frame); vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [overlay]);
}

/** Five stars in half steps. Tapping the left half of a star gives the half. */
export function Stars({ value, onChange, size = 'md', label = 'Rating' }: { value?: number; onChange?: (v: number | undefined) => void; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const v = value ?? 0;
  return (
    <span className={`cf-stars is-${size}${onChange ? ' is-input' : ''}`} role={onChange ? 'group' : 'img'} aria-label={onChange ? label : value ? `${value} out of 5` : 'Not rated'}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, v - (i - 1)));
        return (
          <span key={i} className="cf-star" aria-hidden={!onChange}>
            <span className="cf-star-bg">★</span>
            <span className="cf-star-fill" style={{ width: `${fill * 100}%` }}>★</span>
            {onChange && (
              <>
                <button type="button" className="cf-star-half is-left" aria-label={`${i - 0.5} stars`} aria-pressed={v === i - 0.5} onClick={() => onChange(i - 0.5)} />
                <button type="button" className="cf-star-half is-right" aria-label={`${i} star${i === 1 ? '' : 's'}`} aria-pressed={v === i} onClick={() => onChange(i)} />
              </>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** A row of choosable chips, one picked (or none). */
export function ChipPick<T extends string>({ options, value, onChange, allowNone, label }: {
  options: { id: T; label: string; icon?: string; hint?: string }[];
  value: T | '';
  onChange: (v: T | '') => void;
  allowNone?: boolean;
  label: string;
}) {
  return (
    <div className="cf-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className={`cf-chip${value === o.id ? ' is-on' : ''}`}
          aria-pressed={value === o.id}
          title={o.hint}
          onClick={() => onChange(value === o.id && allowNone ? '' : o.id)}
        >
          {o.icon && <span aria-hidden>{o.icon}</span>}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`cf-field${className ? ` ${className}` : ''}`}>
      <span className="cf-field-label">{label}</span>
      {children}
      {hint && <span className="cf-field-hint">{hint}</span>}
    </label>
  );
}

/** A number box with a unit after it. */
export function NumberInput({ value, onChange, unit, placeholder, ariaLabel, inputMode = 'decimal' }: {
  value: string; onChange: (v: string) => void; unit?: string; placeholder?: string; ariaLabel?: string; inputMode?: 'decimal' | 'numeric' | 'text';
}) {
  return (
    <span className="cf-num">
      <input type="text" inputMode={inputMode} value={value} placeholder={placeholder} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)} />
      {unit && <span className="cf-unit">{unit}</span>}
    </span>
  );
}

/** "today", "yesterday", "Tue", "Nov 3". */
export function dayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export const timeOfDay = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
