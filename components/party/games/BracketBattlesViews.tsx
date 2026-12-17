'use client';

import { useEffect, useRef, useState } from 'react';
import { safetyQuip } from '@/components/party/PhoneExtras';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal } from '@/components/party/show/reveal';
import { EmojiText } from './shared';
import { FaceRow, PointsPop, StatusDots, VoteBar, Who, pluralize, useResultReveal } from './comedyShow';

// Bracket Battles' screens: on the TV the prompt, the bracket, each matchup and the champion;
// on the phone the answer box, the champion prediction, the votes and the waiting screens.
// The game itself is lib/party/games/bracket-battles.ts. Answers are known by entry key and
// votes by side ('a'/'b'): authors only appear once a match is decided.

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

function TimerBar({ secondsLeft, pct, color, small }: { secondsLeft: number | null; pct: number; color: string; small?: boolean }) {
  if (secondsLeft === null) return null;
  return (
    <div className="comedy-timer" style={{ maxWidth: small ? 300 : 600 }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0, height: small ? 6 : undefined }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: color }} /></div>
      <div className="comedy-timer-num" style={small ? { fontSize: '1.2rem' } : undefined}>{Math.ceil(secondsLeft)}</div>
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
        <div className="host-prompting phase-enter comedy-stack" style={{ textAlign: 'center' }}>
          <div className="host-phase-title"><EmojiText text="🏆 Bracket Battles" /></div>
          <p className="host-prompting-sub">{hd.subMessage || 'Check your phone and write your answer!'}</p>
          <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" />
          <StatusDots seated={seated} done={state.done} />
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

      {(state.phase === 'MATCHUP' || state.phase === 'TIEBREAKER') && (
        <div className={`phase-enter comedy-stack${hd.isFinal ? ' bracket-final' : ''}`} style={{ textAlign: 'center', width: '100%', maxWidth: '1000px' }}>
          {hd.isFinal && state.phase === 'MATCHUP' ? (
            <>
              <div className="bracket-final-banner"><EmojiText text="🏆 THE FINAL 🏆" /></div>
              <div className="comedy-kicker">Winner takes the crown · worth {(hd.points || 1250).toLocaleString()} points</div>
            </>
          ) : (
            <div className="host-phase-title comedy-title-sm">
              <EmojiText text={state.phase === 'MATCHUP' ? hd.message : hd.roundLabel || hd.message} />
            </div>
          )}
          {hd.prompt && <div className="text-muted bracket-prompt">&ldquo;{hd.prompt}&rdquo;</div>}
          {state.phase === 'TIEBREAKER' && (
            <>
              <div className="text-red font-black" style={{ fontSize: 'clamp(2rem, 6vh, 3rem)', animation: 'pulseRed 1s infinite' }}>TIEBREAKER: BUTTON MASH!</div>
              <p className="text-muted">{hd.subMessage}</p>
            </>
          )}
          <TimerBar secondsLeft={secondsLeft} pct={pct} color={state.phase === 'TIEBREAKER' ? 'var(--party-red)' : hd.isFinal ? 'var(--party-yellow)' : 'var(--party-cyan)'} />
          <div className="bracket-versus">
            {(hd.answers || []).map((ans: any, i: number) => (
              <div key={ans.slot} className="party-card bracket-card" style={{ animationDelay: `${i * 200}ms` }}>
                {!hd.prompt && ans.prompt && <div className="bracket-card-prompt">&ldquo;{ans.prompt}&rdquo;</div>}
                <div className="bracket-card-answer">{ans.answer}</div>
              </div>
            ))}
            <div className="bracket-vs" aria-hidden>VS</div>
          </div>
        </div>
      )}

      {state.phase === 'MATCH_RESULT' && <BracketMatchResult state={state} secondsLeft={secondsLeft} pct={pct} />}

      {state.phase === 'CHAMPION' && hd.champion && <BracketChampion state={state} playerName={playerName} />}
    </>
  );
}

