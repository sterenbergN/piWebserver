'use client';

import { useEffect, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { EmojiText } from './shared';

// Bluff Clash's screens: the fact, the choices and the reveal on the TV, and on
// the phone the lie box, the vote and the results.
// The game itself is lib/party/games/bluff-clash.ts.

export function BluffClashHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {(state.phase === 'BLUFFING' || state.phase === 'VOTING' || state.phase === 'ROUND_RESULTS') && (
        <div className="center-stack phase-enter" style={{ maxWidth: '1000px', width: '100%' }}>
          <div className="host-phase-title" style={state.phase === 'BLUFFING' ? undefined : { fontSize: 'clamp(2rem, 4vw, 3rem)' }}>
            <EmojiText text={state.phase === 'BLUFFING' ? '🤥 Write a Believable Lie!' : state.phase === 'VOTING' ? '🔍 Spot the REAL Truth!' : '🤥 The Truth Revealed!'} />
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0.5rem auto' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          {/* Once the choices are up they're the main event, so the fact shrinks to fit a 720p TV. */}
          <div className="host-prompt-display" style={state.phase === 'BLUFFING' ? { margin: '1rem 0' } : { margin: '0.5rem 0 1rem', padding: '0.75rem 1.5rem' }}>
            <div className="host-prompt-text" style={state.phase === 'BLUFFING' ? undefined : { fontSize: 'clamp(1.1rem, 2vw, 1.5rem)' }}>{state.hostData.prompt}</div>
          </div>
          {state.phase === 'BLUFFING' && (
            <div className="host-player-status-grid">
              {seated.map((p: any) => {
                const done = state.done?.[p.id];
                return (
                  <div key={p.id} className="host-player-status">
                    <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`}>{done ? '✓' : p.name.charAt(0)}</div>
                    <span>{p.name}</span>
                  </div>
                );
              })}
            </div>
          )}
          {state.phase === 'VOTING' && (
            <>
              <div className="host-answers-grid" style={{ width: '100%', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                {state.hostData.choices?.map((c: any) => (
                  <div key={c.id} className="host-answer-card" style={{ minHeight: 0, padding: '0.75rem 1rem' }}><div className="host-answer-text" style={{ fontSize: 'clamp(1.1rem, 1.8vw, 1.5rem)' }}>{c.text}</div></div>
                ))}
              </div>
              <div className="host-player-status-grid">
                {seated.map((p: any) => {
                  const done = state.done?.[p.id];
                  return (
                    <div key={p.id} className="host-player-status">
                      <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`}>{done ? '✓' : p.name.charAt(0)}</div>
                      <span>{p.name}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {state.phase === 'ROUND_RESULTS' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem', width: '100%' }}>
              {state.hostData.revealed?.map((r: any) => (
                <div
                  key={r.id}
                  className="party-card"
                  style={{
                    maxWidth: 'none',
                    padding: '0.6rem 1rem',
                    border: `3px solid ${r.isTruth ? 'var(--party-green)' : 'var(--party-border)'}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                  }}
                >
                  <div style={{ minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontSize: '1.2rem', fontWeight: 900, overflowWrap: 'anywhere' }}>"{r.text}"</div>
                    <div style={{ color: r.isTruth ? 'var(--party-green)' : 'var(--party-yellow)', fontWeight: 800, fontSize: '0.9rem' }}>
                      {r.isTruth ? '✅ THE TRUTH (+750)' : r.authorIds.length ? `🤥 Lie by ${r.authorIds.map((id: string) => state.players[id]?.name || '?').join(' & ')} (+400/vote)` : '🏠 House lie'}
                    </div>
                  </div>
                  <VoterFaces ids={r.voterIds} players={state.players} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function BluffClashPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [inputValue, setInputValue] = useState('');

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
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
      {pd?.phase === 'BLUFFING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
            🤥 Write a Believable Lie!
          </div>
          <div className="player-prompt-box">{pd.prompt}</div>
          {pd.truthWarning && (
            <div style={{ background: 'rgba(250, 204, 21, 0.15)', border: '2px solid var(--party-yellow)', borderRadius: '12px', padding: '0.6rem', textAlign: 'center', color: 'var(--party-yellow)', fontWeight: 800, fontSize: '0.85rem' }}>
              {pd.truthWarning}
            </div>
          )}
          {pd.submitted ? (
            <div className="player-waiting">
              <div className="player-waiting-title">Lie Planted! 🤥</div>
              <div className="player-waiting-sub">"{pd.submitted}"</div>
            </div>
          ) : (
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (inputValue.trim()) sendAction({ type: 'SUBMIT_BLUFF', bluff: inputValue.trim() });
              }}
            >
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                className="party-input"
                placeholder="Type a convincing fake answer…"
                maxLength={60}
                autoFocus
                enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.1rem', padding: '1rem' }}
              />
              <button type="submit" disabled={!inputValue.trim()} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>
                Submit Lie 🤥
              </button>
              {/* A house lie written for this very fact, sent by the server (a generic joke is no use here). */}
              {pd.safetyBluff && (
                <button type="button" className="party-safety-btn" onClick={() => setInputValue(pd.safetyBluff)}>
                  🛟 Safety bluff
                </button>
              )}
            </form>
          )}
        </div>
      )}
      {pd?.phase === 'VOTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-cyan)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
            🔍 Find the REAL Truth!
          </div>
          <div className="player-prompt-box" style={{ fontSize: '1rem' }}>{pd.prompt}</div>
          {/* The server remembers the vote, so a refreshed phone still shows it as cast. */}
          {voted || pd.voted ? (
            <div className="player-waiting"><div className="player-waiting-title">Choice Locked In!</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {pd.choices?.map((c: any) => (
                <button
                  key={c.id}
                  className="player-vote-btn"
                  onClick={() => submitOnce({ type: 'SUBMIT_VOTE', choiceId: c.id })}
                >
                  {c.text}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'ROUND_RESULTS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {pd.message && (
            <div style={{ textAlign: 'center', fontWeight: 900, color: pd.pickedTruth ? 'var(--party-green)' : 'var(--party-yellow)', fontSize: '1rem' }}>
              {pd.message}
            </div>
          )}
          {hd.prompt && <div className="player-prompt-box" style={{ fontSize: '0.95rem', marginBottom: '0.2rem' }}>{hd.prompt}</div>}
          {hd.revealed?.map((r: any) => (
            <div
              key={r.id}
              className="party-card"
              style={{
                padding: '0.85rem 1rem',
                border: `2px solid ${r.isTruth ? 'var(--party-green)' : 'var(--party-border)'}`,
                background: r.isTruth ? 'rgba(34, 197, 94, 0.14)' : undefined,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem 0.6rem' }}>
                <span style={{ fontWeight: 900, fontSize: '1.1rem', minWidth: 0, overflowWrap: 'anywhere' }}>"{r.text}"</span>
                <span style={{ fontWeight: 900, fontSize: '0.85rem', marginLeft: 'auto', color: r.isTruth ? 'var(--party-green)' : 'var(--party-yellow)' }}>
                  {r.isTruth
                    ? '✅ THE TRUTH'
                    : r.authorIds.length
                    ? `🤥 ${r.authorIds.map((id: string) => state.players[id]?.name || '?').join(' & ')}'s Lie`
                    : '🏠 House Lie'}
                </span>
              </div>
              {r.voterIds?.length > 0 && (
                <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)', marginTop: '0.3rem', fontWeight: 700 }}>
                  {r.isTruth ? '🎯 Spotted by: ' : r.authorIds.length ? '🎣 Fooled (+400 to the liar each): ' : '🎣 Fooled: '}
                  {r.voterIds.map((vid: string) => state.players[vid]?.name || '?').join(', ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
