'use client';

// The TV's staged final results: the awards one at a time, then the podium from 3rd up, a
// drumroll, the winner (named by the narrator only once they're on screen), and then the board:
// the podium, the next-game vote and the host's controls. The phones follow the same running
// order (finalShowPlan.ts).

import { useEffect, useRef, useState } from 'react';
import { Reveal, useRevealStep } from './reveal';
import { NextGameVoteTV, type NextVote } from './NextGameVote';
import { finalPlan, podiumStandings, podiumTiers, tierStep, type PlanStep, type Tier } from './finalShowPlan';
import { playFinalBeat, type FinalBeat } from '../HostShow';
import { shareResultsCard } from '../resultsCard';
import { GameSwitcher } from '../GamePicker';
import { EmojiText } from '../games/shared';
import { ordinal } from '@/lib/party/awards';
import { GAME_INFO } from '@/lib/party/catalog';
import { hallBeatLine } from '@/lib/party/hall';
import type { GameType, HallBeat } from '@/lib/party/types';

type Player = { id: string; name: string; score: number; avatar?: string; avatarColor: string; left?: boolean };
type Award = { emoji: string; title: string; detail: string; playerIds: string[] };

export type FinalShowState = {
  roomCode: string;
  gameType: string;
  players: Record<string, Player>;
  playerOrder: string[];
  hostData?: { winnerId?: string } & Record<string, unknown>;
  gameData?: { baseScores?: Record<string, number> };
  awards?: Award[] | null;
  audienceLeaders?: { name: string; score: number }[];
  nextGameVote?: NextVote | null;
  settings?: { phonesOnly?: boolean };
  hallBeat?: HallBeat | null;
};

const MEDALS = ['🥇', '🥈', '🥉'];
/** How long everyone's points are up before a new season leader or a record is announced. */
const HALL_BEAT_MS = 1400;

