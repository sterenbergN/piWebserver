'use client';

// The vote for the next game: phones pick from three suggestions or "Same again", the TV tallies
// it live, and the host or VIP starts the winner with one tap (START_NEXT_GAME).

import { GAME_INFO } from '@/lib/party/catalog';
import type { GameType } from '@/lib/party/types';

export type NextVote = { options: string[]; tally: Record<string, number>; total: number; leader: string | null; myVote?: string | null };

const info = (id: string) => GAME_INFO[id as GameType];

/** What an option is called: the game, or "Same again" for the one just played. */
function optionLabel(id: string, current: string) {
  const g = info(id);
  return id === current ? `🔁 Same again: ${g?.name || id}` : `${g?.emoji || '🎮'} ${g?.name || id}`;
}

/** The TV's live tally, and the host's one-tap start. */
export function NextGameVoteTV({ vote, current, onStart }: { vote: NextVote; current: string; onStart: () => void }) {
  const max = Math.max(1, ...vote.options.map((id) => vote.tally[id] || 0));
  const leader = vote.leader ? info(vote.leader) : null;
  return (
    <div className="next-vote" aria-live="polite">
      <div className="next-vote-title">What’s next? <span>Vote on your phones 📱</span></div>
      <ul className="next-vote-list">
        {vote.options.map((id) => {
          const n = vote.tally[id] || 0;
          return (
            <li key={id} className={id === vote.leader ? 'leading' : undefined}>
              <span className="next-vote-name">{optionLabel(id, current)}</span>
              <span className="next-vote-bar" aria-hidden><span style={{ width: `${(n / max) * 100}%` }} /></span>
              <span className="next-vote-count">{n}</span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="party-btn party-btn-primary next-vote-start" disabled={!leader} onClick={onStart}>
        {leader ? (vote.leader === current ? `▶ Play ${leader.name} again` : `▶ Start ${leader.name}`) : 'Waiting for votes…'}
      </button>
    </div>
  );
}

/** The phone's ballot: big tap targets, the live count beside each, your pick marked. */
export function NextGameVotePhone({ vote, current, onVote, onStart }: {
  vote: NextVote; current: string; onVote: (gameType: string) => void;
  /** The VIP's one-tap start (left out for everyone else). */
  onStart?: () => void;
}) {
  const leader = vote.leader ? info(vote.leader) : null;
  return (
    <div className="next-vote-phone">
      <div className="next-vote-phone-title">Vote for the next game</div>
      {vote.options.map((id) => {
        const mine = vote.myVote === id;
        return (
          <button key={id} type="button" className="next-vote-option" aria-pressed={mine} onClick={() => onVote(id)}>
            <span className="next-vote-option-name">{optionLabel(id, current)}</span>
            <span className="next-vote-option-count">{mine ? '✓ ' : ''}{vote.tally[id] || 0}</span>
          </button>
        );
      })}
      {onStart && (
        <button type="button" className="party-btn party-btn-primary" style={{ width: '100%' }} disabled={!leader} onClick={onStart}>
          {leader ? `👑 Start ${leader.name}` : 'Waiting for votes…'}
        </button>
      )}
    </div>
  );
}
