'use client';

import { useEffect, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { EmojiText } from './shared';

// Spyfall's screens: on the TV the location list, the vote and the reveal; on
// the phone the secret dossier, the spy's location guess, the vote and the results.
// The game itself is lib/party/games/spyfall.ts.

export function SpyfallHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {state.phase === 'DISCUSSION' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '880px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text="🕵️‍♀️ Find the Spy!" /></div>
          <p className="host-prompting-sub">{state.hostData.subMessage || state.hostData.message}</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', width: '100%', margin: '0 auto 1rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-red)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.floor(Math.ceil(secondsLeft) / 60)}:{String(Math.ceil(secondsLeft) % 60).padStart(2, '0')}</div>
            </div>
          )}
          {/* Compact so all 16 locations fit above the score ticker on a 720p TV. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem', width: '100%' }}>
            {state.hostData.locations?.map((loc: any) => (
              <div key={loc.name} className="party-card" style={{ padding: '0.45rem 0.6rem', textAlign: 'center', fontWeight: 800, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <span style={{ fontSize: '1.15rem', marginRight: '0.35rem' }}>{loc.emoji}</span> {loc.name}
              </div>
            ))}
          </div>
        </div>
      )}
      {state.phase === 'VOTING' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '720px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text={state.hostData.message || '🚨 Emergency Vote!'} /></div>
          <p className="host-prompting-sub">{state.hostData.subMessage}</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '1rem auto' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-red)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <div className="host-player-status-grid">
            {seated.map((p: any) => {
              const done = state.playerData?.[p.id]?.hasVoted;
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
      {state.phase === 'RESULTS' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '760px', width: '100%' }}>
          <div className="host-phase-title" style={{ background: 'none', WebkitTextFillColor: state.hostData.spyCaught ? 'var(--party-green)' : 'var(--party-red)', color: state.hostData.spyCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {state.hostData.headline}
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '300px', width: '100%', margin: '0.5rem auto' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '1.1rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '1rem', width: '100%' }}>
            <div className="party-card" style={{ padding: '1.5rem 2rem', textAlign: 'center', flex: 1, minWidth: '240px' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>The Spy Was</div>
              <div style={{ fontSize: '2rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.4rem' }}>
                {state.players[state.hostData.spyId]?.avatar} {state.players[state.hostData.spyId]?.name}
              </div>
            </div>
            <div className="party-card" style={{ padding: '1.5rem 2rem', textAlign: 'center', flex: 1, minWidth: '240px' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>Secret Location</div>
              <div style={{ fontSize: '2rem', fontWeight: 900, color: 'var(--party-green)', marginTop: '0.4rem' }}>
                {state.hostData.locationEmoji} {state.hostData.location}
              </div>
            </div>
          </div>
          {state.hostData.votes && Object.keys(state.hostData.votes).length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center', marginTop: '1.25rem', width: '100%' }}>
              {seated.map((p: any) => {
                const voterIds = Object.entries(state.hostData.votes)
                  .filter(([, target]) => target === p.id)
                  .map(([voter]) => voter);
                if (voterIds.length === 0) return null;
                return (
                  <div key={p.id} className="party-card" style={{ width: 'auto', maxWidth: 'none', padding: '0.75rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontWeight: 900 }}>{p.avatar || '🕵️'} {p.name}:</span>
                    <VoterFaces ids={voterIds} players={state.players} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function SpyfallPhone({ state, pd, hd, me, sendAction }: { state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [hideSpyRole, setHideSpyRole] = useState(false);
  const [showSpyLocations, setShowSpyLocations] = useState(false);
  const [spyGuessPick, setSpyGuessPick] = useState<string | null>(null);
  const [confirmCallVote, setConfirmCallVote] = useState(false);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setShowSpyLocations(false);
    setSpyGuessPick(null);
    setConfirmCallVote(false);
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
      {pd?.phase === 'DISCUSSION' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div
            className="party-card"
            style={{
              padding: '1.25rem',
              textAlign: 'center',
              border: `2px solid ${hideSpyRole ? 'var(--party-border)' : pd.isSpy ? 'var(--party-red)' : 'var(--party-green)'}`,
              background: hideSpyRole ? 'rgba(255,255,255,0.03)' : pd.isSpy ? 'rgba(239, 68, 68, 0.12)' : 'rgba(34, 197, 94, 0.1)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 800, color: 'var(--party-text-muted)' }}>
                Secret Dossier
              </span>
              <button
                type="button"
                onClick={() => setHideSpyRole(!hideSpyRole)}
                style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid var(--party-border)', borderRadius: '8px', color: 'var(--party-text)', fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.6rem', cursor: 'pointer' }}
              >
                {hideSpyRole ? '👁️ Show Role' : '🙈 Hide Role'}
              </button>
            </div>
            {hideSpyRole ? (
              <div style={{ padding: '1rem 0', color: 'var(--party-text-muted)', fontWeight: 800 }}>
                🔒 Role hidden for tabletop privacy — tap "Show Role" to peek
              </div>
            ) : pd.isSpy ? (
              <>
                <div style={{ fontSize: '2.2rem' }}>🕵️‍♀️</div>
                <div style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.5rem', fontWeight: 900, color: 'var(--party-red)' }}>
                  YOU ARE THE SPY!
                </div>
                <p style={{ fontSize: '0.88rem', color: 'var(--party-text-muted)', marginTop: '0.35rem' }}>
                  Everyone else knows the secret place; you don’t. Listen to the questions and answers, bluff your own answers, and work out where you are.
                </p>
                <p style={{ fontSize: '0.85rem', color: 'var(--party-text)', marginTop: '0.35rem' }}>
                  You win if you tap Guess Location and pick it right, or if the vote picks someone else.
                </p>
              </>
            ) : (
              <>
                <div style={{ fontSize: '2.2rem' }}>{pd.locationEmoji}</div>
                <div style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.4rem', fontWeight: 900, color: 'var(--party-green)' }}>
                  {pd.location}
                </div>
                <div style={{ marginTop: '0.35rem', fontWeight: 800, color: 'var(--party-yellow)', fontSize: '1rem' }}>
                  🎭 Role: {pd.role}
                </div>
                <p style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', marginTop: '0.5rem' }}>
                  Everyone has this place except The Spy. Ask and answer questions that show you know it, without making it easy to guess. When you think you know who The Spy is, call a vote.
                </p>
              </>
            )}
          </div>

          {pd.firstAskerName && (
            <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--party-cyan)', fontWeight: 800 }}>
              💬 {pd.firstAskerName} asks anyone the first question{pd.samplePrompt ? ` (e.g. "${pd.samplePrompt}")` : ''}. Whoever answers asks the next one.
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                if (!confirmCallVote) { setConfirmCallVote(true); return; }
                sendAction({ type: 'CALL_VOTE' });
              }}
              className="party-btn"
              style={{ flex: 1, background: confirmCallVote ? 'var(--party-red)' : 'rgba(239, 68, 68, 0.2)', border: '2px solid var(--party-red)', color: '#fff', fontWeight: 900 }}
            >
              {confirmCallVote ? '🚨 Tap again to stop & vote' : '🚨 Call a Vote'}
            </button>
            {pd.isSpy && !hideSpyRole && (
              <button
                type="button"
                onClick={() => setShowSpyLocations(!showSpyLocations)}
                className="party-btn"
                style={{ flex: 1, background: 'rgba(250, 204, 21, 0.2)', border: '2px solid var(--party-yellow)', color: 'var(--party-yellow)', fontWeight: 900 }}
              >
                🎯 Guess Location
              </button>
            )}
          </div>

          {pd.isSpy && showSpyLocations && !hideSpyRole && (
            <div className="party-card" style={{ padding: '1rem', border: '2px solid var(--party-yellow)' }}>
              <div style={{ fontWeight: 900, fontSize: '0.9rem', color: 'var(--party-yellow)', marginBottom: '0.6rem', textAlign: 'center' }}>
                🎯 Pick the location, then confirm. Right = you win the round, wrong = you lose it!
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
                {(pd.locations || hd.locations)?.map((loc: any) => (
                  <button
                    key={loc.name}
                    type="button"
                    onClick={() => setSpyGuessPick(loc.name)}
                    style={{ background: spyGuessPick === loc.name ? 'rgba(250, 204, 21, 0.25)' : 'rgba(255,255,255,0.06)', border: `1px solid ${spyGuessPick === loc.name ? 'var(--party-yellow)' : 'var(--party-border)'}`, borderRadius: '10px', padding: '0.5rem', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer', textAlign: 'left' }}
                  >
                    {loc.emoji} {loc.name}
                  </button>
                ))}
              </div>
              {spyGuessPick && (
                <button
                  type="button"
                  onClick={() => submitOnce({ type: 'SPY_GUESS_LOCATION', location: spyGuessPick })}
                  disabled={voted}
                  className="party-btn party-btn-primary"
                  style={{ width: '100%', marginTop: '0.75rem' }}
                >
                  Final answer: {spyGuessPick}
                </button>
              )}
            </div>
          )}

          <div>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--party-text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.5rem', textAlign: 'center' }}>
              All Possible Locations ({(pd.locations || hd.locations)?.length || 16})
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
              {(pd.locations || hd.locations)?.map((loc: any) => (
                <div key={loc.name} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--party-border)', borderRadius: '8px', padding: '0.4rem 0.6rem', fontSize: '0.8rem', fontWeight: 700 }}>
                  {loc.emoji} {loc.name}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {pd?.phase === 'VOTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-red)', fontSize: '1.2rem' }}>
            {hd.message || '🚨 Who is the Spy?'}
          </div>
          {voted ? (
            <div className="player-waiting"><div className="player-waiting-title">Vote Locked In!</div></div>
          ) : (
            <div className="player-faker-vote-grid">
              {pd.activePlayers?.filter((pid: string) => pid !== me.id).map((pid: string) => (
                <button key={pid} className="player-faker-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', votedFor: pid })}>
                  {state.players[pid]?.avatar} {state.players[pid]?.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'RESULTS' && (
        <div className="player-result-screen" style={{ gap: '0.85rem' }}>
          <div style={{ fontSize: '2.8rem' }}>{pd.spyCaught ? '🎉' : '🕵️‍♀️'}</div>
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.35rem', textAlign: 'center', color: pd.spyCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {pd.headline || hd.headline}
          </div>
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>The Spy Was</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.25rem' }}>
              {state.players[hd.spyId]?.avatar} {pd.spyName || state.players[hd.spyId]?.name}
            </div>
          </div>
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>Secret Location</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-green)', marginTop: '0.25rem' }}>
              {pd.location || `${hd.locationEmoji || ''} ${hd.location || ''}`}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
