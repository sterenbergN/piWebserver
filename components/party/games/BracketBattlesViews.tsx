'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { safetyQuip } from '@/components/party/PhoneExtras';
import { useHasTv, useWatchTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal, useRevealStep } from '@/components/party/show/reveal';
import { EmojiText } from './shared';
import { FaceRow, PointsPop, StatusDots, VoteBar, Who, pluralize, useResultReveal } from './comedyShow';

// Bracket Battles' screens. On the TV: the bracket tree (the draw, then the winners moving on), who's
// writing against whom, each matchup and its reveal, the best answer that lost, and the champion. On
// the phone: the answer box, backing the winners, the votes and the waiting screens. The game itself is
// lib/party/games/bracket-battles.ts. Who plays whom is public; whose answer is whose (sides 'a'/'b')
// only arrives with the result. Styles: app/party/games-css/bracket.css.

type Seat = { id: string; name: string; avatar?: string; avatarColor?: string; score?: number; left?: boolean };
type Players = Record<string, Seat>;
type Match = { id: number; p1: string | null; p2: string | null; winner: string | null; resolved: boolean; bye?: boolean; walkover?: boolean };
type Step = { matchId: number; prompt: string; answer: string; roundName?: string };

const nameOf = (players: Players, id?: string | null) => (id && players[id]?.name) || 'Someone';
const tint = (players: Players, id?: string | null) => ({ '--pc': (id && players[id]?.avatarColor) || '#a855f7' }) as CSSProperties;

function Avatar({ id, players, className }: { id?: string | null; players: Players; className?: string }) {
  const p = id ? players[id] : undefined;
  return <span className={`bk-av${className ? ` ${className}` : ''}`} style={tint(players, id)} aria-hidden>{p?.avatar || p?.name?.charAt(0) || '?'}</span>;
}

// ─── The tree ──────────────────────────────────────────────────────────────────

/** The tree's height, for working out how far a winner travels to their next slot (bracket.css sets the same). */
const TREE_REM = 32.5;
const SLOT_REM: Record<number, number> = { 4: 5.6, 8: 4.6, 16: 3.4 };

/**
 * The bracket, two halves meeting at the final in the middle, like a televised cup draw. A first round
 * nobody plays in (a bye) is left out: the player simply starts one round further in.
 */
