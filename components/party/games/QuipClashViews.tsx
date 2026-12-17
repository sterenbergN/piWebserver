'use client';

import { useEffect, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { safetyQuip } from '@/components/party/PhoneExtras';

// Quip Clash's screens: on the TV the answer status, the head-to-head vote and its
// results; on the phone the two answer boxes, the vote and the results.
// The game itself is lib/party/games/quip-clash.ts.

export function QuipClashHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="host-prompting phase-enter">
          <div className="host-phase-title">Time to be Funny!</div>
          <p className="host-prompting-sub">Check your phone and type your answers!</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%` }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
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
        </div>
      )}
      {state.phase === 'VOTING' && (
        <div className="host-voting phase-enter">
          {state.hostData.totalPrompts && (
            <p className="host-prompting-sub" style={{ marginBottom: '0.5rem' }}>
              Prompt {state.hostData.promptNumber} of {state.hostData.totalPrompts}
            </p>
          )}
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', margin: '0 auto 1.25rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '8px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: pct < 25 ? 'var(--party-red)' : 'var(--party-purple-lt)' }} /></div>
              <div style={{ fontSize: '1.5rem', fontWeight: 900, fontFamily: 'monospace', color: pct < 25 ? 'var(--party-red)' : 'var(--party-purple-lt)' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
          <div className="host-prompt-display">
            <div className="host-prompt-text">"{state.hostData.prompt}"</div>
          </div>
          <div className="host-answers-grid">
            {state.hostData.answers?.map((a: any, idx: number) => (
              <div key={idx} className="host-answer-card"><div className="host-answer-text">{a.answer}</div></div>
            ))}
          </div>
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && (
        <div className="host-round-results phase-enter">
          {state.hostData.totalPrompts && (
            <p className="host-prompting-sub" style={{ marginBottom: '0.35rem' }}>
              Prompt {state.hostData.promptNumber} of {state.hostData.totalPrompts}
            </p>
          )}
          <p className="host-round-prompt-text">"{state.hostData.prompt}"</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '300px', margin: '0 auto 2rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, height: '6px', margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-purple-lt)' }} /></div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
          {state.hostData.forfeit && (
            <p className="host-prompting-sub" style={{ marginBottom: '1rem', color: 'var(--party-yellow)', fontWeight: 800 }}>
              🏳️ {state.players[state.hostData.forfeit]?.name} wins by forfeit: no answer from the other side!
            </p>
          )}
          <div className="host-result-cards">
            {Object.keys(state.hostData.tally).map((pid) => (
              <div key={pid} className={`host-result-card ${state.hostData.quipLash === pid || state.hostData.forfeit === pid ? 'winner' : ''}`}>
                <div className="host-result-card-by">{state.players[pid]?.name}</div>
                <div className="host-result-answer" style={state.hostData.answers?.[pid] ? undefined : { opacity: 0.5, fontStyle: 'italic' }}>
                  {state.hostData.answers?.[pid] || 'No answer'}
                </div>
                {!state.hostData.forfeit && (
                  <div className="host-result-votes"><div className="host-result-votes-num">{state.hostData.tally[pid]}</div></div>
                )}
                {state.hostData.quipLash === pid && <div style={{ fontWeight: 900, color: 'var(--party-yellow)', marginTop: '0.35rem' }}>⚡ QUIPLASH!</div>}
                <VoterFaces ids={state.hostData.voters?.[pid]} players={state.players} />
                {state.hostData.audienceTally && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--party-cyan)', fontWeight: 800, marginTop: '0.5rem' }}>
                    👀 {state.hostData.audienceTally[pid] || 0} audience{state.hostData.audienceFavorite === pid ? ' · favorite +250' : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function QuipClashPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [answers, setAnswers] = useState(['', '']);
  const [voted, setVoted] = useState(false);

  // New prompts (next Quip Clash round) start with empty answer boxes.
  const promptKey = JSON.stringify(state?.data?.prompts ?? null);
  useEffect(() => { setAnswers(['', '']); }, [promptKey]);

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
      {pd?.phase === 'PROMPTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {[0, 1].map((i) => (
            <div key={i} className="player-prompt-card">
              <div className="player-prompt-text">"{pd.prompts[i]}"</div>
              {pd.answers?.[i] ? <div className="player-submitted-badge">✅ Submitted!</div> : (
                <form className="player-answer-row" onSubmit={e => { e.preventDefault(); if (answers[i].trim()) sendAction({ type: 'SUBMIT_ANSWER', promptIndex: i, answer: answers[i].trim() }); }}>
                  <input className="player-input" value={answers[i]} maxLength={80} placeholder="Be funny…" enterKeyHint="send" autoFocus={i === 0}
                    onChange={e => { const c=[...answers]; c[i]=e.target.value; setAnswers(c); }} />
                  <button type="submit" disabled={!answers[i].trim()} className="party-btn party-btn-primary party-btn-inline">Send</button>
                </form>
              )}
              {!pd.answers?.[i] && (
                <button type="button" className="party-safety-btn" onClick={() => { const c = [...answers]; c[i] = safetyQuip(); setAnswers(c); }}>🛟 Safety quip</button>
              )}
            </div>
          ))}
        </div>
      )}
      {pd?.phase === 'VOTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div className="player-vote-prompt-text mb-4 text-center">"{pd.prompt}"</div>
          {/* The server remembers the vote, so a refreshed phone still shows it as cast. */}
          {voted || pd.voted ? <div className="player-waiting"><div className="player-waiting-title">Voted!</div></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {pd.answers?.map((a: any) => (
                <button key={a.slot} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', slot: a.slot })}>{a.answer}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'WAITING' && (
        <div className="player-look-tv" style={{ gap: '1rem' }}>
          {state.phase === 'VOTING' && hd?.prompt ? (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ textAlign: 'center', fontSize: '0.8rem', fontWeight: 800, color: 'var(--party-yellow)', textTransform: 'uppercase' }}>
                Your Matchup — Others Are Voting!
              </div>
              <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>"{hd.prompt}"</div>
              {hd.answers?.map((a: any, idx: number) => (
                <div key={idx} className="party-card" style={{ padding: '1rem', textAlign: 'center', fontWeight: 800, fontSize: '1.1rem' }}>
                  {a.answer}
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="player-look-tv-icon">⏳</div>
              {pd.message && <p className="player-waiting-sub" style={{ textAlign: 'center' }}>{pd.message}</p>}
            </>
          )}
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && hd?.tally && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>"{hd.prompt}"</div>
          {hd.forfeit && (
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)' }}>
              🏳️ {state.players[hd.forfeit]?.name} wins by forfeit
            </div>
          )}
          {Object.keys(hd.tally).map((pid) => {
            const isWinner = hd.quipLash === pid || hd.forfeit === pid;
            return (
              <div
                key={pid}
                className="party-card"
                style={{
                  padding: '1rem',
                  border: `2px solid ${isWinner ? 'var(--party-yellow)' : 'var(--party-border)'}`,
                  background: isWinner ? 'rgba(250, 204, 21, 0.1)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <span style={{ fontWeight: 900, color: state.players[pid]?.avatarColor }}>
                    {state.players[pid]?.avatar} {state.players[pid]?.name}
                  </span>
                  <span style={{ fontWeight: 900, fontSize: '1.1rem', color: 'var(--party-yellow)' }}>
                    {hd.forfeit ? (hd.forfeit === pid ? 'Forfeit win' : '') : `${hd.tally[pid]} vote${hd.tally[pid] === 1 ? '' : 's'}`} {hd.quipLash === pid ? '⚡ QUIPLASH!' : ''}
                  </span>
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{hd.answers?.[pid] ? `"${hd.answers[pid]}"` : <em style={{ opacity: 0.6 }}>No answer</em>}</div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
