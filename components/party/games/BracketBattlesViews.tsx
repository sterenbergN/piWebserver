'use client';

import { useEffect, useRef, useState } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { safetyQuip } from '@/components/party/PhoneExtras';
import { EmojiText } from './shared';

// Bracket Battles' screens: on the TV the prompt, the bracket, each matchup and the champion;
// on the phone the answer box, the champion prediction, the votes and the waiting screens.
// The game itself is lib/party/games/bracket-battles.ts. Answers are known by entry key and
// votes by side ('a'/'b'): authors only appear once a match is decided.

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function BracketTree({ bracket, size }: { bracket: any[]; size: number }) {
  const rounds: { label: string; matches: any[] }[] = [];
  let offset = 0;
  let count = Math.floor(size / 2);
  while (count >= 1 && offset < bracket.length) {
    const label = count === 1 ? 'Final' : count === 2 ? 'Semifinals' : count === 4 ? 'Quarterfinals' : 'Round of 16';
    rounds.push({ label, matches: bracket.slice(offset, offset + count) });
    offset += count;
    count = Math.floor(count / 2);
  }
  const cell = (m: any, e: any) => {
    if (!e) return <div className="host-bracket-answer" style={{ opacity: 0.45, fontStyle: 'italic' }}>{m.bye ? 'BYE' : '?'}</div>;
    return <div className={`host-bracket-answer ${m.winnerKey && m.winnerKey === e.key ? 'host-bracket-winner' : ''}`}>{e.answer}</div>;
  };
  return (
    <div className="host-bracket-tree">
      {rounds.map((r) => (
        <div key={r.label} className="host-bracket-col">
          <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--party-text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.25rem' }}>{r.label}</div>
          {r.matches.map((m: any) => (
            <div key={m.id} className="host-bracket-match">
              {cell(m, m.answer1)}
              {cell(m, m.answer2)}
            </div>
          ))}
        </div>
      ))}
      <div className="host-bracket-col" style={{ padding: '0 1.25rem', borderInline: '2px solid rgba(255,255,255,0.1)' }}>
        <div className="host-bracket-match" style={{ borderStyle: 'dashed' }}>
          <div className="host-bracket-answer">🏆 Champion</div>
        </div>
      </div>
    </div>
  );
}

function TimerBar({ secondsLeft, pct, color }: { secondsLeft: number | null; pct: number; color: string }) {
  if (secondsLeft === null) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '600px', margin: '0 auto 1.5rem' }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: color }} /></div>
      <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}</div>
    </div>
  );
}

