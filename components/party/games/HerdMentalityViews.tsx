'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';

// Herd Mentality's screens: the prompt and the answer groups on the TV, and the
// answer box and results on the phone.
// The game itself is lib/party/games/herd-mentality.ts.

export function HerdMentalityHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '760px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text="🐄 Think Like The Herd!" /></div>
          <div className="host-prompt-display" style={{ margin: '1rem 0' }}>
            <div className="host-prompt-text">"{state.hostData.prompt}"</div>
          </div>
          {state.hostData.pinkCowHolder && (
            <div style={{ color: '#f472b6', fontWeight: 900, marginBottom: '1rem' }}>
              🐄🍓 Pink Cow Holder: {state.players[state.hostData.pinkCowHolder]?.name}
            </div>
          )}
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <div className="host-player-status-grid">
            {seated.map((p: any) => {
              const done = state.playerData?.[p.id]?.submitted;
              return (
                <div key={p.id} className="host-player-status">
                  <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`}>{done ? '✓' : p.name.charAt(0)}</div>
                  <span>{p.name}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '820px', width: '100%' }}>
          <div className="host-phase-title" style={{ fontSize: '2.2rem' }}><EmojiText text="🐄 Herd Results!" /></div>
          <p className="text-muted" style={{ fontSize: '1.3rem', marginBottom: '0.75rem' }}>"{state.hostData.prompt}"</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '300px', width: '100%', margin: '0 auto 1.25rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
              <div style={{ fontSize: '1.1rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', width: '100%' }}>
            {state.hostData.groups?.map((g: any, idx: number) => (
              <div
                key={idx}
                className="party-card"
                style={{
                  maxWidth: 'none',
                  padding: '1.1rem 1.5rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '1rem',
                  border: `3px solid ${g.isMajority ? 'var(--party-green)' : g.isPinkCow ? '#ec4899' : 'var(--party-border)'}`,
                }}
              >
                <div style={{ minWidth: 0, textAlign: 'left' }}>
                  <div style={{ fontSize: '1.6rem', fontWeight: 900 }}>"{g.label}"</div>
                  <div style={{ color: 'var(--party-text-muted)', fontWeight: 700 }}>
                    {g.playerIds?.map((pid: string) => state.players[pid]?.name).join(', ')}
                  </div>
                </div>
                <div style={{ fontSize: '1.5rem', fontWeight: 900, whiteSpace: 'nowrap', flexShrink: 0, color: g.isMajority ? 'var(--party-green)' : g.isPinkCow ? '#f472b6' : '#fff' }}>
                  {g.playerIds?.length || 0} {g.isMajority ? '✅ HERD (+600)' : g.isPinkCow ? '🐄🍓 PINK COW' : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function HerdMentalityPhone({ state, pd, hd, me, sendAction }: { state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean> }) {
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
      {pd?.phase === 'PROMPTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.95rem', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            🐄 Think Like The Herd!
          </div>
          {(pd.hasPinkCow || hd.pinkCowHolder === me.id) && (
            <div style={{ background: 'rgba(236, 72, 153, 0.15)', border: '2px solid #ec4899', borderRadius: '12px', padding: '0.5rem 0.85rem', textAlign: 'center', color: '#f472b6', fontWeight: 900, fontSize: '0.85rem' }}>
              🐄🍓 You are holding the Pink Cow! Match the herd to pass it away!
            </div>
          )}
          <div className="player-prompt-box">"{pd.prompt}"</div>
          {pd.submitted || voted ? (
            <div className="player-waiting">
              <div className="player-waiting-title">Moo! Locked In 🐄</div>
              <div className="player-waiting-sub">"{pd.submitted || inputValue}"</div>
            </div>
          ) : (
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (inputValue.trim()) submitOnce({ type: 'SUBMIT_ANSWER', answer: inputValue.trim() });
              }}
            >
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                className="party-input"
                placeholder="What will everyone say?"
                maxLength={50}
                autoFocus
                enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.15rem', padding: '1rem' }}
              />
              <button type="submit" disabled={!inputValue.trim()} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>
                Join the Herd 🐄
              </button>
            </form>
          )}
        </div>
      )}
      {pd?.phase === 'ROUND_RESULTS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.05rem', color: pd.gotCow ? '#f472b6' : pd.inMajority ? 'var(--party-green)' : 'var(--party-yellow)' }}>
            {pd.message}
          </div>
          {hd.prompt && <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>"{hd.prompt}"</div>}
          {hd.groups?.map((g: any, idx: number) => (
            <div
              key={idx}
              className="party-card"
              style={{
                padding: '0.85rem 1rem',
                border: `2px solid ${g.isMajority ? 'var(--party-green)' : g.isPinkCow ? '#ec4899' : 'var(--party-border)'}`,
                background: g.isMajority ? 'rgba(34, 197, 94, 0.12)' : g.isPinkCow ? 'rgba(236, 72, 153, 0.12)' : undefined,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem 0.6rem' }}>
                <span style={{ fontWeight: 900, fontSize: '1.15rem', minWidth: 0, overflowWrap: 'anywhere' }}>"{g.label}"</span>
                <span style={{ fontWeight: 900, whiteSpace: 'nowrap', marginLeft: 'auto', color: g.isMajority ? 'var(--party-green)' : g.isPinkCow ? '#f472b6' : 'var(--party-text-muted)' }}>
                  {g.playerIds?.length || 0} {g.isMajority ? '✅ HERD (+600)' : g.isPinkCow ? '🐄🍓 PINK COW!' : ''}
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--party-text-muted)', marginTop: '0.3rem', fontWeight: 700 }}>
                {g.playerIds?.map((pid: string) => `${state.players[pid]?.avatar || ''} ${state.players[pid]?.name || '?'}`).join(', ')}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
