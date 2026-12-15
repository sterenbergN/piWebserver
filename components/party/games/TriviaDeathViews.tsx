'use client';

import { useEffect, useState } from 'react';

// Trivia Death's screens (Murder Hotel): on the TV the status strip, questions,
// the Killing Floor and the Final Escape; on the phone the answers and the
// Killing Floor mini-games.
// The game itself is lib/party/games/trivia-death.ts.

export function TriviaDeathHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  return (
    <>
      {state.phase !== 'LOBBY' && state.hostData?.playerStatuses && (
        <div className="host-player-status-strip">
          {state.playerOrder?.map((pid: string) => {
            const status = state.hostData.playerStatuses[pid];
            const money = state.hostData.playerMoney?.[pid] ?? 0;
            const streak = state.hostData.ghostStreaks?.[pid] ?? 0;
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
            {Array.from({ length: state.hostData.totalRounds }).map((_: any, i: number) => {
              const r = state.hostData.round;
              const pip = i < r - 1 ? 'done' : i === r - 1 ? 'current' : '';
              return <div key={i} className={`host-round-pip ${pip}`} />;
            })}
          </div>
          <div className="host-trivia-category-badge">☠️ Round {state.hostData.round} of {state.hostData.totalRounds}</div>
          {state.hostData.category && <div className="host-trivia-category">{state.hostData.category}</div>}
          <div className="host-trivia-qtext" style={state.hostData.question?.length > 140 ? { fontSize: 'clamp(1.1rem, 2.6vh, 1.6rem)', lineHeight: 1.35 } : undefined}>{state.hostData.question}</div>
          <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%', marginBottom: '1.5rem' }}>
            {state.hostData.choices?.map((c: string, idx: number) => (
              <div key={idx} className="host-trivia-choice dimmed">
                <div className="host-trivia-choice-letter">{['A','B','C','D'][idx]}</div>
                {c}
              </div>
            ))}
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '500px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}>
                <div className="host-timer-bar" style={{ width: `${pct}%`, background: `linear-gradient(90deg, var(--party-purple), ${pct < 30 ? 'var(--party-red)' : 'var(--party-orange)'})` }} />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace', color: pct < 30 ? 'var(--party-red)' : 'var(--party-yellow)' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
          <div className="host-player-status-grid">
            {Object.entries(state.hostData.playerStatuses || {}).map(([pid, status]: [string, any]) => {
              const done = state.gameData?.currentAnswers?.[pid] !== null && state.gameData?.currentAnswers?.[pid] !== undefined;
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
          {state.hostData.flavor && <div style={{ marginTop: '1.5rem', fontStyle: 'italic', color: 'var(--party-text-muted)', fontSize: '0.95rem' }}>&#34;{state.hostData.flavor}&#34;</div>}
        </div>
      )}
      {state.phase === 'QUESTION_RESULTS' && (
        <div className="host-trivia-question phase-enter center-stack" style={{ maxWidth: '820px' }}>
          <div className="host-trivia-qtext" style={{ fontSize: state.hostData.question?.length > 140 ? 'clamp(1rem, 2.2vh, 1.35rem)' : 'clamp(1.5rem,3vw,2.5rem)', marginBottom: '1.5rem', opacity: 0.85 }}>{state.hostData.question}</div>
          <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%' }}>
            {state.hostData.choices?.map((c: string, idx: number) => (
              <div key={idx} className={`host-trivia-choice ${idx === state.hostData.correctAnswer ? 'correct' : 'incorrect'}`}>
                <div className="host-trivia-choice-letter">{['A','B','C','D'][idx]}</div>
                {c}
              </div>
            ))}
          </div>
          {state.hostData.explanation && (
            <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.06)', fontSize: 'clamp(1rem, 2.2vh, 1.3rem)', lineHeight: 1.4, textAlign: 'left' }}>{state.hostData.explanation}</div>
          )}
          {state.hostData.killingFloorPlayers?.length > 0 && (
            <div style={{ marginTop: '1.5rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <div style={{ color: 'var(--party-red)', fontWeight: 900, fontSize: '1.1rem', width: '100%', textAlign: 'center' }}>💀 Heading to the Killing Floor:</div>
              {state.hostData.killingFloorPlayers.map((pid: string) => (
                <div key={pid} style={{ background: 'rgba(239,68,68,0.2)', border: '2px solid var(--party-red)', borderRadius: '99px', padding: '0.3rem 1rem', fontWeight: 900, fontFamily: 'var(--party-font-display)' }}>
                  {state.players[pid]?.name}
                </div>
              ))}
            </div>
          )}
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '300px', margin: '1.5rem auto 0' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-purple-lt)' }} /></div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
        </div>
      )}
      {state.phase === 'KILLING_FLOOR' && (
        <div className="host-killing-floor phase-enter center-stack">
          <div className="host-kf-title">THE KILLING FLOOR</div>
          <div className="host-kf-game-name">{state.hostData.miniGameName}</div>
          <div className="host-kf-subtitle">{state.hostData.miniGameSubtitle}</div>
          <div className="host-kf-players">
            {state.hostData.killingFloorPlayers?.map((pid: string) => (
              <div key={pid} className="host-kf-player">
                <div className="host-kf-avatar" style={{ borderColor: state.players[pid]?.avatarColor, color: state.players[pid]?.avatarColor }}>
                  {state.players[pid]?.avatar || state.players[pid]?.name.charAt(0)}
                </div>
                <div>{state.players[pid]?.name}</div>
              </div>
            ))}
          </div>
          {state.hostData.miniGame === 'spin' && <div className="host-kf-spin-wheel">🎡</div>}
          {state.hostData.miniGame === 'math' && <div className="host-kf-math">{state.hostData.question} = ?</div>}
          {state.hostData.miniGame === 'password' && (
            <div className="host-kf-passwords">{[1,2,3,4,5].map(n => <div key={n} className="host-kf-password-box">🚪</div>)}</div>
          )}
          {state.hostData.miniGame === 'scramble' && <div className="host-kf-scramble">{state.hostData.scrambled}</div>}
          {state.hostData.miniGame === 'hotpotato' && <div style={{ fontSize: '5rem', animation: 'dangerShake 0.2s infinite' }}>🎃</div>}
          {state.hostData.miniGame === 'reaction' && <div className="host-kf-danger-zone">⚡</div>}
          {state.hostData.miniGame === 'memory' && (
            <div className="host-kf-memory-grid" style={{ gridTemplateColumns: 'repeat(3, 80px)' }}>
              {state.hostData.grid?.map((sym: string, i: number) => (
                <div key={i} className="host-kf-memory-tile revealed">{sym}</div>
              ))}
            </div>
          )}
          {state.hostData.miniGame === 'auction' && (
            <div style={{ fontSize: '3rem', color: 'var(--party-yellow)', textShadow: 'var(--party-glow-yellow)', fontFamily: 'var(--party-font-display)', fontWeight: 900 }}>💰 BID TO SURVIVE</div>
          )}
          <div className="host-timer-bar-wrap" style={{ maxWidth: '400px', margin: '1.5rem auto 0' }}>
            <div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-red)' }} />
          </div>
          {secondsLeft !== null && <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace', color: 'var(--party-red)', marginTop: '0.5rem' }}>{Math.ceil(secondsLeft)}</div>}
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginTop: '1rem', fontSize: '0.9rem' }}>"{state.hostData.flavor}"</div>
        </div>
      )}
      {state.phase === 'KILLING_FLOOR_RESULTS' && (
        <div className="host-killing-floor phase-enter center-stack">
          <div style={{ fontSize: 'clamp(2rem,4vw,3.5rem)', fontFamily: 'var(--party-font-display)', fontWeight: 900, marginBottom: '0.5rem' }}>
            {state.hostData.dead?.length > 0 ? '💀 The Killing Floor Claims More Souls' : '😤 Everyone Survived... This Time.'}
          </div>
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginBottom: '2rem' }}>"{state.hostData.flavor}"</div>
          {state.hostData.miniGame === 'math' && <div className="host-kf-math" style={{ borderColor: 'var(--party-green)', color: 'var(--party-green)', textShadow: 'none', marginBottom: '1.5rem', fontSize: '2.5rem' }}>Answer: {state.hostData.answer}</div>}
          {state.hostData.miniGame === 'password' && <div className="host-kf-math" style={{ borderColor: 'var(--party-red)', color: 'var(--party-red)', marginBottom: '1.5rem', fontSize: '2.5rem' }}>☠️ Death Door: {state.hostData.answer}</div>}
          {state.hostData.miniGame === 'scramble' && <div className="host-kf-math" style={{ borderColor: 'var(--party-green)', color: 'var(--party-green)', textShadow: 'none', marginBottom: '1.5rem' }}>The Word: {state.hostData.answer}</div>}
          {state.hostData.miniGame === 'hotpotato' && <div style={{ marginBottom: '1.5rem', fontSize: '1.5rem', fontWeight: 900 }}>🎃 {state.players[state.hostData.answer as string]?.name} was holding the coffin!</div>}
          <div className="host-kf-players">
            {state.hostData.killingFloorPlayers?.map((pid: string) => {
              const isDead = state.hostData.dead?.includes(pid);
              return (
                <div key={pid} className="host-kf-player">
                  <div className="host-kf-avatar" style={{ borderColor: isDead ? 'var(--party-red)' : 'var(--party-green)', color: isDead ? 'var(--party-red)' : 'var(--party-green)' }}>
                    {isDead ? '👻' : '✓'}
                  </div>
                  <div style={{ color: isDead ? 'var(--party-red)' : 'var(--party-green)', fontWeight: 900 }}>{state.players[pid]?.name}</div>
                  <div className={`kf-survive-badge ${isDead ? 'slain' : 'survived'}`}>{isDead ? 'SLAIN' : 'SURVIVED'}</div>
                </div>
              );
            })}
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '300px', margin: '1.5rem auto 0' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-red)' }} /></div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
        </div>
      )}
      {state.phase === 'FINAL_ESCAPE' && (
        <div className="host-trivia-question phase-enter center-stack" style={{ maxWidth: '820px' }}>
          <div className="host-murder-title" style={{ fontSize: 'clamp(2.5rem,5vw,4rem)', marginBottom: '0.5rem' }}>🚪 FINAL ESCAPE</div>
          <div style={{ fontStyle: 'italic', color: 'var(--party-text-muted)', marginBottom: '1.5rem', fontSize: '0.95rem' }}>Answer correctly to escape the Murder Hotel!</div>
          {state.hostData.category && <div className="host-trivia-category">{state.hostData.category}</div>}
          <div className="host-trivia-qtext" style={{ fontSize: 'clamp(1.4rem,3vw,2.2rem)', marginBottom: '1.5rem' }}>{state.hostData.question}</div>
          <div className="host-trivia-choices" style={{ maxWidth: '800px', width: '100%', marginBottom: '1.5rem' }}>
            {state.hostData.choices?.map((c: string, idx: number) => (
              <div key={idx} className="host-trivia-choice dimmed">
                <div className="host-trivia-choice-letter">{['A','B','C','D'][idx]}</div>
                {c}
              </div>
            ))}
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', maxWidth: '400px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--party-purple), var(--party-cyan))' }} /></div>
              <div style={{ fontSize: '1.5rem', fontWeight: 900, fontFamily: 'monospace', color: 'var(--party-cyan)' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
          <div className="host-escape-track">
            {state.playerOrder?.map((pid: string) => {
              const status = state.hostData.playerStatuses?.[pid];
              const progress = state.hostData.escapeProgress?.[pid] ?? 0;
              const needed = state.hostData.escapeStepsNeeded ?? 4;
              const pctEsc = status === 'escaped' ? 100 : Math.min(99, (progress / needed) * 100);
              const fillClass = status === 'escaped' ? 'escaped-fill' : status === 'ghost' ? 'ghost-fill' : 'alive-fill';
              return (
                <div key={pid} className="host-escape-player-row">
                  <div className="host-escape-label">{status === 'ghost' ? '👻' : status === 'escaped' ? '🚪' : ''} {state.players[pid]?.name}</div>
                  <div className="host-escape-bar-bg">
                    <div className={`host-escape-bar-fill ${fillClass}`} style={{ width: `${pctEsc}%` }} />
                  </div>
                  <div className="host-escape-steps">{status === 'escaped' ? '✓' : `${progress}/${needed}`}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export function TriviaDeathPhone({ state, pd, hd, paused, sendAction }: { state: any; pd: any; hd: any; paused: boolean; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [kfAnswer, setKfAnswer] = useState('');
  const [inputValue, setInputValue] = useState('');

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setKfAnswer('');
    setInputValue('');
  }, [
    state?.phase,
    state?.data?.phase,
    state?.data?.question,
    state?.data?.prompt,
    state?.data?.clue,
    state?.data?.mathQuestion,
    state?.data?.miniGame,
    state?.data?.propBet,
    state?.data?.round,
  ]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };

  return (
    <>
      {(pd?.phase === 'QUESTION' || pd?.phase === 'FINAL_ESCAPE') && (
        <div inert={paused} className={paused ? 'party-locked' : undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {pd.status === 'ghost' && (
            <div className="player-ghost-streak">
              <span>👻</span>
              {[0,1,2].map(i => (
                <div key={i} className={`player-ghost-pip ${(pd.ghostStreak || 0) > i ? 'filled' : ''}`} />
              ))}
              <span style={{ fontSize: '0.85rem', marginLeft: '0.25rem' }}>to resurrect</span>
            </div>
          )}
          {pd.status === 'alive' && (
            <div style={{ textAlign: 'center', marginBottom: '0.75rem', color: 'var(--party-green)', fontWeight: 900, fontSize: '0.9rem' }}>Alive • ${pd.money ?? 0}</div>
          )}
          {pd.category && <div style={{ textAlign: 'center', fontSize: '0.7rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: '0.5rem' }}>{pd.category}</div>}
          <div className="player-prompt-text" style={{ marginBottom: '1rem', textAlign: 'center' }}>{pd.question}</div>

          {pd.phase === 'FINAL_ESCAPE' && pd.allowDoubleDown && !voted && (
            <div style={{ background: 'rgba(239,64,64,0.1)', border: '2px solid var(--party-red)', padding: '0.75rem', borderRadius: '12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <input type="checkbox" id="doubleDown" checked={inputValue === 'true'} onChange={e => setInputValue(e.target.checked ? 'true' : '')} style={{ width: '1.5rem', height: '1.5rem', accentColor: 'var(--party-red)' }} />
              <label htmlFor="doubleDown" style={{ color: 'var(--party-red)', fontWeight: 900, cursor: 'pointer' }}>DOUBLE DOWN (+2 / -2)</label>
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
                  <div className="host-trivia-choice-letter">{['A','B','C','D'][idx]}</div> {c}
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
                  {['A','B','C','D'][idx]}. {c} {idx === hd.correctAnswer ? '✓' : ''}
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
              {pd.miniGame === 'spin' && <div style={{ fontSize: '5rem', marginBottom: '1rem', animation: 'spin 2s linear infinite' }}>🎡</div>}
              {pd.miniGame === 'math' && (
                <div style={{ width: '100%' }}>
                  <div className="host-kf-math" style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>{pd.mathQuestion} = ?</div>
                  <div className="player-numpad">
                    {[1,2,3,4,5,6,7,8,9,0].map(n => <button key={n} onClick={() => setKfAnswer(kfAnswer + n)} className="player-numpad-btn">{n}</button>)}
                    <button className="party-btn party-btn-outline" onClick={() => setKfAnswer('')}>CLR</button>
                    <button className="party-btn party-btn-primary" disabled={voted || !kfAnswer} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: kfAnswer })}>GO</button>
                  </div>
                  <div style={{ textAlign: 'center', fontSize: '2rem', fontFamily: 'monospace', marginTop: '1rem' }}>{kfAnswer || '_'}</div>
                </div>
              )}
              {pd.miniGame === 'password' && (
                <div style={{ width: '100%' }}>
                  <div style={{ textAlign: 'center', marginBottom: '1.5rem', color: 'var(--party-text-muted)', fontStyle: 'italic' }}>Choose a door... one leads to safety.</div>
                  <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                    {[1,2,3,4,5].map(n => (
                      <button key={n} disabled={voted} className="player-numpad-btn" style={{ width: '64px', height: '64px', fontSize: '1.75rem' }} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: n })}>🚪</button>
                    ))}
                  </div>
                </div>
              )}
              {pd.miniGame === 'scramble' && (
                <div style={{ width: '100%' }}>
                  <div className="host-kf-scramble" style={{ fontSize: '2.5rem', textAlign: 'center' }}>{pd.scrambled}</div>
                  <div style={{ textAlign: 'center', marginBottom: '1rem', color: 'var(--party-text-muted)', fontSize: '0.9rem' }}>Unscramble this word</div>
                  <div className="player-answer-row">
                    <input type="text" className="party-input" value={kfAnswer} onChange={e => setKfAnswer(e.target.value.toUpperCase())} placeholder="TYPE WORD..." maxLength={10} style={{ textTransform: 'uppercase', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.2em' }} />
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
                    <div className="player-waiting"><div style={{ fontSize: '3rem' }}>😰</div><div>Waiting for pass...</div></div>
                  )}
                </div>
              )}
              {pd.miniGame === 'reaction' && (
                <div style={{ textAlign: 'center', width: '100%' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '1rem', color: 'var(--party-text-muted)' }}>Get Ready...</div>
                  {!voted ? (
                    <button className="party-btn party-btn-primary" style={{ fontSize: '2rem', padding: '2rem 3rem' }} onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER' })}>⚡ TAP!</button>
                  ) : (
                    <div className="player-waiting"><div className="player-waiting-title">Tapped!</div></div>
                  )}
                </div>
              )}
              {pd.miniGame === 'memory' && (
                <div style={{ textAlign: 'center', width: '100%' }}>
                  {(pd.grid || hd.grid) && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 56px)', gap: '0.4rem', justifyContent: 'center', marginBottom: '1rem' }}>
                      {(pd.grid || hd.grid).map((sym: string, i: number) => (
                        <div key={i} style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid var(--party-border)', borderRadius: '8px', height: '56px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem' }}>{sym}</div>
                      ))}
                    </div>
                  )}
                  <div style={{ marginBottom: '1rem', color: 'var(--party-text-muted)', fontSize: '0.9rem' }}>Type the FIRST symbol you saw</div>
                  <div className="player-answer-row">
                    <input type="text" className="party-input" value={kfAnswer} onChange={e => setKfAnswer(e.target.value)} placeholder="e.g. 🦇" maxLength={8} style={{ textAlign: 'center', fontSize: '2rem' }} />
                    <button disabled={voted || !kfAnswer} className="party-btn party-btn-primary" onClick={() => submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: kfAnswer })}>GO</button>
                  </div>
                </div>
              )}
              {pd.miniGame === 'auction' && (
                <div style={{ width: '100%' }}>
                  <div style={{ textAlign: 'center', marginBottom: '0.5rem', color: 'var(--party-yellow)', fontWeight: 900, fontSize: '1.1rem' }}>💰 Bid to Survive</div>
                  <div style={{ textAlign: 'center', marginBottom: '1rem', color: 'var(--party-text-muted)', fontSize: '0.85rem' }}>Lowest bidder dies. All bids are spent.</div>
                  <div style={{ textAlign: 'center', marginBottom: '1rem', fontWeight: 900 }}>Your cash: ${pd.maxBid}</div>
                  <div className="player-numpad">
                    {[1,2,3,4,5,6,7,8,9,0].map(n => <button key={n} onClick={() => setKfAnswer(kfAnswer + n)} className="player-numpad-btn">{n}</button>)}
                    <button className="player-numpad-btn" onClick={() => setKfAnswer('')} style={{ fontSize: '0.9rem' }}>CLR</button>
                    <button className="player-numpad-btn" style={{ background: 'var(--party-yellow)', borderColor: 'var(--party-yellow)', color: '#000' }}
                      onClick={() => { const bid = Math.min(parseInt(kfAnswer)||0, pd.maxBid); submitOnce({ type: 'SUBMIT_KILLING_FLOOR_ANSWER', answer: bid }); }}>BID</button>
                  </div>
                  <div style={{ textAlign: 'center', fontSize: '2rem', fontFamily: 'monospace', marginTop: '0.75rem', color: 'var(--party-yellow)' }}>${kfAnswer || '0'}</div>
                </div>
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
    </>
  );
}
