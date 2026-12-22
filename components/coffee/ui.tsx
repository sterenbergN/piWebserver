'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '@/components/ui/useSheet';
import { pourLines } from '@/lib/coffee/form';
import type { Brew } from '@/lib/coffee/model';

/** A sheet over the page: a bottom sheet on phones, a centred panel on wider screens. */
export function Sheet({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useSheet({ overlay, panel, onClose });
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

/** A brew's timed pours: when each started and stopped, how long it took, and the weight it went to. */
export function Pours({ brew }: { brew: Pick<Brew, 'method' | 'pourLog'> }) {
  if (!brew.pourLog?.length) return null;
  return (
    <span className="cf-brew-pours" role="group" aria-label="Pours">
      {pourLines(brew).map((p) => (
        <span key={p.label}><b>{p.label}</b> {p.at} <small>({p.pouring ? `poured ${p.pouring}${p.rested ? ` after ${p.rested} rest` : ''}` : p.takes})</small>{p.grams ? ` → ${p.grams}` : ''}</span>
      ))}
    </span>
  );
}

/** A brew's or beans' photo. One that doesn't load gives way to `missing` (or nothing) instead of a broken picture. */
export function Photo({ id, className, alt = '', missing = null, lazy }: { id: string; className: string; alt?: string; missing?: ReactNode; lazy?: boolean }) {
  const [failed, setFailed] = useState('');
  if (failed === id) return missing;
  return <img className={className} src={`/api/coffee/photo/${id}`} alt={alt} loading={lazy ? 'lazy' : undefined} onError={() => setFailed(id)} />;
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
