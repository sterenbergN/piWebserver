'use client';

// The phone's final results: it keeps your place hidden until the TV reveals it (same running
// order, finalShowPlan.ts), then "You came 2nd!" with your points and awards, the vote for the
// next game, and the VIP's controls.

import { useEffect, useState } from 'react';
import { NextGameVotePhone, type NextVote } from './NextGameVote';
import { finalPlan, podiumStandings, podiumTiers, tierStep } from './finalShowPlan';
import { shareResultsCard } from '../resultsCard';
import { GameSwitcher } from '../GamePicker';
import { ordinal } from '@/lib/party/awards';
import { GAME_INFO } from '@/lib/party/catalog';
import { hallBeatLine } from '@/lib/party/hall';
import type { GameType, HallBeat } from '@/lib/party/types';

type Player = { id: string; name: string; score: number; avatar?: string; avatarColor: string; left?: boolean };
type Award = { emoji: string; title: string; detail: string; playerIds: string[] };

export type PhoneFinalState = {
  roomCode: string;
  gameType: string;
  players: Record<string, Player>;
  playerOrder: string[];
  baseScores?: Record<string, number> | null;
  publicData?: { winnerId?: string } & Record<string, unknown>;
  awards?: Award[] | null;
  nextGameVote?: NextVote | null;
  settings?: { phonesOnly?: boolean };
  /** Only without a TV, which announces it otherwise. */
  hallBeat?: HallBeat | null;
};

const MEDALS = ['🥇', '🥈', '🥉'];

/** The headline for a finishing place. */
export function placeHeadline(place: number, tied: boolean): string {
  if (place === 1) return tied ? 'You tied for the win! 🥇' : 'You won! 🥇';
  return `You came ${tied ? 'joint ' : ''}${ordinal(place)}!${place <= 3 ? ` ${MEDALS[place - 1]}` : ''}`;
}

/** Milliseconds since this screen first showed, ticking until `until` (0 at first render). */
function useElapsed(until: number): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => {
      const t = Date.now() - start;
      setElapsed(t);
      if (t >= until) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
    // Started once per results screen; the plan doesn't change while it's up.
  }, []);
  return elapsed;
}

