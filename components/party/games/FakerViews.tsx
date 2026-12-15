'use client';

import { useEffect, useRef, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';

// The Faker's screens: on the TV the task countdown, the freeze, the vote and the
// reveal; on the phone the secret task, the vote and the results.
// The game itself is lib/party/games/the-faker.ts.

function FakerCountdown({ onDone }: { onDone: () => void }) {
  const [val, setVal] = useState(3);
  const doneRef = useRef(onDone);
  
  // Keep the latest ref fresh without triggering useEffect
  useEffect(() => { doneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    let i = 0;
    const timeouts: ReturnType<typeof setTimeout>[] = [];
    
    const go = () => {
      const steps = [3, 2, 1, 0];
      setVal(steps[i]);
      i++;
      if (i < steps.length) {
        timeouts.push(setTimeout(go, 900));
      } else {
        timeouts.push(setTimeout(() => { doneRef.current(); }, 700));
      }
    };
    
    go();
    return () => timeouts.forEach(clearTimeout);
  }, []); // Run ONCE on mount

  return val === 0
    ? <div className="host-go-text" key={0}>GO!</div>
    : <div className="host-countdown-number" key={val}>{val}</div>;
}

export function FakerHost({ state, pct, showCountdown, setShowCountdown }: { state: any; pct: number; showCountdown: boolean; setShowCountdown: (show: boolean) => void }) {
  return (
    <>
      {state.phase === 'TASK_DELIVERY' && (
        <div className="host-faker-delivery phase-enter center-stack">
          <div className="host-faker-delivery-icon">📱</div>
          <div className="host-faker-heading">Check Your Devices!</div>
          <p className="host-faker-sub">{state.hostData.subMessage}</p>
          <div className="host-timer-bar-wrap" style={{ maxWidth: '300px' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
          {state.hostData.eliminatedPlayers?.length > 0 && (
            <div style={{ marginTop: '2rem', color: 'var(--party-red)' }}>Eliminated: {state.hostData.eliminatedPlayers.map((p:string) => state.players[p]?.name).join(', ')}</div>
          )}
        </div>
      )}
      {state.phase === 'ACTION' && (
        <div className="center-stack phase-enter">
          {showCountdown ? <FakerCountdown onDone={() => setShowCountdown(false)} /> : (
            <>
              <div className="host-go-text" style={{ marginBottom: '1.5rem' }}>FREEZE! 🧊</div>
              <div className="host-timer-bar-wrap" style={{ maxWidth: '300px', height: '6px' }}><div className="host-timer-bar" style={{ width: `${pct}%` }} /></div>
            </>
          )}
        </div>
      )}
      {state.phase === 'VOTING' && (
        <div className="center-stack phase-enter">
          <div style={{ fontSize: '3rem' }}>🗳️</div>
          <div className="host-faker-heading">Time to Vote!</div>
          <p className="host-faker-sub">Who is The Faker? Vote on your phones.</p>
          <div className="host-timer-bar-wrap" style={{ maxWidth: '400px' }}><div className="host-timer-bar" style={{ width: `${pct}%` }} /></div>
        </div>
      )}
      {state.phase === 'RESULTS' && (
        <div className="host-faker-results phase-enter center-stack">
          <div className={`host-faker-result-heading ${state.hostData.fakerCaught ? 'caught' : 'escaped'}`}>
            {state.hostData.fakerCaught ? '🎯 Faker Caught!' : state.hostData.fakerEliminated ? '😱 Wrong Person Eliminated!' : '👻 Faker Escaped!'}
          </div>
          {state.hostData.eliminated ? (
            <div style={{ fontSize: '1.5rem', marginBottom: '1rem', color: state.hostData.fakerCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
              {state.players[state.hostData.eliminated]?.name} was voted out.
            </div>
          ) : (
            <div style={{ fontSize: '1.5rem', marginBottom: '1rem' }}>No majority vote.</div>
          )}
          {state.hostData.voters && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', marginBottom: '1.5rem' }}>
              {Object.entries(state.hostData.voters as Record<string, string[]>).filter(([, ids]) => ids.length > 0).map(([target, ids]) => (
                <div key={target} className="party-card" style={{ padding: '0.75rem 1rem', minWidth: 160, textAlign: 'center' }}>
                  <div style={{ fontSize: '1.8rem' }}>{state.players[target]?.avatar}</div>
                  <div style={{ fontWeight: 900 }}>{state.players[target]?.name}</div>
                  <VoterFaces ids={ids} players={state.players} />
                </div>
              ))}
            </div>
          )}
          <div className="host-faker-revealed" style={{ width: '100%', maxWidth: '700px' }}>
            <div>
              <div className="host-faker-revealed-label">The Faker was</div>
              <div className="host-faker-revealed-name">{state.players[state.hostData.fakerId]?.name}</div>
            </div>
          </div>
          <div className="host-faker-task-reveal" style={{ width: '100%', maxWidth: '700px' }}>
            <div className="host-faker-task-reveal-label">The Hidden Task Was</div>
            {state.hostData.task}
          </div>
          {state.hostData.isGameOver && (
            <div style={{ marginTop: '2rem', fontSize: '2rem', color: 'var(--party-yellow)', fontWeight: 900 }}>Goin' to Final Results...</div>
          )}
        </div>
      )}
    </>
  );
}

export function FakerPhone({ state, pd, hd, me, sendAction }: { state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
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
      {pd?.phase === 'TASK_DELIVERY' && (
        <div className={`player-role-card ${pd.role === 'FAKER' ? 'faker' : pd.role === 'ELIMINATED' ? 'eliminated' : 'innocent'}`}>
          <div className="player-role-title">{pd.role === 'ELIMINATED' ? 'Eliminated 💀' : pd.role === 'FAKER' ? 'You Are The Faker!' : 'Your Secret Task'}</div>
          <p className="player-role-instruction">{pd.instruction || pd.message}</p>
          {pd.prompt && <div className="player-task-box">"{pd.prompt}"</div>}
        </div>
      )}
      {pd?.role === 'ELIMINATED' && pd?.phase !== 'RESULTS' && (
        <div className="player-role-card eliminated">
          <div className="player-role-title">Eliminated 💀</div>
          <p className="player-role-instruction">{pd.message || 'Watch the round play out!'}</p>
        </div>
      )}
      {pd?.showAction && pd?.phase !== 'VOTING' && (
        <div className="player-waiting">
          <div style={{ fontSize: '5rem', animation: 'avatarPulse 0.5s infinite' }}>🏃</div>
          <div className="player-waiting-title text-red">PERFORM &amp; FREEZE!</div>
          <p className="player-waiting-sub">Look at the other players in the room!</p>
        </div>
      )}
      {pd?.phase === 'VOTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div className="player-vote-prompt text-red text-center mb-4 font-bold">Vote out The Faker!</div>
          {voted ? <div className="player-waiting">Voted!</div> : (
            <div className="player-faker-vote-grid">
              {pd.activePlayers.filter((pid:string) => pid !== me.id).map((pid:string) => (
                <button key={pid} className="player-faker-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', votedFor: pid })}>{state.players[pid]?.name}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {state.phase === 'RESULTS' && (
        <div className="player-result-screen" style={{ gap: '0.85rem' }}>
          <div style={{ fontSize: '2.5rem' }}>{hd.fakerCaught ? '🎯' : '👻'}</div>
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.5rem', color: hd.fakerCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {hd.fakerCaught ? 'Faker Caught!' : hd.fakerEliminated ? 'Wrong Person Eliminated!' : 'Faker Escaped!'}
          </div>
          {hd.eliminated && (
            <div style={{ fontWeight: 800 }}>
              {state.players[hd.eliminated]?.name} was voted out.
            </div>
          )}
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>The Faker Was</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.2rem' }}>
              {state.players[hd.fakerId]?.avatar} {state.players[hd.fakerId]?.name}
            </div>
          </div>
          {hd.task && (
            <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>The Hidden Task Was</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.25rem' }}>"{hd.task}"</div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