export function BracketTree({ bracket, size, players, roundNames, round, fresh = [], stage }: {
  bracket: Match[]; size: number; players: Players; roundNames: string[]; round: number; fresh?: number[]; stage?: string;
}) {
  const rounds = Math.max(1, Math.round(Math.log2(size)));
  const slotRem = SLOT_REM[size] ?? 4.6;
  const idsOf = (r: number) => {
    let first = 0;
    let count = size / 2;
    for (let i = 0; i < r; i++) { first += count; count /= 2; }
    return Array.from({ length: count }, (_, i) => first + i);
  };
  const firstOfRound = (r: number) => idsOf(r)[0];

  const slot = (m: Match, top: boolean, r: number, side: 'l' | 'r', order: number) => {
    const id = top ? m.p1 : m.p2;
    if (!id) return <div className="bk-slot empty"><span>?</span></div>;
    // The match this player came from, if it was decided just now: they walk in from there.
    const feeder = r > 0 ? firstOfRound(r - 1) + (m.id - firstOfRound(r)) * 2 + (top ? 0 : 1) : -1;
    const from = side === 'l' ? -1 : 1;
    const isFresh = fresh.includes(feeder) && !bracket[feeder]?.bye;
    const cell = TREE_REM / Math.max(1, idsOf(Math.max(0, r - 1)).length / 2);
    const dy = r === rounds - 1 ? slotRem / 2 : (top ? -1 : 1) * (cell / 2 - slotRem / 2);
    const state = m.resolved ? (m.winner === id ? ' won' : ' lost') : '';
    const style = {
      ...tint(players, id),
      ...(isFresh ? { '--dx': `${(r === rounds - 1 ? (top ? -1 : 1) : from) * 12}rem`, '--dy': `${r === rounds - 1 ? (top ? dy : -dy) : dy}rem`, animationDelay: `${600 + order * 180}ms` } : {}),
      ...(stage === 'draw' ? { animationDelay: `${200 + order * 110}ms` } : {}),
    } as CSSProperties;
    return (
      <div className={`bk-slot${state}${isFresh ? ' fresh' : ''}${stage === 'draw' ? ' drawn' : ''}${fresh.includes(m.id) ? ' just' : ''}`} style={style}>
        <Avatar id={id} players={players} />
        <span className="bk-name">{nameOf(players, id)}</span>
        {m.winner === id && !m.bye && <span className="bk-tick" aria-label="won">✓</span>}
      </div>
    );
  };

  const column = (r: number, side: 'l' | 'r') => {
    const ids = idsOf(r);
    const half = side === 'l' ? ids.slice(0, ids.length / 2) : ids.slice(ids.length / 2);
    return (
      <div key={`${side}${r}`} className={`bk-col ${side}${r === round ? ' now' : ''}`}>
        <div className="bk-round">{half.every((id) => bracket[id].bye) ? '' : roundNames[r]}</div>
        <div className="bk-cells">
          {half.map((id, i) => {
            const m = bracket[id];
            const order = (side === 'l' ? 0 : ids.length) + i * 2;
            return (
              <div key={id} className={`bk-cell ${i % 2 ? 'odd' : 'even'}${half.length === 1 ? ' only' : ''}${r === 0 ? ' first' : ''}${m.bye ? ' bye' : ''}${m.resolved ? ' done' : ''}`}>
                <div className={`bk-match${r === round && !m.resolved ? ' live' : ''}`}>
                  {slot(m, true, r, side, order)}
                  {slot(m, false, r, side, order + 1)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const final = bracket[size - 2];
  const sides = Array.from({ length: rounds - 1 }, (_, r) => r);
  return (
    <div className="bk-tree" data-size={size}>
      {sides.map((r) => column(r, 'l'))}
      <div className={`bk-col centre${round === rounds - 1 ? ' now' : ''}`}>
        <div className="bk-trophy" aria-hidden>🏆</div>
        <div className="bk-final-title">The Final</div>
        <div className={`bk-match final${round === rounds - 1 ? ' live' : ''}`}>
          {slot(final, true, rounds - 1, 'l', 0)}
          <div className="bk-final-vs" aria-hidden>VS</div>
          {slot(final, false, rounds - 1, 'r', 1)}
        </div>
        <div className="bk-final-note">Best of three</div>
      </div>
      {[...sides].reverse().map((r) => column(r, 'r'))}
    </div>
  );
}

// ─── TV ────────────────────────────────────────────────────────────────────────

function TimerBar({ secondsLeft, pct, color, small }: { secondsLeft: number | null; pct: number; color: string; small?: boolean }) {
  if (secondsLeft === null) return null;
  return (
    <div className="comedy-timer" style={{ maxWidth: small ? '19rem' : '38rem' }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0, height: small ? 6 : undefined }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: color }} /></div>
      <div className="comedy-timer-num" style={small ? { fontSize: '1.2rem' } : undefined}>{Math.ceil(secondsLeft)}</div>
    </div>
  );
}

export function BracketBattlesHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData || {};
  const players: Players = state.players;
  const seated = (state.playerOrder || []).map((id: string) => players[id]).filter((p: Seat) => p && !p.left);
  return (
    <>
      {state.phase === 'BRACKET' && hd.bracket && (
        <div className="phase-enter bk-stage">
          <div className="host-phase-title comedy-title-sm">{hd.stage === 'draw' ? <EmojiText text="🏆 The Draw" /> : <EmojiText text={hd.totalRounds === hd.round ? hd.message : `On to the ${hd.message}`} />}</div>
          <BracketTree bracket={hd.bracket} size={hd.bracketSize} players={players} roundNames={hd.roundNames || []} round={(hd.round || 1) - 1} fresh={hd.fresh} stage={hd.stage} />
        </div>
      )}

      {state.phase === 'PROMPTING' && (hd.isFinal
        ? <FinalFaceOff state={state} seated={seated} secondsLeft={secondsLeft} pct={pct} />
        : <Writing state={state} seated={seated} secondsLeft={secondsLeft} pct={pct} />)}

      {(state.phase === 'MATCHUP' || state.phase === 'TIEBREAKER') && (
        <div className={`phase-enter comedy-stack bk-stage${hd.isFinal ? ' bk-gold' : ''}`}>
          <MatchHead hd={hd} players={players} />
          {hd.prompt && <div className="bk-prompt">&ldquo;{hd.prompt}&rdquo;</div>}
          {state.phase === 'TIEBREAKER' && <div className="bk-tiebreak">Tie! Voters, mash your phones!</div>}
          <TimerBar secondsLeft={secondsLeft} pct={pct} color={state.phase === 'TIEBREAKER' ? 'var(--party-red)' : hd.isFinal ? 'var(--party-yellow)' : 'var(--party-cyan)'} />
          <div className="bk-versus">
            {(hd.answers || []).flatMap((ans: any, i: number) => [
              ...(i === 1 ? [<div key="vs" className="bk-vs" aria-hidden>VS</div>] : []),
              <div key={ans.slot} className="bk-card" style={{ animationDelay: `${i * 200}ms` }}>
                <div className="bk-answer">{ans.answer}</div>
              </div>,
            ])}
          </div>
          {state.phase === 'MATCHUP' && <StatusDots seated={seated} done={state.done} exclude={hd.players} />}
        </div>
      )}

      {state.phase === 'MATCH_RESULT' && hd.winner && <MatchResult state={state} secondsLeft={secondsLeft} pct={pct} />}
      {state.phase === 'ROBBED' && <Robbed state={state} />}
      {state.phase === 'CHAMPION' && <Champion state={state} />}
    </>
  );
}

/** A round's writing: every pair in it, ticked as they finish, and who's backing. */
function Writing({ state, seated, secondsLeft, pct }: { state: any; seated: Seat[]; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData;
  const matches: { id: number; p1: string; p2: string }[] = hd.matches || [];
  const backers = seated.filter((p) => hd.backers?.includes(p.id));
  const side = (id: string) => (
    <div className={`bk-pair-side${state.done?.[id] ? ' done' : ''}`} style={tint(state.players, id)}>
      <Avatar id={id} players={state.players} />
      <span className="bk-name">{nameOf(state.players, id)}</span>
      <span className="bk-pair-state">{state.players[id]?.left ? 'left' : state.done?.[id] ? '✓ in' : 'writing…'}</span>
    </div>
  );
  return (
    <div className="phase-enter comedy-stack bk-stage">
      <div className="host-phase-title comedy-title-sm"><EmojiText text={hd.message || 'Bracket Battles'} /></div>
      <p className="bk-sub">{hd.subMessage}</p>
      <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" />
      <div className="bk-pairs" data-count={matches.length}>
        {matches.map((m, i) => (
          <div key={m.id} className="bk-pair" style={{ animationDelay: `${i * 90}ms` }}>
            {side(m.p1)}
            <div className="bk-vs small" aria-hidden>VS</div>
            {side(m.p2)}
          </div>
        ))}
      </div>
      {backers.length > 0 && (
        <div className="bk-backing">
          <span className="bk-backing-label">Backing the winners</span>
          <StatusDots seated={backers} done={state.done} />
        </div>
      )}
    </div>
  );
}

/** The final's writing: the two finalists, and the answers that got them here. */
function FinalFaceOff({ state, seated, secondsLeft, pct }: { state: any; seated: Seat[]; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData;
  const m = hd.matches?.[0];
  if (!m) return null;
  const side = (id: string) => (
    <div className="bk-finalist" style={tint(state.players, id)}>
      <Avatar id={id} players={state.players} className="huge" />
      <div className="bk-finalist-name">{nameOf(state.players, id)}</div>
      <div className="bk-pair-state">{state.done?.[id] ? '✓ Three answers in' : 'writing three answers…'}</div>
      <div className="bk-road-mini">
        {(hd.road?.[id] || []).map((r: Step) => <div key={r.matchId} className="bk-road-quote">&ldquo;{r.answer}&rdquo;</div>)}
      </div>
    </div>
  );
  const backers = seated.filter((p) => hd.backers?.includes(p.id));
  return (
    <div className="phase-enter comedy-stack bk-stage bk-gold">
      <div className="bk-final-banner">THE FINAL</div>
      <p className="bk-sub">{hd.subMessage}</p>
      <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-yellow)" />
      <div className="bk-faceoff">
        {side(m.p1)}
        <div className="bk-vs big" aria-hidden>VS</div>
        {side(m.p2)}
      </div>
      {backers.length > 0 && (
        <div className="bk-backing">
          <span className="bk-backing-label">Whose crown is it?</span>
          <StatusDots seated={backers} done={state.done} />
        </div>
      )}
    </div>
  );
}

/** Above the answers: which match this is and who's in it. In the final, the score in games. */
function MatchHead({ hd, players, wins }: { hd: any; players: Players; wins?: [number, number] }) {
  const [p1, p2] = hd.players || [];
  const score = wins ?? hd.wins;
  const pips = (n: number) => (hd.isFinal && score ? (
    <span className="bk-pips" aria-label={pluralize(n, 'game')}>{[0, 1].map((i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>
  ) : null);
  return (
    <>
      <div className="comedy-kicker">
        <EmojiText text={hd.isFinal ? `🏆 The Final · ${hd.game === 3 ? 'The decider' : `Game ${hd.game || 1}`}` : `${hd.roundName || ''}${hd.matchTotal > 1 ? ` · Match ${hd.matchNumber} of ${hd.matchTotal}` : ''}`} />
        <span className="bk-worth">+{(hd.points || 0).toLocaleString()}</span>
      </div>
      {p1 && p2 && (
        <div className="bk-head">
          <span className="bk-head-side" style={tint(players, p1)}>{pips(score?.[0] ?? 0)}<b>{nameOf(players, p1)}</b><Avatar id={p1} players={players} /></span>
          <span className="bk-head-v" aria-label="versus">v</span>
          <span className="bk-head-side" style={tint(players, p2)}><Avatar id={p2} players={players} /><b>{nameOf(players, p2)}</b>{pips(score?.[1] ?? 0)}</span>
        </div>
      )}
    </>
  );
}

const WHY: Record<string, string> = {
  audience: 'the audience broke the tie',
  mash: 'won the button mash',
  coin: 'won the coin flip',
  forfeit: 'no answer from their rival',
  empty: 'nobody answered, so a coin decided',
  walkover: 'their rival left',
};

/** A decided match (or a game of the final), in beats: voters' faces → bars → authors → points → backers. */
function MatchResult({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData;
  const step = useResultReveal(`bracket-${hd.matchId}-${hd.game ?? 0}`, hd.revealTimeline, 3);
  const total = (hd.votes?.a ?? 0) + (hd.votes?.b ?? 0);
  const voted = !['forfeit', 'empty', 'walkover'].includes(hd.decidedBy);
  const winner = nameOf(state.players, hd.winnerAuthor);
  // The score in games before this one, until the author is known.
  const winSide = hd.players?.[0] === hd.winnerAuthor ? 0 : 1;
  const wins = hd.wins && step < 2 ? hd.wins.map((n: number, i: number) => n - (i === winSide ? 1 : 0)) as [number, number] : hd.wins;
  const [w1, w2] = [hd.wins?.[winSide], hd.wins?.[1 - winSide]];
  const headline = !hd.isFinal ? `${winner} goes through!`
    : hd.matchOver ? `${winner} wins the final!`
    : w1 === w2 ? `${winner} takes it. One game each!` : `${winner} takes game ${hd.game}!`;
  return (
    <div className={`phase-enter comedy-stack bk-stage${hd.isFinal ? ' bk-gold' : ''}`}>
      <MatchHead hd={hd} players={state.players} wins={wins} />
      {hd.prompt && <div className="bk-prompt">&ldquo;{hd.prompt}&rdquo;</div>}
      <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" small />
      <div className="bk-versus result">
        {(hd.answers || []).map((ans: any) => {
          const won = ans.slot === hd.winner.slot;
          const votes = hd.votes?.[ans.slot] ?? 0;
          const backers: string[] = (won ? hd.backing?.right : hd.backing?.wrong) || [];
          return (
            <div key={ans.slot} className={`bk-card${step >= 2 ? (won ? ' won' : ' lost') : ''}`} style={tint(state.players, step >= 2 ? ans.author : null)}>
              <div className={`bk-answer${ans.answer ? '' : ' none'}`}>{ans.answer || 'No answer'}</div>
              {voted && (
                <>
                  <FaceRow ids={hd.voters?.[ans.slot]} players={state.players} step={step} at={0} />
                  <VoteBar share={total ? votes / total : 0} step={step} at={1} label={pluralize(votes, 'vote')} color={won ? 'var(--party-green)' : 'var(--party-purple-lt)'} />
                </>
              )}
              <div className="comedy-match-foot">
                <Reveal step={step} at={2} effect="slam" inline><Who id={ans.author} players={state.players} className="comedy-author" /></Reveal>
                <PointsPop points={hd.earned?.[ans.author] ?? 0} step={step} at={3} />
              </div>
              {hd.audienceTally && (
                <Reveal step={step} at={3} effect="fade" className="comedy-audience">👀 {hd.audienceTally[ans.slot] || 0} audience</Reveal>
              )}
              {hd.backing && (
                <Reveal step={step} at={4} effect="land" className={`bk-backed${won ? ' won' : ''}`}>
                  <span className="bk-backed-label">{backers.length ? 'Backed by' : 'Nobody backed them'}</span>
                  {backers.map((id) => <Avatar key={id} id={id} players={state.players} />)}
                  {won && backers.length > 0 && <span className="bk-backed-points">+{hd.backing.points}{hd.backing.underdog ? ' underdog!' : ''}</span>}
                </Reveal>
              )}
            </div>
          );
        })}
      </div>
      <Reveal step={step} at={2} effect="slam" className="bk-advance">
        {headline}
        {WHY[hd.decidedBy] && <span className="bk-advance-note"> · {WHY[hd.decidedBy]}</span>}
      </Reveal>
    </div>
  );
}

/** The losers' moment: the answer that came closest without going through. */
function Robbed({ state }: { state: any }) {
  const hd = state.hostData;
  const step = useResultReveal('bracket-robbed', hd.revealTimeline, 3);
  return (
    <div className="phase-enter comedy-stack bk-stage bk-robbed">
      <div className="comedy-kicker">The best answer that lost</div>
      <Reveal step={step} at={0} effect="slam" className="bk-robbed-title">Robbed!</Reveal>
      <div className="bk-prompt">&ldquo;{hd.prompt}&rdquo;</div>
      <Reveal step={step} at={1} effect="slam" className="bk-robbed-answer">{hd.answer}</Reveal>
      <Reveal step={step} at={2} effect="land" className="bk-robbed-by" style={tint(state.players, hd.author)}>
        <Avatar id={hd.author} players={state.players} className="big" />
        <div>
          <b>{nameOf(state.players, hd.author)}</b>
          <div className="bk-sub">{hd.votes} of {pluralize(hd.totalVotes, 'vote')} against {nameOf(state.players, hd.beatenBy)} · {hd.roundName}</div>
        </div>
      </Reveal>
      <PointsPop points={hd.points} step={step} at={3} />
    </div>
  );
}

/** The finale, built up: a drumroll, the champion, the answers that got them there, the crown's points. */
function Champion({ state }: { state: any }) {
  const hd = state.hostData;
  const step = useResultReveal(`bracket-champion-${hd.championAuthor}`, hd.revealTimeline, 3);
  const crowned = step >= 1;
  return (
    <div className={`phase-enter comedy-stack bk-stage bk-gold bk-champion${crowned ? ' crowned' : ''}`}>
      <div className={`bk-drumroll${crowned ? ' done' : ''}`}>{crowned ? 'Tournament Champion!' : 'And your champion is…'}</div>
      <div className="bk-crowning">
        <div className="bk-champion-trophy" aria-hidden>🏆</div>
        <Reveal step={step} at={1} effect="slam" className="bk-champion-who" style={tint(state.players, hd.championAuthor)}>
          <Avatar id={hd.championAuthor} players={state.players} className="huge" />
          <div className="bk-champion-name">{nameOf(state.players, hd.championAuthor)}</div>
        </Reveal>
      </div>
      {hd.road?.length > 0 && (
        <ol className="bk-road">
          {hd.road.map((r: Step, i: number) => (
            <li key={i}>
              <Reveal step={step} at={2} effect="land" className="bk-road-row" style={{ animationDelay: `${i * 450}ms` }}>
                <span className="bk-road-round"><EmojiText text={r.roundName || ''} /></span>
                <span className="bk-road-prompt">{r.prompt}</span>
                <span className="bk-road-answer">{r.answer}</span>
              </Reveal>
            </li>
          ))}
        </ol>
      )}
      <div className="bk-champion-foot">
        <PointsPop points={hd.crownPoints || 0} step={step} at={3} />
        {hd.topPickers?.length > 0 && (
          <Reveal step={step} at={3} effect="fade" inline className="bk-called">
            🔮 Best judge: {hd.topPickers.slice(0, 3).map((pid: string) => nameOf(state.players, pid)).join(', ')}{hd.topPickers.length > 3 ? ` +${hd.topPickers.length - 3}` : ''} ({pluralize(hd.topPicks, 'winner')} called)
          </Reveal>
        )}
      </div>
    </div>
  );
}

// ─── Phones ────────────────────────────────────────────────────────────────────

type SendAction = (action: any) => Promise<boolean>;

/** Counts taps on the phone and sends the running total about twice a second (one write per tap flooded the server). */
function MashButton({ sendAction }: { sendAction: SendAction }) {
  const taps = useRef(0);
  const sent = useRef(0);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const flush = () => {
      if (taps.current > sent.current) {
        sent.current = taps.current;
        void sendAction({ type: 'SUBMIT_TIEBREAKER', taps: taps.current });
      }
    };
    const timer = setInterval(flush, 500);
    return () => { clearInterval(timer); flush(); };
  }, [sendAction]);
  return (
    <>
      <button
        type="button"
        className="player-mash-btn"
        style={{ touchAction: 'manipulation' }}
        onClick={() => { taps.current += 1; setCount(taps.current); }}
      >
        MASH!
      </button>
      <div style={{ fontWeight: 900, fontSize: '1.4rem' }}>{count}</div>
    </>
  );
}

/** Where you stand, for someone who isn't writing this round. */
function StandingNote({ pd, players }: { pd: any; players: Players }) {
  if (pd.status === 'bye') {
    const rivals: string[] = pd.nextRivals || [];
    return (
      <div className="bk-note good">
        <strong>You’re straight through{pd.nextRound ? <> to the <EmojiText text={pd.nextRound} /></> : ''} 🎟️</strong>
        {rivals.length === 1 && <span>Next round you play {nameOf(players, rivals[0])}.</span>}
        {rivals.length === 2 && <span>Next round you play the winner of {nameOf(players, rivals[0])} v {nameOf(players, rivals[1])}.</span>}
      </div>
    );
  }
  return <div className="bk-note"><strong>You’re out of the bracket, not the game</strong><span>Call the winners and climb the table.</span></div>;
}

/** Back a winner in each match: tap a face. Changeable until the writers are done. */
function Backing({ pd, players, sendAction }: { pd: any; players: Players; sendAction: SendAction }) {
  // What was just tapped, until the server's copy catches up.
  const [tapped, setTapped] = useState<Record<string, string>>({});
  const matches: { id: number; p1: string; p2: string; prompt: string | null }[] = pd.matches || [];
  const picks: Record<string, string> = { ...pd.picks, ...tapped };
  const left = matches.filter((m) => !picks[m.id]).length;
  const pick = async (matchId: number, id: string) => {
    const before = picks[matchId];
    if (before === id) return;
    setTapped((t) => ({ ...t, [matchId]: id }));
    if (!(await sendAction({ type: 'SUBMIT_PREDICTION', matchId, pick: id }))) {
      setTapped((t) => { const next = { ...t }; if (before) next[matchId] = before; else delete next[matchId]; return next; });
    }
  };
  return (
    <div className="bk-phone">
      <StandingNote pd={pd} players={players} />
      <div className="bk-phone-title">{pd.isFinal ? 'Who takes the crown?' : matches.length > 1 ? 'Back a winner in each match' : 'Back a winner'}</div>
      <div className="bk-phone-sub">+300 for each one you call. +200 more if hardly anyone else did.</div>
      {matches.map((m) => (
        <div key={m.id} className="bk-pick">
          {m.prompt && <div className="bk-pick-prompt">&ldquo;{m.prompt}&rdquo;</div>}
          <div className="bk-pick-row">
            {[m.p1, m.p2].map((id) => (
              <button key={id} type="button" className="bk-pick-btn" aria-pressed={picks[m.id] === id} style={tint(players, id)} onClick={() => pick(m.id, id)}>
                <Avatar id={id} players={players} />
                <span className="bk-name">{nameOf(players, id)}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="bk-phone-sub" role="status">{left ? `${pluralize(left, 'pick')} to go` : 'All picked ✓ Change your mind until the writers finish.'}</div>
    </div>
  );
}

/** Your own outcome, then the match. `step` holds it back until the reveal names the authors. */
export function BracketPhoneResult({ pd, hd, players, step }: { pd: any; hd: any; players: Players; step: number }) {
  const watchTv = useWatchTv();
  if (step < 2 || !hd.winner) {
    return (
      <div className="player-waiting">
        <div className="player-waiting-title bk-title">Counting the votes…</div>
        <div className="player-waiting-sub">{pd.myVote ? 'Did you vote for the winner?' : watchTv}</div>
      </div>
    );
  }
  const points = (n: number) => `+${n.toLocaleString()}`;
  const mine = pd.myRole === 'winner'
    ? `${!hd.isFinal ? 'You go through!' : hd.matchOver ? '🏆 You won the final!' : 'You take this one!'} ${pd.myPoints ? points(pd.myPoints) : ''}`
    : pd.myRole === 'loser'
    ? `${!hd.isFinal || hd.matchOver ? (hd.isFinal ? 'So close! Runner-up' : 'Knocked out') : 'You lost this one'}${pd.myPoints ? `, but ${points(pd.myPoints)} for your votes` : ''}`
    : pd.myPick ? (pd.myPick.won ? `You called it! ${points(pd.myPick.points)}` : `You backed ${nameOf(players, pd.myPick.player)}. Not this time.`)
    : pd.myVote ? (pd.myVote === 'won' ? 'The room agreed with you ✓' : 'The room saw it differently ✗') : null;
  const card = (side: any, won: boolean) => (
    <div className={`bk-phone-card${won ? ' won' : ''}`} style={tint(players, side.author)}>
      <div className="bk-phone-answer">{side.answer ? <>&ldquo;{side.answer}&rdquo;</> : 'No answer'}</div>
      <div className="bk-phone-by"><Who id={side.author} players={players} /> · {pluralize(hd.votes?.[side.slot] || 0, 'vote')}</div>
    </div>
  );
  return (
    <div className="player-waiting" style={{ gap: '0.75rem' }}>
      {mine && <div className={`comedy-own${pd.myRole === 'winner' || pd.myPick?.won ? ' good' : ''}`} role="status">{mine}</div>}
      {pd.myRole === 'loser' && !hd.isFinal && <div className="bk-phone-sub">Next: back the winners. +300 each time you call one.</div>}
      {card(hd.winner, true)}
      {card(hd.loser, false)}
      {WHY[hd.decidedBy] && <div className="bk-phone-sub">{nameOf(players, hd.winnerAuthor)}: {WHY[hd.decidedBy]}.</div>}
      {hd.isFinal && !hd.matchOver && hd.wins && (
        <div className="bk-phone-title">{nameOf(players, hd.players[0])} {hd.wins[0]} – {hd.wins[1]} {nameOf(players, hd.players[1])}</div>
      )}
    </div>
  );
}

function PhoneTree({ pd, hd, players, meId }: { pd: any; hd: any; players: Players; meId?: string }) {
  const matches: Match[] = (hd.bracket || []).filter((m: Match) => !m.resolved && m.p1 && m.p2);
  return (
    <div className="bk-phone">
      {pd.status === 'playing'
        ? (
          <div className="bk-note good" style={tint(players, pd.rival)}>
            <strong>{hd.stage === 'draw' ? 'You’re up against' : 'You’re through! Next up:'}</strong>
            <span className="bk-rival"><Avatar id={pd.rival} players={players} className="big" /> {nameOf(players, pd.rival)}</span>
          </div>
        )
        : <StandingNote pd={pd} players={players} />}
      <div className="bk-phone-title"><EmojiText text={pd.roundName || ''} /></div>
      {matches.map((m) => (
        <div key={m.id} className={`bk-phone-match${m.p1 === meId || m.p2 === meId ? ' me' : ''}`}>
          <span><Avatar id={m.p1} players={players} /> <span className="bk-name">{nameOf(players, m.p1)}</span></span>
          <i>v</i>
          <span><Avatar id={m.p2} players={players} /> <span className="bk-name">{nameOf(players, m.p2)}</span></span>
        </div>
      ))}
    </div>
  );
}

export function BracketBattlesPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: SendAction }) {
  const [voted, setVoted] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const hasTv = useHasTv();
  const players: Players = state.players;
  const revealing = ['MATCH_RESULT', 'ROBBED', 'CHAMPION'].includes(state.phase);
  const step = useRevealStep(revealing ? `${state.phase}-${pd?.matchId ?? ''}-${pd?.game ?? ''}` : null, hd?.revealTimeline || [0]);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setInputValue('');
  }, [state?.phase, pd?.phase, pd?.prompt, pd?.index, pd?.matchId, pd?.game]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };
  const waitProps = { waitingOn: state.waitingOn, players, meId: state.me?.id as string | undefined };
  if (!pd) return null;

  return (
    <>
      {pd.phase === 'BRACKET' && <PhoneTree pd={pd} hd={hd} players={players} meId={state.me?.id} />}
      {pd.phase === 'PROMPTING' && (
        <div className="bk-phone centred">
          <div className="bk-phone-title"><EmojiText text={pd.roundName || ''} />{pd.total > 1 ? ` · Prompt ${pd.index + 1} of ${pd.total}` : ''}</div>
          <div className="bk-phone-sub">You v {players[pd.rival]?.avatar} <b>{nameOf(players, pd.rival)}</b>: same prompt{pd.total > 1 ? 's, first to win two' : ', best answer goes through'}</div>
          <div className="player-prompt-box">&ldquo;{pd.prompt}&rdquo;</div>
          {voted ? <PhoneWaiting {...waitProps} title="Answer locked in ✓" detail={inputValue} /> : (
            <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (inputValue.trim()) submitOnce({ type: 'SUBMIT_ANSWER', answer: inputValue.trim(), index: pd.index }); }}>
              <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} className="party-input" placeholder="Type your answer..." maxLength={40} autoFocus enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.1rem', padding: '1rem' }} />
              <button type="submit" disabled={!inputValue.trim()} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>
                {pd.total > 1 && pd.index < pd.total - 1 ? 'NEXT' : 'SUBMIT'}
              </button>
              <button type="button" className="party-safety-btn bk-safety" onClick={() => setInputValue(safetyQuip())}>🛟 Safety answer</button>
              <div className="bk-phone-sub">No answer, no match: your rival goes through.</div>
            </form>
          )}
        </div>
      )}
      {pd.phase === 'BACKING' && <Backing key={pd.matches?.map((m: Match) => m.id).join()} pd={pd} players={players} sendAction={sendAction} />}
      {pd.phase === 'WAITING' && (
        <PhoneWaiting
          {...waitProps}
          title={pd.onScreen ? (hasTv ? 'You’re on screen! 📺' : 'They’re voting on yours! 🤫') : pd.mashing ? 'Tiebreaker! 🔨' : pd.written?.length > 1 ? 'All three in ✓' : 'Answer locked in ✓'}
          detail={pd.written ? pd.written.map((w: { prompt: string; answer: string }, i: number) => (
            <div key={i} className="comedy-wait-pair"><span className="comedy-wait-prompt">“{w.prompt}”</span><span>{w.answer}</span></div>
          )) : pd.answers ? (
            <>
              {pd.prompt && !pd.onScreen && <span className="comedy-wait-prompt">“{pd.prompt}”</span>}
              {pd.answers.map((a: any) => (
                <div key={a.slot} className="comedy-wait-pair"><span className="comedy-wait-prompt">{a.slot === pd.mySlot ? 'Yours' : pd.mySlot ? 'Theirs' : ''}</span><span>{a.answer}</span></div>
              ))}
            </>
          ) : undefined}
          tip={pd.onScreen ? 'Poker face! Don’t give yours away.' : pd.mashing ? 'The voters are mashing it out.' : `You’re up against ${nameOf(players, pd.rival)}.`}
        />
      )}
      {pd.phase === 'MATCHUP' && (
        <div className="bk-phone">
          <div className="bk-phone-title"><EmojiText text={pd.roundName || 'Vote!'} />{pd.isFinal ? ` · Game ${(pd.game ?? 0) + 1}` : ''}</div>
          <div className="bk-phone-sub">{nameOf(players, pd.players?.[0])} v {nameOf(players, pd.players?.[1])}. Who wrote which? Vote for the best.</div>
          {pd.prompt && <div className="player-prompt-box">&ldquo;{pd.prompt}&rdquo;</div>}
          {/* The server remembers the vote, so a refreshed phone still shows it as cast. */}
          {voted || pd.voted ? (
            <PhoneWaiting {...waitProps} title="Vote locked in ✓" detail={pd.answers?.find((a: any) => a.slot === pd.voted)?.answer} tip={pd.isFinal ? 'First to win two games takes the crown.' : 'Every vote is worth +100 to its author.'} />
          ) : (
            <div className="bk-votes">
              {pd.answers?.map((a: any) => (
                <button key={a.slot} type="button" className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', slot: a.slot })}>{a.answer}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd.phase === 'TIEBREAKER' && (
        <div className="player-waiting">
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, color: 'var(--party-red)', fontSize: '1.2rem' }}>TIE BREAKER!</div>
          {pd.answers && pd.mySide && (
            <div style={{ textAlign: 'center', fontWeight: 800 }}>Mash for &ldquo;{pd.answers.find((a: any) => a.slot === pd.mySide)?.answer}&rdquo;</div>
          )}
          <MashButton key={`tb-${pd.matchId}-${pd.game}`} sendAction={sendAction} />
        </div>
      )}
      {pd.phase === 'MATCH_RESULT' && <BracketPhoneResult pd={pd} hd={hd} players={players} step={step} />}
      {pd.phase === 'ROBBED' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          <div className="player-waiting-title bk-title">😱 Robbed!</div>
          <div className="player-waiting-sub">The best answer that lost…</div>
          {step >= 1 && (
            <div className="bk-phone-card" style={tint(players, hd.author)}>
              <div className="comedy-wait-prompt">“{hd.prompt}”</div>
              <div className="bk-phone-answer">&ldquo;{hd.answer}&rdquo;</div>
              {step >= 2 && <div className="bk-phone-by"><Who id={hd.author} players={players} /> · {hd.votes} of {pluralize(hd.totalVotes, 'vote')}</div>}
            </div>
          )}
          {step >= 2 && pd.mine && <div className="comedy-own good" role="status">That’s yours! +{hd.points}</div>}
        </div>
      )}
      {pd.phase === 'CHAMPION' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          {step < 1 ? <div className="player-waiting-title bk-title">And your champion is…</div> : (
            <>
              <Avatar id={hd.championAuthor} players={players} className="huge" />
              <div className="player-waiting-title bk-title">{pd.isChampion ? '👑 You’re the champion!' : `🏆 ${nameOf(players, hd.championAuthor)} wins the bracket!`}</div>
              {step >= 2 && (hd.road || []).map((r: Step, i: number) => (
                <div key={i} className="bk-phone-road"><b>{r.answer}</b></div>
              ))}
              {step >= 3 && pd.isChampion && <div className="comedy-own good" role="status">+{(hd.crownPoints || 0).toLocaleString()} for the crown</div>}
              {step >= 3 && !pd.isChampion && pd.myPicks > 0 && <div className="comedy-own" role="status">{pd.topPicker ? '🔮 Best judge in the room! ' : ''}You called {pluralize(pd.myPicks, 'winner')}</div>}
            </>
          )}
        </div>
      )}
    </>
  );
}
