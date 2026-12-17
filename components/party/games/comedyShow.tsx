'use client';

// Shared pieces of the comedy games' reveals (Quip Clash, Bluff Clash, Bracket Battles, Emoji
// Telephone): status dots with each player's avatar, voters' faces that land one by one, a vote
// bar that fills, and a points pop. The beats come from the timeline the server put in hostData
// (`revealTimeline`), so the TV and the server's phase length always agree.

import type { CSSProperties, ReactNode } from 'react';
import { Reveal, useHoldScores, useRevealStep } from '@/components/party/show/reveal';
// Pure timing only (no server code), so the client can share the server's face stagger.
import { FACE_STAGGER_MS } from '@/lib/party/games/reveal-timing';

type Seat = { id: string; name: string; avatar?: string; avatarColor?: string; left?: boolean };

/**
 * The beat a results screen has reached, holding the TV's score strip on its old numbers until
 * the points beat (`pointsBeat`, an index into the timeline) lands.
 */
export function useResultReveal(key: string | null, timeline: number[] | undefined, pointsBeat: number): number {
  const beats = Array.isArray(timeline) && timeline.length ? timeline : [0];
  const step = useRevealStep(key, beats);
  const at = beats[Math.min(Math.max(pointsBeat, 0), beats.length - 1)] ?? 0;
  useHoldScores(key, at + 150);
  return step;
}

/** The waiting/done dots under a writing or voting screen: the player's avatar, with a tick once done. */
export function StatusDots({ seated, done, exclude }: { seated: Seat[]; done?: Record<string, boolean>; exclude?: (string | undefined)[] }) {
  const shown = seated.filter((p) => !p.left && !exclude?.includes(p.id));
  return (
    <div className="host-player-status-grid comedy-status-grid">
      {shown.map((p) => {
        const isDone = !!done?.[p.id];
        return (
          <div key={p.id} className="host-player-status comedy-status">
            <div
              className={`comedy-status-dot ${isDone ? 'done' : 'waiting'}`}
              style={{ borderColor: isDone ? 'var(--party-green)' : p.avatarColor || undefined }}
              aria-label={`${p.name}: ${isDone ? 'done' : 'still going'}`}
            >
              <span className="comedy-status-avatar" aria-hidden>{p.avatar || p.name.charAt(0)}</span>
              {isDone && <span className="comedy-status-tick" aria-hidden>✓</span>}
            </div>
            <span className="comedy-status-name">{p.name}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Voters' faces, landing one after another once `step` reaches `at`. `counts` puts "×2" on a face. */
export function FaceRow({ ids, players, step, at, counts, empty }: {
  ids: string[] | undefined; players: Record<string, Seat>; step: number; at: number; counts?: Record<string, number>; empty?: ReactNode;
}) {
  const list = ids || [];
  if (!list.length) {
    return <Reveal step={step} at={at} effect="fade" className="comedy-faces comedy-faces-empty">{empty ?? 'No votes'}</Reveal>;
  }
  return (
    <div className="comedy-faces">
      {list.map((id, i) => (
        <Reveal
          key={id}
          inline
          step={step}
          at={at}
          effect="land"
          className="comedy-face"
          style={{ borderColor: players[id]?.avatarColor, animationDelay: `${i * FACE_STAGGER_MS}ms` } as CSSProperties}
        >
          <span aria-hidden>{players[id]?.avatar || players[id]?.name?.charAt(0) || '?'}</span>
          <span className="sr-only">{players[id]?.name}</span>
          {counts && (counts[id] ?? 1) > 1 && <span className="comedy-face-count">×{counts[id]}</span>}
        </Reveal>
      ))}
    </div>
  );
}

/** A vote bar that fills to `share` (0–1) on its beat. */
export function VoteBar({ share, step, at, color = 'var(--party-yellow)', label }: { share: number; step: number; at: number; color?: string; label?: ReactNode }) {
  const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
  return (
    <div className="comedy-bar" aria-hidden={step < at ? true : undefined}>
      <Reveal step={step} at={at} effect="fill" className="comedy-bar-fill" style={{ width: `${pct}%`, background: color }} />
      {label !== undefined && <Reveal step={step} at={at} effect="fade" inline className="comedy-bar-label">{label}</Reveal>}
    </div>
  );
}

/** "+1,500" popping in on the points beat. */
export function PointsPop({ points, step, at, className }: { points: number; step: number; at: number; className?: string }) {
  return (
    <Reveal step={step} at={at} effect="pop" inline className={`comedy-points${points > 0 ? '' : ' zero'}${className ? ` ${className}` : ''}`}>
      {points > 0 ? `+${points.toLocaleString()}` : '+0'}
    </Reveal>
  );
}

/** The round's points multiplier as a badge ("×2 POINTS"); nothing at ×1. */
export function MultiplierBadge({ multiplier, label }: { multiplier?: number; label?: string }) {
  if (!multiplier || multiplier <= 1) return null;
  return <span className="comedy-multiplier">{label ? `${label} · ` : ''}×{multiplier} points</span>;
}

/** A player's name with their avatar, coloured. */
export function Who({ id, players, className }: { id: string | undefined | null; players: Record<string, Seat>; className?: string }) {
  const p = id ? players[id] : undefined;
  return (
    <span className={`comedy-who${className ? ` ${className}` : ''}`} style={{ color: p?.avatarColor }}>
      {p?.avatar ? `${p.avatar} ` : ''}{p?.name || 'Someone'}
    </span>
  );
}

export const pluralize = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
