'use client';

// The one phone screen for "you're done, the room isn't": what you sent, who we're still
// waiting on, where you stand, and a tip. Every game uses it so waiting looks the same.

import type { ReactNode } from 'react';
import { useWatchTv } from './hasTv';

type Seat = { id: string; name: string; avatar?: string; avatarColor?: string; score?: number; left?: boolean };

export function PhoneWaiting({ title = 'Locked in ✓', detail, waitingOn, players, meId, tip, scoreOf }: {
  /** The headline: "Locked in ✓", "Answer sent ✓", "Watch the TV 📺". */
  title?: string;
  /** What you sent, or anything else worth seeing while you wait. */
  detail?: ReactNode;
  /** Names still to finish (the page's `state.waitingOn`); you are left out automatically. */
  waitingOn?: string[];
  /** Everyone at the table, for the mini scoreboard. Leave out to hide it. */
  players?: Record<string, Seat>;
  meId?: string;
  /** One line of advice or flavour for the wait. */
  tip?: string;
  /** Points to rank by when they aren't `score` (Trivia's money). */
  scoreOf?: (p: Seat) => number;
}) {
  const watchTv = useWatchTv();
  const me = meId ? players?.[meId] : undefined;
  const others = (waitingOn || []).filter((n) => n !== me?.name);
  const points = (p: Seat) => (scoreOf ? scoreOf(p) : p.score ?? 0);
  const ranked = players ? Object.values(players).filter((p) => !p.left).sort((a, b) => points(b) - points(a)) : [];
  const myPlace = me ? ranked.findIndex((p) => p.id === me.id) + 1 : 0;
  // The top three and you, so it fits under the headline on a small phone.
  const shown = ranked.filter((p, i) => i < 3 || p.id === me?.id);

  return (
    <div className="phone-wait" role="status">
      {me && (
        <div className="phone-wait-avatar" style={{ borderColor: me.avatarColor, color: me.avatarColor }} aria-hidden>
          {me.avatar || me.name.charAt(0)}
        </div>
      )}
      <div className="phone-wait-title">{title}</div>
      {detail && <div className="phone-wait-detail">{detail}</div>}
      {others.length > 0 ? (
        <div className="phone-wait-on">
          <span className="player-waiting-dots" aria-hidden><span /><span /><span /></span>
          Waiting on {others.length > 3 ? `${others.slice(0, 3).join(', ')} +${others.length - 3}` : others.join(', ')}
        </div>
      ) : (
        <div className="phone-wait-on">{watchTv}</div>
      )}
      {shown.length > 1 && (
        <ol className="phone-wait-board" aria-label={myPlace ? `You are ${ordinal(myPlace)}` : 'Scores'}>
          {shown.map((p) => {
            const place = ranked.indexOf(p) + 1;
            return (
              <li key={p.id} className={p.id === me?.id ? 'me' : undefined}>
                <span className="phone-wait-place">{place}</span>
                <span className="phone-wait-name">{p.avatar ? `${p.avatar} ` : ''}{p.name}</span>
                <span className="phone-wait-points">{points(p).toLocaleString()}</span>
              </li>
            );
          })}
        </ol>
      )}
      {tip && <div className="phone-wait-tip">💡 {tip}</div>}
    </div>
  );
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}