/** The final results on the TV. */
export function FinalShow({ state, sendAction, onCloseRoom }: {
  state: FinalShowState;
  sendAction: (action: Record<string, unknown>) => Promise<boolean> | void;
  onCloseRoom: () => void;
}) {
  const gameName = GAME_INFO[state.gameType as GameType]?.name || 'Party';
  const standings = podiumStandings(state.players, state.playerOrder, state.gameData?.baseScores, state.gameType === 'trivia-death' ? state.hostData?.winnerId : null);
  const tiers = podiumTiers(standings);
  const awards = state.awards || [];
  const plan = finalPlan(awards.length, tiers);
  const [skipped, setSkipped] = useState(false);
  const live = useRevealStep(`FINAL_RESULTS:${state.gameType}`, plan.at);
  const last = plan.steps.length - 1;
  const step = skipped ? last : live;
  const current: PlanStep | undefined = plan.steps[step];
  const nameOf = (id: string) => state.players[id]?.name || '?';
  const hasSession = standings.some((r) => r.total !== r.points);
  const winnerIndex = plan.steps.findIndex((s) => s.kind === 'winner');

  // Narrate each beat as it lands. A jump (Skip, reduced motion) still names the winner once.
  const played = useRef(-1);
  const announced = useRef(false);
  useEffect(() => {
    if (step < 0 || step === played.current) return;
    const from = played.current;
    played.current = step;
    const toBeat = (s: PlanStep): FinalBeat => {
      if (s.kind === 'award') return { kind: 'award', title: awards[s.index].title, names: awards[s.index].playerIds.map(nameOf) };
      if (s.kind === 'tier') return { kind: 'tier', place: s.place, names: (tiers.find((t) => t.place === s.place)?.ids || []).map(nameOf) };
      if (s.kind === 'winner') return { kind: 'winner', names: (tiers[0]?.ids || []).map(nameOf), escaped: state.gameType === 'trivia-death' && !!state.hostData?.winnerId };
      return { kind: s.kind };
    };
    if (step === from + 1) {
      if (plan.steps[step].kind === 'winner') announced.current = true;
      playFinalBeat(toBeat(plan.steps[step]));
    } else if (step >= winnerIndex && !announced.current && tiers.length) {
      announced.current = true;
      playFinalBeat(toBeat(plan.steps[winnerIndex]));
    }
    // The plan is fixed for this screen; only the beat matters.
  }, [step]);

  const board = step >= last;
  // A new season leader or a record. It's known from the start, so it waits for the points like everything else.
  const beat = state.hallBeat;
  const hallLine = beat && beat.playerIds.every((id) => state.players[id]) ? hallBeatLine(beat, state.gameType, nameOf) : '';
  const [hallShown, setHallShown] = useState(false);
  useEffect(() => {
    if (!board || !hallLine || hallShown) return;
    const id = setTimeout(() => { setHallShown(true); playFinalBeat({ kind: 'hall', line: hallLine }); }, HALL_BEAT_MS);
    return () => clearTimeout(id);
  }, [board, hallLine, hallShown]);
  const showAwards = current?.kind === 'award';
  const award = showAwards ? awards[(current as { index: number }).index] : null;

  return (
    <div className="final-show phase-enter">
      <div className="final-show-head">
        <div className="final-show-title"><EmojiText text={`🏆 ${gameName} Results`} /></div>
        {/* One line, with its space held from the start, so the announcement moves nothing. */}
        {hallShown && hallLine
          ? <div key="hall" className="final-show-sub is-hall reveal-pop" role="status"><EmojiText text={`🏛️ ${hallLine}`} /></div>
          : (hasSession || hallLine) && <div className="final-show-sub">{hasSession ? 'This game’s points. Session totals carry on to the next game.' : '\u00a0'}</div>}
      </div>
      <div className="final-show-body">
        <section className="final-stage" aria-live="polite">
          {award ? (
            <div key={(current as { index: number }).index} className="final-award reveal-slam">
              <div className="final-award-emoji">{award.emoji}</div>
              <div className="final-award-title">{award.title}</div>
              <div className="final-award-who">
                {award.playerIds.map((id) => (
                  <span key={id} style={{ color: state.players[id]?.avatarColor }}>{state.players[id]?.avatar} {nameOf(id)}</span>
                ))}
              </div>
              <div className="final-award-detail">{award.detail}</div>
              <div className="final-award-count">Award {(current as { index: number }).index + 1} of {awards.length}</div>
            </div>
          ) : (
            <>
              <Podium tiers={tiers} standings={standings} players={state.players} plan={plan} step={step} hasSession={hasSession} />
              <Reveal step={step} at={last} effect="fade" className="final-rest">
                {standings.filter((r) => r.place > 3).map((r) => `${ordinal(r.place)} ${nameOf(r.id)} ${r.points.toLocaleString()}`).join('  ·  ') || ' '}
              </Reveal>
              <Reveal step={step} at={last} effect="fade" className="final-award-chips">
                {awards.map((a) => (
                  <span key={a.title} className="final-award-chip" title={a.detail}>{a.emoji} {a.title}: <strong>{a.playerIds.map(nameOf).join(' & ')}</strong></span>
                ))}
                {!!state.audienceLeaders?.length && (
                  <span className="final-award-chip">👀 Audience MVP: <strong>{state.audienceLeaders.map((a) => a.name).join(', ')}</strong></span>
                )}
              </Reveal>
            </>
          )}
        </section>
        <aside className="final-side">
          {board ? (
            <FinalControls state={state} gameName={gameName} standings={standings} hasSession={hasSession} sendAction={sendAction} onCloseRoom={onCloseRoom} />
          ) : (
            <div className="final-side-wait">
              <div className="final-side-wait-icon" aria-hidden>{current?.kind === 'drumroll' ? '🥁' : '🎉'}</div>
              <button type="button" className="party-btn party-btn-outline party-btn-inline" onClick={() => setSkipped(true)}>⏭ Skip to the results</button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Podium({ tiers, standings, players, plan, step, hasSession }: {
  tiers: Tier[]; standings: ReturnType<typeof podiumStandings>; players: Record<string, Player>;
  plan: ReturnType<typeof finalPlan>; step: number; hasSession: boolean;
}) {
  // Left to right: 2nd, 1st, 3rd (only the places someone holds).
  const slots = [tiers.find((t) => t.place === 2), tiers.find((t) => t.place === 1), tiers.find((t) => t.place === 3)];
  return (
    <div className="final-podium">
      {slots.map((tier, i) => {
        if (!tier) return <div key={i} className="final-podium-slot empty" />;
        const row = standings.find((r) => r.id === tier.ids[0])!;
        const shown = tier.ids.slice(0, 3);
        return (
          <Reveal key={tier.place} step={step} at={tierStep(plan, tier.place)} effect="land" className={`final-podium-slot place-${tier.place}`}>
            <div className="final-podium-avatars">
              {shown.map((id) => (
                <span key={id} className="final-podium-avatar" style={{ borderColor: players[id]?.avatarColor }}>{players[id]?.avatar || players[id]?.name.charAt(0)}</span>
              ))}
              {tier.ids.length > shown.length && <span className="final-podium-more">+{tier.ids.length - shown.length}</span>}
            </div>
            <div className="final-podium-name">{tier.ids.map((id) => players[id]?.name || '?').join(' & ')}</div>
            <div className="final-podium-step" style={{ background: players[tier.ids[0]]?.avatarColor }}>
              <span className="final-podium-medal">{MEDALS[tier.place - 1]}</span>
              <span className="final-podium-points">{row.points.toLocaleString()}</span>
              {hasSession && <span className="final-podium-total">{row.total.toLocaleString()} total</span>}
            </div>
          </Reveal>
        );
      })}
    </div>
  );
}

/** The board's controls: start the phones' pick, play again, and everything else in "More". */
function FinalControls({ state, gameName, standings, hasSession, sendAction, onCloseRoom }: {
  state: FinalShowState; gameName: string; standings: ReturnType<typeof podiumStandings>; hasSession: boolean;
  sendAction: (action: Record<string, unknown>) => Promise<boolean> | void; onCloseRoom: () => void;
}) {
  const [more, setMore] = useState(false);
  const seated = state.playerOrder.filter((id) => state.players[id] && !state.players[id].left).length;
  const nameOf = (id: string) => state.players[id]?.name || '?';
  const saveImage = () => shareResultsCard({
    gameName,
    roomCode: state.roomCode,
    standings: standings.map((r) => ({ name: nameOf(r.id), score: r.points, total: hasSession ? r.total : undefined, place: r.place, color: state.players[r.id]?.avatarColor || '#fff' })),
    awards: (state.awards || []).map((a) => ({ emoji: a.emoji, title: a.title, detail: a.detail, names: a.playerIds.map(nameOf) })),
  });
  return (
    <div className="final-controls reveal-fade">
      {state.nextGameVote && (
        <NextGameVoteTV vote={state.nextGameVote} current={state.gameType} onStart={() => sendAction({ type: 'START_NEXT_GAME' })} />
      )}
      <div className="final-controls-row">
        <button type="button" className="party-btn party-btn-outline party-btn-inline" onClick={() => sendAction({ type: 'PLAY_AGAIN' })}>🔁 Back to the lobby</button>
        <button type="button" className="party-btn party-btn-outline party-btn-inline" onClick={saveImage}>📸 Save image</button>
        <button type="button" className="party-btn party-btn-outline party-btn-inline" aria-expanded={more} onClick={() => setMore(true)}>⋯ More</button>
      </div>
      {more && (
        <div className="final-more" role="dialog" aria-label="More options" onClick={(e) => { if (e.target === e.currentTarget) setMore(false); }}>
          <div className="final-more-panel">
            <div className="final-more-head">
              <strong>Pick any game</strong>
              <button type="button" className="party-btn party-btn-outline party-btn-inline" onClick={() => setMore(false)}>✕ Close</button>
            </div>
            <GameSwitcher current={state.gameType} playerCount={seated} phonesOnly={Boolean(state.settings?.phonesOnly)} onPick={(g) => { setMore(false); sendAction({ type: 'SWITCH_GAME', gameType: g }); }} />
            <div className="final-controls-row">
              {Object.values(state.players).some((p) => p.score > 0) && (
                <button type="button" className="party-btn party-btn-outline party-btn-inline" style={{ color: 'var(--party-yellow)' }} onClick={() => { setMore(false); sendAction({ type: 'RESET_SCORES' }); }}>🔄 Reset session scores</button>
              )}
              <button type="button" className="party-btn party-btn-outline party-btn-inline" style={{ color: 'var(--party-red)' }} onClick={onCloseRoom}>🚪 Close room &amp; exit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
