'use client';

// A folded-away garage on the track-vote screen, so a racer can still swap chassis or spark
// colour between races (it used to be lobby-only). Sends the same action as the lobby card.

import React, { useEffect, useState } from 'react';
import { KART_STAT_BARS, KART_STYLES, type KartStyle } from '@/lib/party/kart-shared';

/** Same swatches as the lobby garage card on the player page. */
export const PHONE_SPARK_COLORS = ['#38bdf8', '#f97316', '#d946ef', '#22c55e', '#ef4444', '#facc15'] as const;

const STAT_ROWS = [
  { key: 'speed', label: 'Speed', color: '#38bdf8' },
  { key: 'accel', label: 'Accel', color: '#22c55e' },
  { key: 'turn', label: 'Handling', color: '#facc15' },
  { key: 'drift', label: 'Drift', color: '#d946ef' },
  { key: 'weight', label: 'Weight', color: '#f97316' },
] as const;

function isKartStyle(v: unknown): v is KartStyle {
  return typeof v === 'string' && v in KART_STYLES;
}

export default function PhoneGarage({
  kartStyle,
  sparksColor,
  onChange,
}: {
  kartStyle: string | null | undefined;
  sparksColor: string | null | undefined;
  onChange: (kartStyle: KartStyle, sparksColor: string) => void;
}) {
  const [open, setOpen] = useState(false);
  // Show a tap at once; the room state catches up a moment later
  const [picked, setPicked] = useState<{ kartStyle: KartStyle; sparksColor: string } | null>(null);
  useEffect(() => {
    setPicked(null);
  }, [kartStyle, sparksColor]);

  const style: KartStyle = picked?.kartStyle || (isKartStyle(kartStyle) ? kartStyle : 'classic');
  const spark = picked?.sparksColor || sparksColor || PHONE_SPARK_COLORS[0];
  const meta = KART_STYLES[style];
  const stats = KART_STAT_BARS[style];

  const choose = (nextStyle: KartStyle, nextSpark: string) => {
    if (nextStyle === style && nextSpark === spark) return;
    setPicked({ kartStyle: nextStyle, sparksColor: nextSpark });
    onChange(nextStyle, nextSpark);
  };

  return (
    <div style={{ background: 'rgba(15,23,42,0.85)', border: '1.5px solid rgba(6,182,212,0.35)', borderRadius: '16px', overflow: 'hidden' }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ width: '100%', minHeight: '48px', display: 'flex', alignItems: 'center', gap: '0.55rem', padding: '0.55rem 0.85rem', background: 'none', border: 'none', color: '#e2e8f0', cursor: 'pointer', textAlign: 'left' }}
      >
        <span style={{ fontWeight: 900, fontSize: '0.88rem' }}>🔧 Garage</span>
        <span style={{ flex: 1, fontSize: '0.8rem', color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {meta.emoji} {meta.label}
        </span>
        <span aria-hidden style={{ width: '16px', height: '16px', borderRadius: '50%', background: spark, border: '1.5px solid #fff', flexShrink: 0 }} />
        <span aria-hidden style={{ fontSize: '0.8rem', color: '#94a3b8', transform: open ? 'rotate(180deg)' : undefined }}>▾</span>
      </button>

      {open && (
        <div style={{ padding: '0 0.75rem 0.8rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.4rem' }}>
            {(Object.keys(KART_STYLES) as KartStyle[]).map((id) => {
              const st = KART_STYLES[id];
              const on = id === style;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(id, spark)}
                  style={{
                    minHeight: '56px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.15rem',
                    padding: '0.35rem 0.15rem',
                    borderRadius: '12px',
                    border: on ? '2px solid #06b6d4' : '1px solid rgba(255,255,255,0.12)',
                    background: on ? 'rgba(6,182,212,0.22)' : 'rgba(255,255,255,0.04)',
                    color: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontSize: '1.35rem', lineHeight: 1 }}>{st.emoji}</span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800 }}>{st.label}</span>
                </button>
              );
            })}
          </div>

          <div style={{ padding: '0.5rem 0.6rem', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#e2e8f0', marginBottom: '0.35rem' }}>
              {meta.emoji} {meta.label} <span style={{ fontWeight: 600, color: '#94a3b8' }}>· {meta.blurb}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.28rem 0.65rem' }}>
              {STAT_ROWS.map((row) => (
                <div key={row.key} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ width: '52px', fontSize: '0.66rem', fontWeight: 700, color: '#94a3b8', flexShrink: 0 }}>{row.label}</span>
                  <div style={{ display: 'flex', gap: '2px', flex: 1 }}>
                    {[1, 2, 3, 4, 5].map((seg) => (
                      <div key={seg} style={{ flex: 1, height: '5px', borderRadius: '2px', background: seg <= stats[row.key] ? row.color : 'rgba(255,255,255,0.1)' }} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', justifyContent: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94a3b8', width: '100%', textAlign: 'center' }}>Drift sparks</span>
            {PHONE_SPARK_COLORS.map((hex) => {
              const on = hex === spark;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Spark colour ${hex}`}
                  aria-pressed={on}
                  onClick={() => choose(style, hex)}
                  style={{ width: '44px', height: '44px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  <span
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: hex,
                      border: on ? '3px solid #fff' : '1px solid rgba(0,0,0,0.5)',
                      boxShadow: on ? `0 0 10px ${hex}` : 'none',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