export function PhoneFinal({ state, meId, isVip, sendAction, sendHostAction, onCloseRoom }: {
  state: PhoneFinalState;
  meId: string;
  isVip: boolean;
  sendAction: (action: Record<string, unknown>) => Promise<boolean>;
  sendHostAction: (action: Record<string, unknown>) => Promise<boolean>;
  onCloseRoom: () => void;
}) {
  const gameName = GAME_INFO[state.gameType as GameType]?.name || 'Game';
  const standings = podiumStandings(state.players, state.playerOrder, state.baseScores, state.gameType === 'trivia-death' ? state.publicData?.winnerId : null);
  const awards = state.awards || [];
  const plan = finalPlan(awards.length, podiumTiers(standings));
  const mine = standings.find((r) => r.id === meId);
  const revealAt = state.settings?.phonesOnly ? 0 : plan.at[mine ? tierStep(plan, mine.place) : plan.at.length - 1];
  const elapsed = useElapsed(revealAt);
  const [peeked, setPeeked] = useState(false);
  const revealed = peeked || elapsed >= revealAt;
  const tied = mine ? standings.filter((r) => r.place === mine.place).length > 1 : false;
  const hasSession = standings.some((r) => r.total !== r.points);
  const myAwards = awards.filter((a) => a.playerIds.includes(meId));
  const nameOf = (id: string) => state.players[id]?.name || '?';
  const activeCount = state.playerOrder.filter((id) => state.players[id] && !state.players[id].left).length;

  if (!revealed) {
    return (
      <div className="player-result-screen phone-final">
        <div className="phone-final-drum" aria-hidden>🥁</div>
        <div className="player-waiting-title">Eyes on the TV!</div>
        <p className="player-waiting-sub">The {gameName} results are coming in…</p>
        <button type="button" className="party-btn party-btn-outline" style={{ marginTop: '1rem' }} onClick={() => setPeeked(true)}>Show my result now</button>
      </div>
    );
  }

  return (
    <div className="player-result-screen phone-final" style={{ gap: '0.75rem', justifyContent: 'flex-start' }}>
      {mine ? (
        <div className="phone-final-me reveal-pop">
          <div className="phone-final-headline">{placeHeadline(mine.place, tied)}</div>
          <div className="phone-final-points">{mine.points.toLocaleString()} <span>points this game</span></div>
          {hasSession && <div className="phone-final-total">{mine.total.toLocaleString()} for the night</div>}
        </div>
      ) : (
        <div className="phone-final-me"><div className="phone-final-headline">You’re in for the next game!</div></div>
      )}

      {state.hallBeat?.playerIds.every((id) => state.players[id]) && (
        <div className="phone-final-award reveal-land" role="status">
          <span className="phone-final-award-emoji" aria-hidden>🏛️</span>
          <strong>{hallBeatLine(state.hallBeat, state.gameType, nameOf)}</strong>
        </div>
      )}

      {myAwards.map((a) => (
        <div key={a.title} className="phone-final-award reveal-land">
          <span className="phone-final-award-emoji" aria-hidden>{a.emoji}</span>
          <span><strong>{a.title}</strong><span>{a.detail}</span></span>
        </div>
      ))}

      {state.nextGameVote && (
        <NextGameVotePhone
          vote={state.nextGameVote}
          current={state.gameType}
          onVote={(g) => { void sendAction({ type: 'VOTE_NEXT_GAME', gameType: g }); }}
          onStart={isVip ? () => { void sendHostAction({ type: 'START_NEXT_GAME' }); } : undefined}
        />
      )}

      <ol className="phone-final-standings">
        {standings.map((r) => {
          const p = state.players[r.id];
          return (
            <li key={r.id} className={r.id === meId ? 'me' : undefined}>
              <span className="phone-final-place">{MEDALS[r.place - 1] || ordinal(r.place)}</span>
              <span className="phone-final-name" style={{ color: p.avatarColor }}>{p.avatar} {p.name}</span>
              <span className="phone-final-pts">{r.points.toLocaleString()}{hasSession && <small>{r.total.toLocaleString()} total</small>}</span>
            </li>
          );
        })}
      </ol>

      <button type="button" className="party-btn party-btn-outline" style={{ width: '100%' }} onClick={() => shareResultsCard({
        gameName,
        roomCode: state.roomCode,
        standings: standings.map((r) => ({ name: nameOf(r.id), score: r.points, total: hasSession ? r.total : undefined, place: r.place, color: state.players[r.id].avatarColor })),
        awards: awards.map((a) => ({ emoji: a.emoji, title: a.title, detail: a.detail, names: a.playerIds.map(nameOf) })),
      })}>📸 Share results</button>

      {isVip && (
        <div className="phone-final-vip">
          <div className="phone-final-vip-title">👑 VIP: or pick it yourself</div>
          <button type="button" className="party-btn party-btn-outline" style={{ width: '100%' }} onClick={() => sendHostAction({ type: 'PLAY_AGAIN' })}>🔁 Back to the lobby</button>
          <GameSwitcher current={state.gameType} playerCount={activeCount} phonesOnly={Boolean(state.settings?.phonesOnly)} onPick={(g) => sendHostAction({ type: 'SWITCH_GAME', gameType: g })} />
          {Object.values(state.players).some((p) => p.score > 0) && (
            <button type="button" className="party-btn party-btn-outline" style={{ width: '100%', borderColor: 'rgba(250, 204, 21, 0.45)', color: 'var(--party-yellow)' }} onClick={() => sendHostAction({ type: 'RESET_SCORES' })}>🔄 Reset session scores</button>
          )}
          <button type="button" className="party-btn party-btn-outline" style={{ width: '100%', borderColor: 'rgba(239,68,68,0.45)', color: 'var(--party-red)' }} onClick={onCloseRoom}>🚪 Close room &amp; exit</button>
        </div>
      )}
    </div>
  );
}