/** A decided match, in beats: voters' faces → the vote bars → the authors → the points. */
function BracketMatchResult({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData;
  const step = useResultReveal(`bracket-${hd.matchId}`, hd.revealTimeline, 3);
  const total = (hd.answers || []).reduce((sum: number, a: any) => sum + (hd.votes?.[a.key] ?? 0), 0);
  const winnerName = state.players[hd.winnerAuthor]?.name || 'Someone';
  return (
    <div className={`phase-enter comedy-stack${hd.isFinal ? ' bracket-final' : ''}`} style={{ textAlign: 'center', width: '100%', maxWidth: '1000px' }}>
      <div className="host-phase-title comedy-title-sm"><EmojiText text={hd.roundLabel || hd.message} /></div>
      {hd.prompt && <div className="text-muted bracket-prompt">&ldquo;{hd.prompt}&rdquo;</div>}
      <TimerBar secondsLeft={secondsLeft} pct={pct} color="var(--party-cyan)" small />
      <div className="bracket-versus result">
        {(hd.answers || []).map((ans: any) => {
          const isWinner = hd.winner?.key === ans.key;
          const author = isWinner ? hd.winnerAuthor : hd.loserAuthor;
          const votes = hd.votes?.[ans.key] ?? 0;
          return (
            <div key={ans.slot} className={`party-card bracket-card${step >= 2 ? (isWinner ? ' won' : ' lost') : ''}`}>
              {!hd.prompt && ans.prompt && <div className="bracket-card-prompt">&ldquo;{ans.prompt}&rdquo;</div>}
              <div className="bracket-card-answer">{ans.answer}</div>
              <FaceRow ids={hd.voters?.[ans.key]} players={state.players} step={step} at={0} />
              <VoteBar share={total ? votes / total : 0} step={step} at={1} label={pluralize(votes, 'vote')}
                color={isWinner ? 'var(--party-green)' : 'var(--party-purple-lt)'} />
              <div className="comedy-match-foot">
                <Reveal step={step} at={2} effect="slam" inline><Who id={author} players={state.players} className="comedy-author" /></Reveal>
                <PointsPop points={hd.earned?.[author] ?? 0} step={step} at={3} />
              </div>
              {hd.audienceTally && (
                <Reveal step={step} at={3} effect="fade" className="comedy-audience">👀 {hd.audienceTally[ans.key] || 0} audience</Reveal>
              )}
            </div>
          );
        })}
      </div>
      <Reveal step={step} at={2} effect="slam" className="bracket-advance">
        {hd.isFinal ? `🏆 ${winnerName} wins the final!` : `${winnerName} goes through!`}
        <Reveal step={step} at={3} effect="fade" inline className="bracket-advance-note">
          {hd.decidedBy === 'audience' && ' · the audience broke the tie'}
          {hd.decidedBy === 'mash' && ' · won the button mash'}
          {hd.decidedBy === 'coin' && ' · won the coin flip'}
        </Reveal>
      </Reveal>
    </div>
  );
}

/** The finale, built up: a drumroll, the champion answer, its author, who called it, the oracle points. */
function BracketChampion({ state, playerName }: { state: any; playerName: (pid?: string) => string }) {
  const hd = state.hostData;
  const step = useResultReveal(`bracket-champion-${hd.champion?.key}`, hd.revealTimeline, 4);
  return (
    <div className={`phase-enter comedy-stack bracket-champion${step >= 1 ? ' crowned' : ''}`} style={{ textAlign: 'center', width: '100%', maxWidth: '1000px' }}>
      <div className="bracket-trophy" aria-hidden>🏆</div>
      <div className={`bracket-drumroll${step >= 1 ? ' done' : ''}`}>{step >= 1 ? 'Tournament Champion!' : 'And your champion is…'}</div>
      {hd.champion.prompt && <div className="text-muted bracket-prompt">&ldquo;{hd.champion.prompt}&rdquo;</div>}
      <Reveal step={step} at={1} effect="slam" className="bracket-champion-answer">{hd.champion.answer}</Reveal>
      <Reveal step={step} at={2} effect="slam" className="bracket-champion-author">
        <Who id={hd.championAuthor} players={state.players} />
      </Reveal>
      <Reveal step={step} at={3} effect="fade" className="bracket-called">
        {hd.predictors?.length
          ? <>🔮 Called it: {hd.predictors.map((pid: string) => playerName(pid)).join(', ')}</>
          : '🔮 Nobody saw this one coming!'}
      </Reveal>
      {hd.predictors?.length > 0 && <FaceRow ids={hd.predictors} players={state.players} step={step} at={3} />}
      {hd.predictors?.length > 0 && (
        <Reveal step={step} at={4} effect="pop" inline className="comedy-points">+{(hd.oraclePoints || 750).toLocaleString()} each</Reveal>
      )}
    </div>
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
  const waitProps = { waitingOn: state.waitingOn, players: state.players, meId: state.me?.id as string | undefined };

  return (
    <>
      {pd?.phase === 'PROMPTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '1rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>🏆 Bracket Battles</div>
          <div className="player-prompt-box">&ldquo;{pd.prompt}&rdquo;</div>
          {voted ? <PhoneWaiting {...waitProps} title="Answer locked in ✓" detail={inputValue} tip="Next: predict which answer wins the whole bracket." /> : (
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
          {voted ? <PhoneWaiting {...waitProps} title="Prediction locked in ✓" tip="Call the champion right for +750." /> : (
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
        <PhoneWaiting
          {...waitProps}
          title={pd.onScreen ? 'You’re on screen! 📺' : state.phase === 'TIEBREAKER' ? 'Tiebreaker! 🔨' : pd.predicted ? 'Prediction locked in ✓' : pd.myAnswer ? 'Answer locked in ✓' : 'Hang tight…'}
          detail={(pd.myAnswer || pd.predicted) ? (
            <>
              {pd.myAnswer && (
                <div className="comedy-wait-pair">
                  {pd.myPrompt && <span className="comedy-wait-prompt">“{pd.myPrompt}”</span>}
                  <span>Yours: {pd.myAnswer}</span>
                </div>
              )}
              {pd.predicted && <div className="comedy-wait-pair"><span className="comedy-wait-prompt">🔮 Your champion pick</span><span>{pd.predicted.answer}</span></div>}
            </>
          ) : undefined}
          tip={pd.onScreen ? 'Let the crowd decide. No campaigning!' : pd.message}
        />
      )}
      {pd?.phase === 'MATCHUP' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1rem', color: 'var(--party-cyan)', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            ⚔️ {pd.roundLabel ? <EmojiText text={pd.roundLabel} /> : 'Vote!'}
          </div>
          {pd.prompt && <div className="player-prompt-text" style={{ textAlign: 'center', marginBottom: '1.5rem', fontSize: '1.1rem' }}>&ldquo;{pd.prompt}&rdquo;</div>}
          {/* The server remembers the vote, so a refreshed phone still shows it as cast. */}
          {voted || pd.voted ? (
            <PhoneWaiting {...waitProps} title="Vote locked in ✓" detail={pd.answers?.find((a: any) => a.slot === pd.voted)?.answer} tip={pd.isFinal ? 'This is the final: the winner is crowned champion.' : 'Every vote is worth +100 to its answer’s author.'} />
          ) : (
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
          {pd.myRole && (
            <div className={`comedy-own${pd.myRole === 'winner' || pd.myPick === 'won' ? ' good' : ''}`} role="status">
              {pd.myRole === 'winner'
                ? (pd.isFinal ? `🏆 You won the final! +${(pd.myPoints || 0).toLocaleString()}` : `Your answer goes through! +${(pd.myPoints || 0).toLocaleString()}`)
                : pd.myRole === 'loser'
                ? `Knocked out${pd.myPoints ? `, but +${pd.myPoints.toLocaleString()} for your votes` : ''}`
                : pd.myPick === 'won' ? 'Your pick went through ✓' : 'Your pick is out ✗'}
            </div>
          )}
          <div className="player-waiting-title">{pd.isFinal ? 'Final winner!' : 'Matchup winner!'}</div>
          {hd.winner && (
            <div className="party-card" style={{ width: '100%', padding: '1.25rem', textAlign: 'center', border: '2px solid var(--party-green)' }}>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-green)' }}>&ldquo;{hd.winner.answer}&rdquo;</div>
              {hd.votes && <div style={{ fontSize: '0.9rem', color: 'var(--party-text-muted)', marginTop: '0.35rem' }}>{pluralize(hd.votes[hd.winner.key] || 0, 'vote')}</div>}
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
