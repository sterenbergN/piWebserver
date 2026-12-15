'use client';

import { useEffect, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { safetyQuip } from '@/components/party/PhoneExtras';
import { EmojiText } from './shared';

// Bracket Battles' screens: on the TV the prompt, the bracket and each matchup;
// on the phone the answer box, the champion prediction and the votes.
// The game itself is lib/party/games/bracket-battles.ts.

export function BracketBattlesHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="phase-enter" style={{ textAlign: 'center' }}>
          <div className="host-phase-title">Bracket Battles</div>
          <p className="text-muted" style={{ fontSize: '1.5rem', marginBottom: '2rem' }}>{state.hostData.prompt}</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
        </div>
      )}

      {state.phase === 'PREDICTION' && (
        <div className="phase-enter" style={{ textAlign: 'center', width: '100%' }}>
          <div className="host-phase-title">The Bracket</div>
          <p className="text-muted">{state.hostData.subMessage || state.hostData.prompt}</p>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}
          <div className="host-bracket-tree">
            {state.hostData.bracket && (() => {
              const bracket: any[] = state.hostData.bracket;
              const size: number = state.hostData.bracketSize || 8;
              const rounds: { label: string; matches: any[] }[] = [];
              let offset = 0;
              let count = Math.floor(size / 2);
              while (count >= 1 && offset < bracket.length) {
                const label = count === 1 ? 'Final' : count === 2 ? 'Semifinals' : count === 4 ? 'Quarterfinals' : 'Round of 16';
                rounds.push({ label, matches: bracket.slice(offset, offset + count) });
                offset += count;
                count = Math.floor(count / 2);
              }
              return (
                <>
                  {rounds.map((r) => (
                    <div key={r.label} className="host-bracket-col">
                      <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--party-text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.25rem' }}>{r.label}</div>
                      {r.matches.map((m: any) => (
                        <div key={m.id} className="host-bracket-match">
                          <div className={`host-bracket-answer ${m.winnerId && m.winnerId === m.answer1?.id ? 'host-bracket-winner' : ''}`}>{m.answer1?.answer || '?'}</div>
                          <div className={`host-bracket-answer ${m.winnerId && m.winnerId === m.answer2?.id ? 'host-bracket-winner' : ''}`}>{m.answer2?.answer || '?'}</div>
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="host-bracket-col" style={{ padding: '0 1.25rem', borderInline: '2px solid rgba(255,255,255,0.1)' }}>
                    <div className="host-bracket-match" style={{ borderStyle: 'dashed' }}>
                      <div className="host-bracket-answer">🏆 Champion</div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {(state.phase === 'MATCHUP' || state.phase === 'MATCH_RESULT' || state.phase === 'TIEBREAKER') && (
        <div className="phase-enter" style={{ textAlign: 'center', width: '100%', maxWidth: '800px' }}>
          <div className="host-phase-title" style={{ fontSize: '2rem' }}><EmojiText text={state.hostData.message} /></div>
          <div className="text-muted" style={{ fontSize: '1.25rem', marginBottom: '1.5rem', fontStyle: 'italic' }}>{state.hostData.prompt}</div>
          {state.phase === 'TIEBREAKER' && <div className="text-red font-black" style={{ fontSize: '3rem', animation: 'pulseRed 1s infinite' }}>BUTTON MASH!</div>}

          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', margin: '0 auto 1.5rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: state.phase === 'TIEBREAKER' ? 'var(--party-red)' : 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace', color: state.phase === 'TIEBREAKER' ? 'var(--party-red)' : '#fff' }}>{Math.ceil(secondsLeft)}</div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginTop: '2rem' }}>
            {(state.hostData.answers || []).map((ans: any, i: number) => {
              const isWinner = state.phase === 'MATCH_RESULT' && state.hostData.winner.id === ans.id;
              const isLoser = state.phase === 'MATCH_RESULT' && state.hostData.loser.id === ans.id;
              const votes = state.phase === 'MATCH_RESULT' ? state.hostData.votes[ans.id] : null;
              return (
                <div key={ans.id} className="party-card" style={{ 
                  border: `4px solid ${isWinner ? 'var(--party-green)' : isLoser ? 'var(--party-border)' : 'var(--party-cyan)'}`, 
                  opacity: isLoser ? 0.3 : 1, transform: isWinner ? 'scale(1.05)' : 'none', transition: 'all 0.3s' 
                }}>
                  <div style={{ fontSize: '2rem', fontWeight: 900, marginBottom: '1rem' }}>{ans.answer}</div>
                  {state.phase === 'MATCH_RESULT' && (
                     <>
                       <div style={{ fontSize: '1.5rem', color: isWinner ? 'var(--party-green)' : 'var(--party-text-muted)' }}>{votes} Votes</div>
                       <VoterFaces ids={state.hostData.voters?.[ans.id]} players={state.players} />
                     </>
                  )}
                </div>
              );
            })}
          </div>
          {state.phase === 'MATCH_RESULT' && !state.hostData.winner.isBot && state.players[state.hostData.winner.id] && (
             <div style={{ marginTop: '2rem', fontSize: '1.5rem', color: 'var(--party-green)' }}>
               Author: {state.players[state.hostData.winner.id].name} (+Points!)
             </div>
          )}
        </div>
      )}
    </>
  );
}

export function BracketBattlesPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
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
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '1rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>🏆 Bracket Battles</div>
          <div className="player-prompt-box">"{pd.prompt}"</div>
          {voted ? <div className="player-waiting"><div className="player-waiting-title">Submitted!</div><div className="player-waiting-sub">Wait for the bracket...</div></div> : (
            <form style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} onSubmit={e => { e.preventDefault(); if (inputValue.trim()) submitOnce({ type: 'SUBMIT_ANSWER', answer: inputValue.trim() }); }}>
              <input type="text" value={inputValue} onChange={e => setInputValue(e.target.value)} className="party-input" placeholder="Type your answer..." maxLength={40} autoFocus enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.1rem', padding: '1rem' }} />
              <button type="submit" disabled={!inputValue.trim()} className="party-btn party-btn-primary"
                style={{ padding: '1rem', fontSize: '1.1rem' }}>SUBMIT</button>
              <button type="button" className="party-safety-btn" onClick={() => setInputValue(safetyQuip())}>🛟 Safety answer</button>
            </form>
          )}
        </div>
      )}
      {pd?.phase === 'PREDICTION' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '0.5rem' }}>🏆 Predict the Champion</div>
          <div style={{ textAlign: 'center', color: 'var(--party-text-muted)', fontSize: '0.85rem', marginBottom: '1rem' }}>Who will win the whole bracket?</div>
          {voted ? <div className="player-waiting"><div className="player-waiting-title">Predicted!</div></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', overflowY: 'auto' }}>
              {pd.entries?.map((e: any) => (
                <button key={e.id} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_PREDICTION', predictionId: e.id })}>{e.answer}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'MATCHUP' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>⚔️ Vote!</div>
          {pd.prompt && <div className="player-prompt-text" style={{ textAlign: 'center', marginBottom: '1.5rem', fontSize: '1.1rem' }}>{pd.prompt}</div>}
          {voted ? <div className="player-waiting"><div className="player-waiting-title">Voted!</div></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
              {pd.answers?.map((a: any) => (
                <button key={a.id} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', voteId: a.id })}>{a.answer}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'TIEBREAKER' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, color: 'var(--party-red)', marginBottom: '1rem', fontSize: '1.2rem' }}>TIE BREAKER!</div>
          <button className="player-mash-btn" onClick={() => sendAction({ type: 'SUBMIT_TIEBREAKER' })}>MASH!</button>
        </div>
      )}
      {pd?.phase === 'MATCH_RESULT' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          <div style={{ fontSize: '2.5rem' }}>🏆</div>
          <div className="player-waiting-title">Matchup Winner!</div>
          {hd.winner && (
            <div className="party-card" style={{ width: '100%', padding: '1.25rem', textAlign: 'center', border: '2px solid var(--party-green)' }}>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-green)' }}>"{hd.winner.answer}"</div>
              {hd.votes && <div style={{ fontSize: '0.9rem', color: 'var(--party-text-muted)', marginTop: '0.35rem' }}>{hd.votes[hd.winner.id] || 0} votes</div>}
              {!hd.winner.isBot && state.players[hd.winner.id] && (
                <div style={{ marginTop: '0.5rem', fontWeight: 800, color: state.players[hd.winner.id]?.avatarColor }}>
                  By {state.players[hd.winner.id]?.avatar} {state.players[hd.winner.id]?.name}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