export function BracketBattlesHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData || {};
  const seated = (state.playerOrder || []).map((id: string) => state.players[id]).filter((p: any) => p && !p.left);
  const playerName = (pid?: string) => (pid && state.players[pid]?.name) || 'Someone';
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="host-prompting phase-enter" style={{ textAlign: 'center' }}>
          <div className="host-phase-title">🏆 Bracket Battles</div>
          <p className="host-prompting-sub">{hd.subMessage || 'Check your phone and write your answer!'}</p>
          <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" />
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

      {state.phase === 'PREDICTION' && (
        <div className="phase-enter" style={{ textAlign: 'center', width: '100%' }}>
          <div className="host-phase-title">The Bracket</div>
          <p className="text-muted">{hd.subMessage}</p>
          <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" />
          {hd.bracket && <BracketTree bracket={hd.bracket} size={hd.bracketSize || 8} />}
        </div>
      )}

      {(state.phase === 'MATCHUP' || state.phase === 'MATCH_RESULT' || state.phase === 'TIEBREAKER') && (
        <div className="phase-enter" style={{ textAlign: 'center', width: '100%', maxWidth: '900px' }}>
          <div className="host-phase-title" style={{ fontSize: '2rem' }}>
            <EmojiText text={state.phase === 'MATCHUP' ? hd.message : hd.roundLabel || hd.message} />
          </div>
          {hd.prompt && <div className="text-muted" style={{ fontSize: '1.4rem', marginBottom: '1.5rem', fontStyle: 'italic' }}>&ldquo;{hd.prompt}&rdquo;</div>}
          {state.phase === 'TIEBREAKER' && (
            <>
              <div className="text-red font-black" style={{ fontSize: '3rem', animation: 'pulseRed 1s infinite' }}>TIEBREAKER: BUTTON MASH!</div>
              <p className="text-muted">{hd.subMessage}</p>
            </>
          )}

          <TimerBar secondsLeft={secondsLeft} pct={pct} color={state.phase === 'TIEBREAKER' ? 'var(--party-red)' : 'var(--party-cyan)'} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginTop: '1.5rem' }}>
            {(hd.answers || []).map((ans: any) => {
              const result = state.phase === 'MATCH_RESULT';
              const isWinner = result && hd.winner?.key === ans.key;
              const isLoser = result && hd.loser?.key === ans.key;
              const votes = result ? hd.votes?.[ans.key] ?? 0 : null;
              const author = isWinner ? hd.winnerAuthor : isLoser ? hd.loserAuthor : null;
              return (
                <div key={ans.slot} className="party-card" style={{
                  border: `4px solid ${isWinner ? 'var(--party-green)' : isLoser ? 'var(--party-border)' : 'var(--party-cyan)'}`,
                  opacity: isLoser ? 0.45 : 1, transform: isWinner ? 'scale(1.05)' : 'none', transition: 'all 0.3s',
                }}>
                  {!hd.prompt && ans.prompt && (
                    <div style={{ fontSize: '0.95rem', color: 'var(--party-text-muted)', fontStyle: 'italic', marginBottom: '0.6rem' }}>&ldquo;{ans.prompt}&rdquo;</div>
                  )}
                  <div style={{ fontSize: '2rem', fontWeight: 900, marginBottom: '1rem' }}>{ans.answer}</div>
                  {result && (
                    <>
                      <div style={{ fontSize: '1.5rem', color: isWinner ? 'var(--party-green)' : 'var(--party-text-muted)' }}>{plural(votes ?? 0, 'vote')}</div>
                      {author && (
                        <div style={{ marginTop: '0.4rem', fontWeight: 800, color: state.players[author]?.avatarColor }}>
                          {state.players[author]?.avatar} {playerName(author)}
                        </div>
                      )}
                      <VoterFaces ids={hd.voters?.[ans.key]} players={state.players} />
                      {hd.audienceTally && (
                        <div style={{ fontSize: '0.85rem', color: 'var(--party-cyan)', fontWeight: 800, marginTop: '0.5rem' }}>
                          👀 {hd.audienceTally[ans.key] || 0} audience
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          {state.phase === 'MATCH_RESULT' && hd.winnerAuthor && (
            <div style={{ marginTop: '2rem', fontSize: '1.5rem', color: 'var(--party-green)' }}>
              {playerName(hd.winnerAuthor)} goes through (+{hd.points} pts)
              {hd.decidedBy === 'audience' && ' · the audience broke the tie'}
              {hd.decidedBy === 'mash' && ' · won the button mash'}
              {hd.decidedBy === 'coin' && ' · won the coin flip'}
            </div>
          )}
        </div>
      )}

      {state.phase === 'CHAMPION' && hd.champion && (
        <div className="phase-enter" style={{ textAlign: 'center', width: '100%', maxWidth: '900px' }}>
          <div style={{ fontSize: '5rem' }}>🏆</div>
          <div className="host-phase-title">Tournament Champion!</div>
          {hd.champion.prompt && <div className="text-muted" style={{ fontSize: '1.3rem', fontStyle: 'italic' }}>&ldquo;{hd.champion.prompt}&rdquo;</div>}
          <div style={{ fontSize: 'clamp(2.5rem, 5vw, 4rem)', fontWeight: 900, margin: '1rem 0', color: 'var(--party-yellow)' }}>{hd.champion.answer}</div>
          <div style={{ fontSize: '2rem', fontWeight: 900, color: state.players[hd.championAuthor]?.avatarColor }}>
            {state.players[hd.championAuthor]?.avatar} {playerName(hd.championAuthor)}
          </div>
          <div style={{ marginTop: '1.5rem', fontSize: '1.3rem' }}>
            {hd.predictors?.length
              ? <>🔮 Called it (+{hd.oraclePoints}): {hd.predictors.map((pid: string) => playerName(pid)).join(', ')}</>
              : '🔮 Nobody saw this one coming!'}
          </div>
          <VoterFaces ids={hd.predictors} players={state.players} />
        </div>
      )}
    </>
  );
}

/** Counts taps on the phone and sends the running total about twice a second (one write per tap flooded the server). */
function MashButton({ sendAction }: { sendAction: (action: any) => Promise<boolean> }) {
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

export function BracketBattlesPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [inputValue, setInputValue] = useState('');

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setInputValue('');
  }, [state?.phase, state?.data?.phase, state?.data?.prompt, state?.data?.matchId]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };
  const playerName = (pid?: string) => (pid && state.players[pid]?.name) || 'Someone';

  return (
    <>
      {pd?.phase === 'PROMPTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '1rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>🏆 Bracket Battles</div>
          <div className="player-prompt-box">&ldquo;{pd.prompt}&rdquo;</div>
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
          <div style={{ textAlign: 'center', color: 'var(--party-text-muted)', fontSize: '0.85rem', marginBottom: '1rem' }}>Which answer will win the whole bracket?</div>
          {voted ? <div className="player-waiting"><div className="player-waiting-title">Predicted!</div></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', overflowY: 'auto' }}>
              {pd.entries?.map((e: any) => (
                <button key={e.key} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_PREDICTION', key: e.key })}>
                  {e.answer}
                  {e.prompt && <div style={{ fontSize: '0.75rem', fontWeight: 600, opacity: 0.7, marginTop: '0.25rem' }}>&ldquo;{e.prompt}&rdquo;</div>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'WAITING' && (
        <div className="player-waiting" style={{ gap: '0.85rem' }}>
          <div style={{ fontSize: '2.5rem' }}>{pd.onScreen ? '📺' : '⏳'}</div>
          <div className="player-waiting-title">{pd.onScreen ? 'You’re on screen now!' : 'Hang tight…'}</div>
          {pd.message && <div className="player-waiting-sub" style={{ textAlign: 'center' }}>{pd.message}</div>}
          {pd.myAnswer && (
            <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--party-text-muted)', textTransform: 'uppercase' }}>Your answer</div>
              {pd.myPrompt && <div style={{ fontSize: '0.85rem', fontStyle: 'italic', color: 'var(--party-text-muted)', margin: '0.25rem 0' }}>&ldquo;{pd.myPrompt}&rdquo;</div>}
              <div style={{ fontSize: '1.2rem', fontWeight: 900 }}>{pd.myAnswer}</div>
            </div>
          )}
          {pd.predicted && (
            <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center', border: '2px solid var(--party-cyan)' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--party-cyan)', textTransform: 'uppercase' }}>🔮 Your champion pick</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 900 }}>{pd.predicted.answer}</div>
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'MATCHUP' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            ⚔️ {pd.roundLabel ? <EmojiText text={pd.roundLabel} /> : 'Vote!'}
          </div>
          {pd.prompt && <div className="player-prompt-text" style={{ textAlign: 'center', marginBottom: '1.5rem', fontSize: '1.1rem' }}>&ldquo;{pd.prompt}&rdquo;</div>}
          {/* The server remembers the vote, so a refreshed phone still shows it as cast. */}
          {voted || pd.voted ? <div className="player-waiting"><div className="player-waiting-title">Voted!</div></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
              {pd.answers?.map((a: any) => (
                <button key={a.slot} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', slot: a.slot })}>
                  {a.answer}
                  {!pd.prompt && a.prompt && <div style={{ fontSize: '0.75rem', fontWeight: 600, opacity: 0.7, marginTop: '0.25rem' }}>&ldquo;{a.prompt}&rdquo;</div>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'TIEBREAKER' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, color: 'var(--party-red)', marginBottom: '0.5rem', fontSize: '1.2rem' }}>TIE BREAKER!</div>
          {pd.answers && pd.mySide && (
            <div style={{ textAlign: 'center', fontWeight: 800, marginBottom: '0.5rem' }}>
              Mash for &ldquo;{pd.answers.find((a: any) => a.slot === pd.mySide)?.answer}&rdquo;
            </div>
          )}
          <MashButton key={`tb-${pd.matchId}`} sendAction={sendAction} />
        </div>
      )}
      {pd?.phase === 'MATCH_RESULT' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          <div style={{ fontSize: '2.5rem' }}>🏆</div>
          <div className="player-waiting-title">Matchup Winner!</div>
          {hd.winner && (
            <div className="party-card" style={{ width: '100%', padding: '1.25rem', textAlign: 'center', border: '2px solid var(--party-green)' }}>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-green)' }}>&ldquo;{hd.winner.answer}&rdquo;</div>
              {hd.votes && <div style={{ fontSize: '0.9rem', color: 'var(--party-text-muted)', marginTop: '0.35rem' }}>{plural(hd.votes[hd.winner.key] || 0, 'vote')}</div>}
              {hd.winnerAuthor && state.players[hd.winnerAuthor] && (
                <div style={{ marginTop: '0.5rem', fontWeight: 800, color: state.players[hd.winnerAuthor]?.avatarColor }}>
                  By {state.players[hd.winnerAuthor]?.avatar} {playerName(hd.winnerAuthor)}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'CHAMPION' && pd.champion && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          <div style={{ fontSize: '3rem' }}>{pd.isChampion ? '👑' : pd.predictedCorrectly ? '🔮' : '🏆'}</div>
          <div className="player-waiting-title">
            {pd.isChampion ? 'You’re the champion!' : pd.predictedCorrectly ? 'You called it!' : pd.predicted ? 'Not your pick this time' : 'We have a champion!'}
          </div>
          <div className="party-card" style={{ width: '100%', padding: '1.25rem', textAlign: 'center', border: '2px solid var(--party-yellow)' }}>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-yellow)' }}>&ldquo;{pd.champion.answer}&rdquo;</div>
            <div style={{ marginTop: '0.5rem', fontWeight: 800, color: state.players[pd.championAuthor]?.avatarColor }}>
              By {state.players[pd.championAuthor]?.avatar} {playerName(pd.championAuthor)}
            </div>
          </div>
          {pd.predictedCorrectly && <div style={{ fontWeight: 900, color: 'var(--party-green)' }}>+750 Oracle bonus</div>}
        </div>
      )}
    </>
  );
}
