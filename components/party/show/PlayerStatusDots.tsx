'use client';

// The TV's "who's done" row: each player's avatar (not the first letter of their name), with a
// green tick badge once they've answered. Players are recognised from the couch by their emoji.

import type { CSSProperties } from 'react';

type Seat = { id: string; name: string; avatar?: string; avatarColor?: string };

/** One player's dot: their avatar, ringed in their colour, ticked when done. */
export function StatusDot({ player, done, ghost, style }: { player?: Seat; done: boolean; ghost?: boolean; style?: CSSProperties }) {
  const face = ghost && !done ? '👻' : player?.avatar || player?.name?.charAt(0) || '?';
  return (
    <div
      className={`host-player-status-dot status-avatar ${done ? 'done' : 'waiting'}`}
      style={{ borderColor: done ? undefined : player?.avatarColor, ...style }}
    >
      <span className="status-avatar-face" aria-hidden>{face}</span>
      {done && <span className="status-avatar-tick" aria-label="done">✓</span>}
    </div>
  );
}

/** The whole row, for the players a phase is waiting on. `done` is the TV's `state.done`. */
export function PlayerStatusGrid({ players, done, ghosts, style }: {
  players: Seat[];
  done?: Record<string, boolean>;
  /** Ids shown as ghosts (Trivia Death), dimmed. */
  ghosts?: string[];
  style?: CSSProperties;
}) {
  return (
    <div className="host-player-status-grid status-avatar-grid" style={style}>
      {players.map((p) => {
        const ghost = ghosts?.includes(p.id);
        return (
          <div key={p.id} className="host-player-status" style={ghost ? { opacity: 0.6 } : undefined}>
            <StatusDot player={p} done={Boolean(done?.[p.id])} ghost={ghost} />
            <span>{p.name}</span>
          </div>
        );
      })}
    </div>
  );
}
