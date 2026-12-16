'use client';

import { useEffect, useState } from 'react';

// Trivia Death's screens (Murder Hotel): on the TV the status strip, questions,
// the Killing Floor and the Final Escape; on the phone the answers and the
// Killing Floor mini-games.
// The game itself is lib/party/games/trivia-death.ts.

const LETTERS = ['A', 'B', 'C', 'D'];

/** The clock, ticking while `active` (0 until the first tick, so the first render matches the server's). */
function useNow(active: boolean, every = 100) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, every);
    return () => clearInterval(id);
  }, [active, every]);
  return now;
}

/**
 * A mini-game's clock starts after the TV's title card, so for a moment the countdown reads more
 * than the game's length. Show it capped at the length (it's under the title card meanwhile).
 */
function capTimer(secondsLeft: number | null, pct: number, duration?: number) {
  const shown = secondsLeft === null ? null : typeof duration === 'number' ? Math.min(secondsLeft, duration) : secondsLeft;
  return { shown, bar: Math.min(100, pct) };
}

const nameOf = (state: any, pid: string) => state.players?.[pid]?.name || '?';

function EscapeTrack({ state, h }: { state: any; h: any }) {
  const racers: string[] = h.escapeRacers || [];
  const needed = h.escapeStepsNeeded ?? 5;
  const moves = state.phase === 'ESCAPE_RESULTS' ? h.escapeMoves || {} : {};
  return (
    <div style={{ width: '100%', maxWidth: '760px', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      {racers.map((pid) => {
        const p = state.players?.[pid];
        const progress = h.escapeProgress?.[pid] ?? 0;
        const status = h.playerStatuses?.[pid];
        const move = moves[pid];
        const isWinner = h.winnerId === pid;
        return (
          <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ width: '120px', textAlign: 'right', fontWeight: 900, fontFamily: 'var(--party-font-display)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: isWinner ? 'var(--party-yellow)' : status === 'ghost' ? 'var(--party-purple-lt)' : 'var(--party-text)' }}>
              {isWinner ? '👑 ' : status === 'ghost' ? '👻 ' : ''}{p?.name}
            </div>
            <div style={{ position: 'relative', flex: 1, height: '44px', borderRadius: '999px', background: 'rgba(255,255,255,0.06)', border: '2px solid rgba(255,255,255,0.12)' }}>
              {Array.from({ length: needed + 1 }).map((_, i) => (
                <div key={i} style={{ position: 'absolute', top: '50%', left: `calc(${(i / needed) * 100}% * 0.9 + 4%)`, transform: 'translate(-50%, -50%)', width: i === needed ? 'auto' : '10px', height: i === needed ? 'auto' : '10px', borderRadius: '50%', background: i === needed ? 'none' : i <= progress ? 'var(--party-green)' : 'rgba(255,255,255,0.18)', fontSize: '1.6rem' }}>
                  {i === needed ? '🚪' : ''}
                </div>
              ))}
              <div
                style={{
                  position: 'absolute', top: '50%', left: `calc(${(progress / needed) * 100}% * 0.9 + 4%)`, transform: 'translate(-50%, -50%)',
                  width: '38px', height: '38px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem',
                  background: 'var(--party-surface-2, #222)', border: `3px solid ${p?.avatarColor || '#fff'}`, transition: 'left 0.9s cubic-bezier(0.34, 1.3, 0.64, 1)', zIndex: 2,
                  boxShadow: isWinner ? '0 0 18px var(--party-yellow)' : undefined,
                }}
              >
                {p?.avatar || p?.name?.charAt(0)}
              </div>
            </div>
            <div style={{ width: '64px', fontWeight: 900, fontFamily: 'var(--party-font-display)', fontSize: '1.1rem', color: !move ? 'var(--party-text-muted)' : move.delta > 0 ? 'var(--party-green)' : move.delta < 0 ? 'var(--party-red)' : 'var(--party-text-muted)' }}>
              {move ? (move.delta > 0 ? `+${move.delta}` : move.delta < 0 ? `${move.delta}` : move.answered ? '✗' : '—') : `${progress}/${needed}`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TriviaDeathHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const h = state.hostData || {};
  const { shown, bar } = capTimer(secondsLeft, pct, h.timerDuration);
  const chainsaw = state.phase === 'KILLING_FLOOR' && h.miniGame === 'reaction';
  const now = useNow(chainsaw);
  const clock = state.paused?.at ?? now;
  const revealed = chainsaw && clock > 0 && clock >= (h.revealAt ?? Infinity);
  const present = (pid: string) => !state.players?.[pid]?.left;

  return (
    <>
      {state.phase !== 'LOBBY' && h.playerStatuses && (
        <div className="host-player-status-strip">
          {state.playerOrder?.filter(present).map((pid: string) => {
            const status = h.playerStatuses[pid];
            const money = h.playerMoney?.[pid] ?? 0;
            const streak = h.ghostStreaks?.[pid] ?? 0;
            return (
              <div key={pid} className={`host-status-pill ${status}`}>
                <div className={`host-status-dot ${status}`}>{status === 'ghost' ? '👻' : status === 'escaped' ? '🚪' : state.players[pid]?.name.charAt(0)}</div>
                <span style={{ color: status === 'ghost' ? 'var(--party-purple-lt)' : status === 'escaped' ? 'var(--party-cyan)' : 'var(--party-text)' }}>{state.players[pid]?.name}</span>
                {status === 'ghost' && streak > 0 && <span style={{ fontSize: '0.7rem', color: 'var(--party-purple-lt)' }}>{streak}/3</span>}
                <span className="host-status-money">${money}</span>
              </div>
            );
          })}
        </div>
      )}

      {state.phase === 'QUESTION' && (
        <div className="host-trivia-question phase-enter center-stack" style={{ maxWidth: '820px' }}>
          <div className="host-round-indicator">
            {Array.from({ length: h.totalRounds }).map((_: any, i: number) => {
              const r = h.round;
              const pip = i < r - 1 ? 'done' : i === r - 1 ? 'current' : '';
              return <div key={i} className={`host-round-pip ${pip}`} />;
            })}
          </div>
          <div className="host-trivia-category-badge">☠️ Round {h.round} of {h.totalRounds}</div>
          {h.category && <div className="host-trivia-category">{h.category}</div>}
          <div className="host-trivia-qtext" style={h.question?.length > 140 ? { fontSize: 'clamp(1.1rem, 2.6vh, 1.6rem)', lineHeight: 1.35 } : undefined}>{h.question}</div>
          <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%', marginBottom: '1.5rem' }}>
            {h.choices?.map((c: string, idx: number) => (
              <div key={idx} className="host-trivia-choice dimmed">
                <div className="host-trivia-choice-letter">{LETTERS[idx]}</div>
                {c}
              </div>
            ))}
          </div>
          {shown !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '500px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}>
                <div className="host-timer-bar" style={{ width: `${bar}%`, background: `linear-gradient(90deg, var(--party-purple), ${bar < 30 ? 'var(--party-red)' : 'var(--party-orange)'})` }} />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace', color: bar < 30 ? 'var(--party-red)' : 'var(--party-yellow)' }}>{Math.ceil(shown)}</div>
            </div>
          )}
          <div className="host-player-status-grid">
            {Object.entries(h.playerStatuses || {}).filter(([pid]) => present(pid)).map(([pid, status]: [string, any]) => {
              const done = Boolean(state.done?.[pid]);
              return (
                <div key={pid} className="host-player-status" style={{ opacity: status === 'ghost' ? 0.55 : 1 }}>
                  <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`} style={{ borderColor: status === 'ghost' ? 'var(--party-purple-lt)' : undefined }}>
                    {done ? '✓' : status === 'ghost' ? '👻' : state.players[pid]?.name.charAt(0)}
                  </div>
                  <span>{state.players[pid]?.name}</span>
                </div>
              );
            })}
          </div>
          {h.flavor && <div style={{ marginTop: '1.5rem', fontStyle: 'italic', color: 'var(--party-text-muted)', fontSize: '0.95rem' }}>&#34;{h.flavor}&#34;</div>}
        </div>
      )}
      {state.phase === 'QUESTION_RESULTS' && (
        <div className="host-trivia-question phase-enter center-stack" style={{ maxWidth: '820px' }}>
          <div className="host-trivia-qtext" style={{ fontSize: h.question?.length > 140 ? 'clamp(1rem, 2.2vh, 1.35rem)' : 'clamp(1.5rem,3vw,2.5rem)', marginBottom: '1.5rem', opacity: 0.85 }}>{h.question}</div>
          <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%' }}>
            {h.choices?.map((c: string, idx: number) => (
              <div key={idx} className={`host-trivia-choice ${idx === h.correctAnswer ? 'correct' : 'incorrect'}`}>
                <div className="host-trivia-choice-letter">{LETTERS[idx]}</div>
                {c}
              </div>
            ))}
          </div>
          {h.explanation && (
            <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.06)', fontSize: 'clamp(1rem, 2.2vh, 1.3rem)', lineHeight: 1.4, textAlign: 'left' }}>{h.explanation}</div>
          )}
          {h.killingFloorPlayers?.length > 0 && (
            <div style={{ marginTop: '1.5rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <div style={{ color: 'var(--party-red)', fontWeight: 900, fontSize: '1.1rem', width: '100%', textAlign: 'center' }}>💀 Heading to the Killing Floor:</div>
              {h.killingFloorPlayers.map((pid: string) => (
                <div key={pid} style={{ background: 'rgba(239,68,68,0.2)', border: '2px solid var(--party-red)', borderRadius: '99px', padding: '0.3rem 1rem', fontWeight: 900, fontFamily: 'var(--party-font-display)' }}>
                  {state.players[pid]?.name}
                </div>
              ))}
            </div>
          )}
          {shown !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '300px', margin: '1.5rem auto 0' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${bar}%`, background: 'var(--party-purple-lt)' }} /></div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(shown)}</div>
            </div>
          )}
        </div>
      )}
      {state.phase === 'KILLING_FLOOR' && (
        <div className="host-killing-floor phase-enter center-stack">
          <div className="host-kf-title">THE KILLING FLOOR</div>
          <div className="host-kf-game-name">{h.miniGameName}</div>
          <div className="host-kf-subtitle">{h.miniGameSubtitle}</div>
          <div className="host-kf-players">
            {h.killingFloorPlayers?.map((pid: string) => (
              <div key={pid} className="host-kf-player">
                <div className="host-kf-avatar" style={{ borderColor: state.players[pid]?.avatarColor, color: state.players[pid]?.avatarColor }}>
                  {state.players[pid]?.avatar || state.players[pid]?.name.charAt(0)}
                </div>
                <div>{state.players[pid]?.name}</div>
                {h.miniGame === 'hotpotato' && h.hotPotatoHolder === pid && <div style={{ fontSize: '2rem', animation: 'dangerShake 0.2s infinite' }}>🎃</div>}
              </div>
            ))}
          </div>
          {h.miniGame === 'spin' && <div className="host-kf-spin-wheel">🎡</div>}
          {h.miniGame === 'math' && <div className="host-kf-math">{h.question} = ?</div>}
          {h.miniGame === 'password' && (
            <div className="host-kf-passwords">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="host-kf-password-box">🚪</div>)}</div>
          )}
          {h.miniGame === 'scramble' && <div className="host-kf-scramble">{h.scrambled}</div>}
          {h.miniGame === 'hotpotato' && (
            <div style={{ fontSize: '1.6rem', fontWeight: 900, fontFamily: 'var(--party-font-display)' }}>
              🎃 {nameOf(state, h.hotPotatoHolder)} has the coffin{h.passes ? ` · ${h.passes} pass${h.passes === 1 ? '' : 'es'}` : ''}
            </div>
          )}
          {h.miniGame === 'reaction' && (
            <div style={{ fontSize: 'clamp(3rem, 10vh, 6rem)', fontWeight: 900, fontFamily: 'var(--party-font-display)', padding: '0.5rem 2.5rem', borderRadius: '24px', margin: '1rem 0', color: '#fff', background: revealed ? 'var(--party-green)' : 'var(--party-red)', boxShadow: revealed ? '0 0 40px var(--party-green)' : '0 0 40px var(--party-red)' }}>
              {revealed ? '⚡ TAP!' : '✋ WAIT…'}
            </div>
          )}
          {h.miniGame === 'memory' && (
            <>
              <div className="host-kf-memory-grid" style={{ gridTemplateColumns: 'repeat(3, 80px)' }}>
                {h.seanceStage === 'ask'
                  ? Array.from({ length: h.tiles || 6 }).map((_, i) => <div key={i} className="host-kf-memory-tile">❔</div>)
                  : h.grid?.map((sym: string, i: number) => <div key={i} className="host-kf-memory-tile revealed">{sym}</div>)}
              </div>
              <div style={{ marginTop: '1rem', fontSize: '1.8rem', fontWeight: 900, fontFamily: 'var(--party-font-display)' }}>
                {h.seanceStage === 'ask' ? `Where was ${h.seanceTarget}?` : 'Memorize them…'}
              </div>
            </>
          )}
          {h.miniGame === 'auction' && (
            <div style={{ fontSize: '3rem', color: 'var(--party-yellow)', textShadow: 'var(--party-glow-yellow)', fontFamily: 'var(--party-font-display)', fontWeight: 900 }}>💰 BID TO SURVIVE</div>
          )}
          <div className="host-timer-bar-wrap" style={{ maxWidth: '400px', margin: '1.5rem auto 0' }}>
            <div className="host-timer-bar" style={{ width: `${bar}%`, background: 'var(--party-red)' }} />
          </div>
          {shown !== null && <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace', color: 'var(--party-red)', marginTop: '0.5rem' }}>{Math.ceil(shown)}</div>}
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginTop: '1rem', fontSize: '0.9rem' }}>&#34;{h.flavor}&#34;</div>
        </div>
      )}
      {state.phase === 'KILLING_FLOOR_RESULTS' && (
        <div className="host-killing-floor phase-enter center-stack">
          <div style={{ fontSize: 'clamp(2rem,4vw,3.5rem)', fontFamily: 'var(--party-font-display)', fontWeight: 900, marginBottom: '0.5rem' }}>
            {h.dead?.length > 0 ? '💀 The Killing Floor Claims More Souls' : '😤 Everyone Survived... This Time.'}
          </div>
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginBottom: '2rem' }}>&#34;{h.flavor}&#34;</div>
          {h.miniGame === 'math' && <div className="host-kf-math" style={{ borderColor: 'var(--party-green)', color: 'var(--party-green)', textShadow: 'none', marginBottom: '1.5rem', fontSize: '2.5rem' }}>Answer: {h.answer}</div>}
          {h.miniGame === 'password' && <div className="host-kf-math" style={{ borderColor: 'var(--party-red)', color: 'var(--party-red)', marginBottom: '1.5rem', fontSize: '2.5rem' }}>☠️ Death Door: {h.answer}</div>}
          {h.miniGame === 'scramble' && <div className="host-kf-math" style={{ borderColor: 'var(--party-green)', color: 'var(--party-green)', textShadow: 'none', marginBottom: '1.5rem' }}>The Word: {h.answer}</div>}
          {h.miniGame === 'hotpotato' && h.answer && <div style={{ marginBottom: '1.5rem', fontSize: '1.5rem', fontWeight: 900 }}>🎃 {nameOf(state, h.answer)} was holding the coffin!</div>}
          {h.miniGame === 'memory' && h.answer?.grid && (
            <div className="host-kf-memory-grid" style={{ gridTemplateColumns: 'repeat(3, 80px)', marginBottom: '1.5rem' }}>
              {h.answer.grid.map((sym: string, i: number) => (
                <div key={i} className={`host-kf-memory-tile ${i === h.answer.targetIndex ? 'matched' : ''}`} style={i === h.answer.targetIndex ? { borderColor: 'var(--party-green)', background: 'rgba(34,197,94,0.2)' } : { opacity: 0.5 }}>{sym}</div>
              ))}
            </div>
          )}
          {h.miniGame === 'auction' && h.solo && <div style={{ marginBottom: '1rem', fontSize: '1.4rem', fontWeight: 900, color: 'var(--party-yellow)' }}>The killer’s price was ${h.reserve ?? 0}</div>}
          <div className="host-kf-players">
            {h.killingFloorPlayers?.map((pid: string) => {
              const isDead = h.dead?.includes(pid);
              const detail = h.miniGame === 'auction' ? `bid $${h.answer?.[pid] ?? 0}`
                : h.miniGame === 'reaction' ? (h.answer?.[pid] === 'early' ? 'too early!' : h.answer?.[pid] === null || h.answer?.[pid] === undefined ? 'no tap' : `${h.answer[pid]} ms`)
                : h.miniGame === 'password' && h.doors?.[pid] ? `door ${h.doors[pid]}` : null;
              return (
                <div key={pid} className="host-kf-player">
                  <div className="host-kf-avatar" style={{ borderColor: isDead ? 'var(--party-red)' : 'var(--party-green)', color: isDead ? 'var(--party-red)' : 'var(--party-green)' }}>
                    {isDead ? '👻' : '✓'}
                  </div>
                  <div style={{ color: isDead ? 'var(--party-red)' : 'var(--party-green)', fontWeight: 900 }}>{state.players[pid]?.name}</div>
                  {detail && <div style={{ fontSize: '0.9rem', color: 'var(--party-text-muted)', fontWeight: 800 }}>{detail}</div>}
                  <div className={`kf-survive-badge ${isDead ? 'slain' : 'survived'}`}>{isDead ? 'SLAIN' : 'SURVIVED'}</div>
                </div>
              );
            })}
          </div>
          {shown !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '300px', margin: '1.5rem auto 0' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${bar}%`, background: 'var(--party-red)' }} /></div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(shown)}</div>
            </div>
          )}
        </div>
      )}
      {(state.phase === 'FINAL_ESCAPE' || state.phase === 'ESCAPE_RESULTS') && (
        <div className="host-trivia-question phase-enter center-stack" style={{ maxWidth: '900px', width: '100%' }}>
          <div className="host-murder-title" style={{ fontSize: 'clamp(2rem,4.5vw,3.5rem)', marginBottom: '0.25rem' }}>
            {h.winnerId ? `👑 ${h.winnerName} ESCAPED!` : '🚪 FINAL ESCAPE'}
          </div>
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginBottom: '1rem', fontSize: '0.95rem' }}>
            {h.winnerId ? `First one out of the Murder Hotel wins (+$${h.winBonus ?? 1000})` : `Right answers move you toward the door. First one out wins. · Question ${h.escapeNumber ?? 1}`}
          </div>
          {h.category && state.phase === 'FINAL_ESCAPE' && <div className="host-trivia-category">{h.category}</div>}
          {h.question && <div className="host-trivia-qtext" style={{ fontSize: 'clamp(1.3rem,2.8vw,2rem)', marginBottom: '1rem' }}>{h.question}</div>}
          {h.choices && (
            <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%', marginBottom: '1.25rem' }}>
              {h.choices.map((c: string, idx: number) => (
                <div key={idx} className={`host-trivia-choice ${state.phase === 'ESCAPE_RESULTS' ? (idx === h.correctAnswer ? 'correct' : 'incorrect') : 'dimmed'}`}>
                  <div className="host-trivia-choice-letter">{LETTERS[idx]}</div>
                  {c}
                </div>
              ))}
            </div>
          )}
          {shown !== null && state.phase === 'FINAL_ESCAPE' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '400px', width: '100%', margin: '0 auto 1.25rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${bar}%`, background: 'linear-gradient(90deg, var(--party-purple), var(--party-cyan))' }} /></div>
              <div style={{ fontSize: '1.5rem', fontWeight: 900, fontFamily: 'monospace', color: 'var(--party-cyan)' }}>{Math.ceil(shown)}</div>
            </div>
          )}
          <EscapeTrack state={state} h={h} />
          {state.phase === 'FINAL_ESCAPE' && (
            <div className="host-player-status-grid" style={{ marginTop: '1rem' }}>
              {(h.escapeRacers || []).map((pid: string) => (
                <div key={pid} className="host-player-status">
                  <div className={`host-player-status-dot ${state.done?.[pid] ? 'done' : 'waiting'}`}>{state.done?.[pid] ? '✓' : state.players[pid]?.name.charAt(0)}</div>
                  <span>{state.players[pid]?.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function TriviaDeathPhone({ state, pd, hd, paused, sendAction }: { state: any; pd: any; hd: any; paused: boolean; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [kfAnswer, setKfAnswer] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [tappedEarly, setTappedEarly] = useState(false);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setKfAnswer('');
    setInputValue('');
    setTappedEarly(false);
  }, [
    state?.phase,
    state?.data?.phase,
    state?.data?.question,
    state?.data?.mathQuestion,
    state?.data?.miniGame,
    state?.data?.seanceStage,
    state?.data?.round,
  ]);

  const onFloor = pd?.phase === 'KILLING_FLOOR' && pd.isOnFloor;
  const now = useNow(Boolean(onFloor));
  const clock = paused && state?.paused?.at ? state.paused.at : now;
  const startsAt = pd?.timerStart ?? state?.timerStart ?? 0;
  const gettingReady = Boolean(onFloor) && pd.miniGame !== 'reaction' && (clock === 0 || clock < startsAt);
  const revealAt = typeof hd?.revealAt === 'number' ? hd.revealAt : Infinity;
  const sawGreen = clock > 0 && clock >= revealAt;
  const myId = state?.me?.id;

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };

  return (
    <>
      {(pd?.phase === 'QUESTION' || pd?.phase === 'FINAL_ESCAPE') && (
        <div inert={paused} className={paused ? 'party-locked' : undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {pd.status === 'ghost' && pd.phase === 'QUESTION' && (
            <div className="player-ghost-streak">
              <span>👻</span>
              {[0, 1, 2].map((i) => (
                <div key={i} className={`player-ghost-pip ${(pd.ghostStreak || 0) > i ? 'filled' : ''}`} />
              ))}
              <span style={{ fontSize: '0.85rem', marginLeft: '0.25rem' }}>to resurrect</span>
            </div>
          )}
          {pd.status === 'alive' && pd.phase === 'QUESTION' && (
            <div style={{ textAlign: 'center', marginBottom: '0.75rem', color: 'var(--party-green)', fontWeight: 900, fontSize: '0.9rem' }}>Alive • ${pd.money ?? 0}</div>
          )}
          {pd.phase === 'FINAL_ESCAPE' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', marginBottom: '0.75rem' }} aria-label={`${pd.escapeProgress} of ${pd.escapeStepsNeeded} steps`}>
              {Array.from({ length: pd.escapeStepsNeeded || 5 }).map((_, i) => (
                <div key={i} style={{ width: '22px', height: '22px', borderRadius: '50%', background: i < (pd.escapeProgress || 0) ? 'var(--party-green)' : 'rgba(255,255,255,0.12)' }} />
              ))}
              <span style={{ fontSize: '1.4rem' }}>🚪</span>
            </div>
          )}
          {pd.category && <div style={{ textAlign: 'center', fontSize: '0.7rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: '0.5rem' }}>{pd.category}</div>}
          <div className="player-prompt-text" style={{ marginBottom: '1rem', textAlign: 'center' }}>{pd.question}</div>

          {pd.phase === 'FINAL_ESCAPE' && pd.allowDoubleDown && !voted && (
            <div style={{ background: 'rgba(239,64,64,0.1)', border: '2px solid var(--party-red)', padding: '0.75rem', borderRadius: '12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <input type="checkbox" id="doubleDown" checked={inputValue === 'true'} onChange={(e) => setInputValue(e.target.checked ? 'true' : '')} style={{ width: '1.5rem', height: '1.5rem', accentColor: 'var(--party-red)' }} />
              <label htmlFor="doubleDown" style={{ color: 'var(--party-red)', fontWeight: 900, cursor: 'pointer' }}>DOUBLE DOWN (+2 / −2 steps)</label>
            </div>
          )}

          {voted ? (
            <div className="player-waiting"><div className="player-waiting-title">Answered!</div><div className="player-waiting-sub">Waiting for other players…</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {pd.choices?.map((c: string, idx: number) => (
                <button key={idx} className="player-trivia-choice" onClick={() => submitOnce({
                  type: pd.phase === 'FINAL_ESCAPE' ? 'SUBMIT_ESCAPE_ANSWER' : 'SUBMIT_TRIVIA_ANSWER',
                  answer: idx,
                  doubleDown: inputValue === 'true',
                })}>
                  <div className="host-trivia-choice-letter">{LETTERS[idx]}</div> {c}
                </button>
              ))}
            </div>
          )}
          {pd.flavor && <div className="player-flavor-msg" style={{ marginTop: '1rem' }}>{pd.flavor}</div>}
        </div>
      )}
      {pd?.phase === 'QUESTION_RESULTS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ textAlign: 'center', fontSize: '1.35rem', fontWeight: 900, color: pd.correct ? 'var(--party-green)' : 'var(--party-red)' }}>
            {pd.correct ? '✅ Correct!' : pd.going_to_killing_floor ? '💀 WRONG! To the Killing Floor!' : '❌ Wrong!'}
          </div>
          {hd.question && <div className="player-prompt-text" style={{ textAlign: 'center', fontSize: '1rem' }}>{hd.question}</div>}
          {hd.choices && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {hd.choices.map((c: string, idx: number) => (
                <div
                  key={idx}
                  style={{
                    padding: '0.65rem 0.9rem',
                    borderRadius: '12px',
                    fontWeight: 800,
                    border: `2px solid ${idx === hd.correctAnswer ? 'var(--party-green)' : 'var(--party-border)'}`,
                    background: idx === hd.correctAnswer ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255,255,255,0.03)',
                    opacity: idx === hd.correctAnswer ? 1 : 0.55,
                  }}
                >
                  {LETTERS[idx]}. {c} {idx === hd.correctAnswer ? '✓' : ''}
                </div>
              ))}
            </div>
          )}
          {pd.explanation && <div style={{ padding: '0.65rem 0.9rem', borderRadius: '12px', background: 'rgba(255,255,255,0.06)', fontSize: '0.95rem', lineHeight: 1.4 }}>{pd.explanation}</div>}
          {hd.killingFloorPlayers?.length > 0 && (
            <div style={{ textAlign: 'center', color: 'var(--party-red)', fontWeight: 800, fontSize: '0.9rem', marginTop: '0.25rem' }}>
              💀 On the Killing Floor: {hd.killingFloorPlayers.map((pid: string) => state.players[pid]?.name).join(', ')}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'KILLING_FLOOR' && (
        <div inert={paused} className={paused ? 'party-locked' : undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          {pd.isOnFloor ? (
            <>
              <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.3rem', color: 'var(--party-red)', textAlign: 'center', marginBottom: '0.5rem' }}>THE KILLING FLOOR</div>
              <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.1rem', color: '#fca5a5', marginBottom: '1.5rem', textAlign: 'center' }}>{pd.miniGameName}</div>
              {gettingReady ? (
                <div className="player-waiting">
                  <div style={{ fontSize: '3rem' }}>😰</div>
                  <div className="player-waiting-title">Get ready…</div>
                  {clock > 0 && <div className="player-waiting-sub">Starting in {Math.max(1, Math.ceil((startsAt - clock) / 1000))}</div>}
                </div>
              ) : (
                <>
                  {pd.miniGame === 'spin' && (
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '5rem', marginBottom: '1rem', animation: 'spin 2s linear infinite' }}>🎡</div>
                      <div style={{ color: 'var(--party-text-muted)', fontStyle: 'italic' }}>The wheel decides. Watch the TV…</div>
                    </div>
                  )}
                  {pd.miniGame === 'math' && (
                    <div style={{ width: '100%' }}>
                      <div className="host-kf-math" style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>{pd.mathQuestion} = ?</div>
                      <div className="player-numpad">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => <button key={n} onClick={() => setKfAnswer(kfAnswer + n)} className="player-numpad-btn">{n}</button>)}
                        <button className="party-btn party-btn-outline" onClick={() => setKfAnswer('')}>CLR</button>
                        <button className="party-btn party-btn-primary" disabled={voted || !kfAnswer} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: kfAnswer })}>GO</button>
                      </div>
                      <div style={{ textAlign: 'center', fontSize: '2rem', fontFamily: 'monospace', marginTop: '1rem' }}>{kfAnswer || '_'}</div>
                    </div>
                  )}
                  {pd.miniGame === 'password' && (
                    <div style={{ width: '100%' }}>
                      <div style={{ textAlign: 'center', marginBottom: '1.5rem', color: 'var(--party-text-muted)', fontStyle: 'italic' }}>One door hides the killer. Don’t pick one and the killer picks for you.</div>
                      {voted ? (
                        <div className="player-waiting"><div className="player-waiting-title">Door chosen…</div></div>
                      ) : (
                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} className="player-numpad-btn" style={{ width: '64px', height: '64px', fontSize: '1.75rem' }} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: n })}>🚪</button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {pd.miniGame === 'scramble' && (
                    <div style={{ width: '100%' }}>
                      <div className="host-kf-scramble" style={{ fontSize: '2.5rem', textAlign: 'center' }}>{pd.scrambled}</div>
                      <div style={{ textAlign: 'center', marginBottom: '1rem', color: 'var(--party-text-muted)', fontSize: '0.9rem' }}>Unscramble this word</div>
                      <div className="player-answer-row">
                        <input type="text" className="party-input" value={kfAnswer} onChange={(e) => setKfAnswer(e.target.value.toUpperCase())} placeholder="TYPE WORD..." maxLength={10} style={{ textTransform: 'uppercase', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.2em' }} />
                        <button disabled={voted || !kfAnswer} className="party-btn party-btn-primary" onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: kfAnswer.toUpperCase() })}>GO</button>
                      </div>
                    </div>
                  )}
                  {pd.miniGame === 'hotpotato' && (
                    <div style={{ textAlign: 'center', width: '100%' }}>
                      {pd.isHolder ? (
                        <button className="party-btn party-btn-primary" style={{ fontSize: '2rem', padding: '2rem 3rem', background: 'var(--party-red)', borderColor: 'var(--party-red)' }} onClick={() => sendAction({ type: 'SUBMIT_KILLING_FLOOR_ANSWER' })}>
                          🎃 PASS!
                        </button>
                      ) : (
                        <div className="player-waiting"><div style={{ fontSize: '3rem' }}>😰</div><div>{nameOf(state, pd.hotPotatoHolder)} has the coffin…</div></div>
                      )}
                    </div>
                  )}
                  {pd.miniGame === 'reaction' && (
                    <div style={{ textAlign: 'center', width: '100%' }}>
                      {!voted ? (
                        <button
                          type="button"
                          onClick={() => { setTappedEarly(!sawGreen); submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER' }); }}
                          style={{ width: '100%', minHeight: '45vh', borderRadius: '24px', border: 'none', fontSize: '2.6rem', fontWeight: 900, fontFamily: 'var(--party-font-display)', color: '#fff', background: sawGreen ? 'var(--party-green)' : 'var(--party-red)', boxShadow: sawGreen ? '0 0 30px var(--party-green)' : 'none', touchAction: 'manipulation' }}
                        >
                          {sawGreen ? '⚡ TAP!' : '✋ WAIT…'}
                        </button>
                      ) : (
                        <div className="player-waiting">
                          <div className="player-waiting-title" style={{ color: tappedEarly ? 'var(--party-red)' : undefined }}>{tappedEarly ? 'Too early!' : 'Tapped!'}</div>
                          <div className="player-waiting-sub">{tappedEarly ? 'The chainsaw was still waiting…' : 'Waiting for the others…'}</div>
                        </div>
                      )}
                      {!voted && <div style={{ marginTop: '0.75rem', color: 'var(--party-text-muted)', fontSize: '0.9rem' }}>{pd.solo ? 'Tap within a second of the green.' : 'Tap on green. Too early or slowest dies.'}</div>}
                    </div>
                  )}
                  {pd.miniGame === 'memory' && (
                    <div style={{ textAlign: 'center', width: '100%' }}>
                      {pd.seanceStage === 'ask' ? (
                        <>
                          <div style={{ marginBottom: '1rem', fontSize: '1.4rem', fontWeight: 900 }}>Where was {pd.seanceTarget}?</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 72px)', gap: '0.6rem', justifyContent: 'center' }}>
                            {Array.from({ length: pd.tiles || 6 }).map((_, i) => (
                              <button key={i} type="button" disabled={voted} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: i })} aria-label={`Tile ${i + 1}`}
                                style={{ height: '72px', borderRadius: '12px', border: '2px solid var(--party-purple-lt)', background: 'rgba(167,139,250,0.12)', color: '#fff', fontSize: '1.6rem', fontWeight: 900 }}>
                                ❔
                              </button>
                            ))}
                          </div>
                          {voted && <div className="player-waiting-sub" style={{ marginTop: '1rem' }}>Locked in…</div>}
                        </>
                      ) : (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 72px)', gap: '0.6rem', justifyContent: 'center', marginBottom: '1rem' }}>
                            {(hd.grid || pd.grid || []).map((sym: string, i: number) => (
                              <div key={i} style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid var(--party-border)', borderRadius: '12px', height: '72px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem' }}>{sym}</div>
                            ))}
                          </div>
                          <div style={{ color: 'var(--party-text-muted)', fontSize: '0.95rem' }}>Memorize where each symbol is…</div>
                        </>
                      )}
                    </div>
                  )}
                  {pd.miniGame === 'auction' && (
                    <div style={{ width: '100%' }}>
                      <div style={{ textAlign: 'center', marginBottom: '0.5rem', color: 'var(--party-yellow)', fontWeight: 900, fontSize: '1.1rem' }}>💰 Bid to Survive</div>
                      <div style={{ textAlign: 'center', marginBottom: '1rem', color: 'var(--party-text-muted)', fontSize: '0.85rem' }}>
                        {pd.solo ? 'The killer has a secret price. Bid at least that much to live. Your bid is spent.' : 'Lowest bidder dies (if all bids tie, the killer picks one). All bids are spent.'}
                      </div>
                      <div style={{ textAlign: 'center', marginBottom: '1rem', fontWeight: 900 }}>Your cash: ${pd.maxBid}</div>
                      {voted ? (
                        <div className="player-waiting"><div className="player-waiting-title">Bid placed</div></div>
                      ) : (
                        <>
                          <div className="player-numpad">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => <button key={n} onClick={() => setKfAnswer(kfAnswer + n)} className="player-numpad-btn">{n}</button>)}
                            <button className="player-numpad-btn" onClick={() => setKfAnswer('')} style={{ fontSize: '0.9rem' }}>CLR</button>
                            <button className="player-numpad-btn" style={{ background: 'var(--party-yellow)', borderColor: 'var(--party-yellow)', color: '#000' }}
                              onClick={() => { const bid = Math.min(parseInt(kfAnswer) || 0, pd.maxBid); submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: bid }); }}>BID</button>
                          </div>
                          <div style={{ textAlign: 'center', fontSize: '2rem', fontFamily: 'monospace', marginTop: '0.75rem', color: 'var(--party-yellow)' }}>${kfAnswer || '0'}</div>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="player-waiting">
              <div style={{ fontSize: '3rem' }}>💀</div>
              <div className="player-waiting-title">You Are Safe!</div>
              <div className="player-waiting-sub">{hd.miniGameName || 'The Killing Floor'}: {hd.killingFloorPlayers?.map((pid: string) => state.players[pid]?.name).join(', ')}</div>
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'KILLING_FLOOR_RESULTS' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          {pd.isOnFloor ? (
            <>
              <div style={{ fontSize: '3.5rem' }}>{pd.isDead ? '💀' : '🎉'}</div>
              <div className="player-waiting-title" style={{ color: pd.isDead ? 'var(--party-red)' : 'var(--party-green)' }}>
                {pd.isDead ? 'You have been slain...' : 'You survived!'}
              </div>
              {hd.miniGame === 'reaction' && myId && hd.answer && (
                <div className="player-waiting-sub">{hd.answer[myId] === 'early' ? 'You tapped too early.' : typeof hd.answer[myId] === 'number' ? `Your reaction: ${hd.answer[myId]} ms` : 'You never tapped.'}</div>
              )}
              {hd.miniGame === 'auction' && hd.reserve !== undefined && <div className="player-waiting-sub">The killer’s price was ${hd.reserve}.</div>}
            </>
          ) : (
            <div className="player-waiting-title">Killing Floor Results</div>
          )}
          {hd.killingFloorPlayers && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center', marginTop: '0.5rem' }}>
              {hd.killingFloorPlayers.map((pid: string) => {
                const dead = hd.dead?.includes(pid);
                return (
                  <span key={pid} style={{ padding: '0.35rem 0.85rem', borderRadius: '999px', fontWeight: 800, border: `2px solid ${dead ? 'var(--party-red)' : 'var(--party-green)'}`, color: dead ? 'var(--party-red)' : 'var(--party-green)' }}>
                    {dead ? '👻' : '✓'} {state.players[pid]?.name}: {dead ? 'SLAIN' : 'SURVIVED'}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'ESCAPE_RESULTS' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          {pd.winnerName ? (
            <>
              <div style={{ fontSize: '3.5rem' }}>👑</div>
              <div className="player-waiting-title">{pd.winnerName} escaped and wins!</div>
            </>
          ) : (
            <div className="player-waiting-title" style={{ color: pd.correct ? 'var(--party-green)' : 'var(--party-red)' }}>
              {pd.correct ? `✅ Right! +${pd.delta} step${pd.delta === 1 ? '' : 's'}` : !pd.answered ? '⏰ No answer' : pd.delta < 0 ? `❌ Wrong! ${pd.delta} steps` : '❌ Wrong!'}
            </div>
          )}
          {pd.choices && pd.correctAnswer !== null && pd.correctAnswer !== undefined && (
            <div className="player-waiting-sub">Answer: {LETTERS[pd.correctAnswer]}. {pd.choices[pd.correctAnswer]}</div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            {Array.from({ length: pd.escapeStepsNeeded || 5 }).map((_, i) => (
              <div key={i} style={{ width: '22px', height: '22px', borderRadius: '50%', background: i < (pd.escapeProgress || 0) ? 'var(--party-green)' : 'rgba(255,255,255,0.12)' }} />
            ))}
            <span style={{ fontSize: '1.4rem' }}>🚪</span>
          </div>
        </div>
      )}
      {pd?.phase === 'ESCAPED' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          <div style={{ fontSize: '4rem' }}>🚪👑</div>
          <div className="player-waiting-title" style={{ color: 'var(--party-yellow)', fontSize: '1.8rem' }}>YOU ESCAPED!</div>
          <div className="player-waiting-sub">First out of the Murder Hotel. You win{pd.bonus ? ` (+$${pd.bonus})` : ''}!</div>
        </div>
      )}
    </>
  );
}
