'use client';

import { useMemo, useState } from 'react';
import { FLAVOR_WHEEL, familyTags, groupNotes, pickedByFamily } from '@/lib/coffee/flavor-wheel';
import { lowerKey } from '@/lib/keys';

// Picking a brew's flavours from a taster's flavour wheel: tap one of the nine families on the
// wheel and its groups and specific flavours open underneath, to pick at whatever level you can
// taste ("fruity", "berry" or "blueberry"). Each family's slice shows how many are picked in it.
// The wheel holds only the families: a full three-ring wheel is too small to tap on a phone.

const R_OUT = 96;
const R_IN = 34;
const R_LABEL = (R_OUT + R_IN) / 2 + 4;
const STEP = (2 * Math.PI) / FLAVOR_WHEEL.length;

/** A point on the wheel: angle 0 at the top, going clockwise. */
const at = (r: number, angle: number) => [r * Math.sin(angle), -r * Math.cos(angle)] as const;
const round = (n: number) => Math.round(n * 100) / 100;

function slicePath(i: number) {
  const a0 = i * STEP;
  const a1 = a0 + STEP;
  const [x0, y0] = at(R_OUT, a0);
  const [x1, y1] = at(R_OUT, a1);
  const [x2, y2] = at(R_IN, a1);
  const [x3, y3] = at(R_IN, a0);
  return `M${round(x0)} ${round(y0)} A${R_OUT} ${R_OUT} 0 0 1 ${round(x1)} ${round(y1)} L${round(x2)} ${round(y2)} A${R_IN} ${R_IN} 0 0 0 ${round(x3)} ${round(y3)} Z`;
}

export default function FlavorWheel({ value, onToggle }: { value: string[]; onToggle: (tag: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const counts = useMemo(() => pickedByFamily(value), [value]);
  const family = FLAVOR_WHEEL.find((f) => f.id === open) ?? null;
  const wheelTags = useMemo(() => new Set(FLAVOR_WHEEL.flatMap(familyTags)), []);
  const picked = value.filter((t) => wheelTags.has(t));
  const toggleFamily = (id: string) => setOpen((o) => (o === id ? null : id));

  const chip = (tag: string, label = tag, strong = false) => {
    const on = value.includes(tag);
    return (
      <button key={tag} type="button" className={`cf-chip is-tag is-flavor${strong ? ' is-group' : ''}${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onToggle(tag)}>
        {label}
      </button>
    );
  };

  return (
    <div className="cf-wheel">
      <svg className="cf-wheel-svg" viewBox="-100 -100 200 200" role="group" aria-label="Flavour wheel: pick a family">
        {FLAVOR_WHEEL.map((f, i) => {
          const mid = i * STEP + STEP / 2;
          const [lx, ly] = at(R_LABEL, mid);
          const [bx, by] = at(R_OUT - 9, mid);
          const n = counts.get(f.id) ?? 0;
          const isOpen = open === f.id;
          return (
            <g
              key={f.id}
              role="button"
              tabIndex={0}
              aria-label={`${f.label}${n ? `, ${n} picked` : ''}`}
              aria-expanded={isOpen}
              className={`cf-wheel-slice${isOpen ? ' is-open' : ''}${open && !isOpen ? ' is-dim' : ''}`}
              onClick={() => toggleFamily(f.id)}
              onKeyDown={(e) => {
                const key = lowerKey(e);
                if (key === 'enter' || key === ' ') { e.preventDefault(); toggleFamily(f.id); }
              }}
            >
              <path d={slicePath(i)} fill={f.color} />
              <text x={round(lx)} y={round(ly)} textAnchor="middle" dominantBaseline="central">{f.short}</text>
              {n > 0 && (
                <g className="cf-wheel-count" aria-hidden="true">
                  <circle cx={round(bx)} cy={round(by)} r={7} />
                  <text x={round(bx)} y={round(by)} textAnchor="middle" dominantBaseline="central">{n}</text>
                </g>
              )}
            </g>
          );
        })}
        <text className="cf-wheel-centre" x={0} y={0} textAnchor="middle" dominantBaseline="central">
          {family ? family.short : picked.length ? `${picked.length} picked` : 'Tap one'}
        </text>
      </svg>

      {picked.length > 0 && (
        <div className="cf-chips cf-wheel-picked" aria-label="Flavours picked">
          {picked.map((t) => (
            <button key={t} type="button" className="cf-chip is-tag is-flavor is-on" aria-label={`Remove ${t}`} onClick={() => onToggle(t)}>{t} ×</button>
          ))}
        </div>
      )}

      {family && (
        <div className="cf-wheel-family" style={{ ['--cf-family' as string]: family.color }}>
          <div className="cf-wheel-family-head">
            <strong>{family.label}</strong>
            {family.tag && chip(family.tag, `${family.tag} in general`, true)}
          </div>
          {family.groups.map((g) => (
            <div key={g.label} className="cf-wheel-group">
              {/* The chip shows the tag it saves ("citrus" for Citrus fruit), as the picked row will. */}
              {g.tag ? chip(g.tag, g.tag, true) : <span className="cf-wheel-group-label">{g.label}</span>}
              {groupNotes(g).map((t) => chip(t))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
