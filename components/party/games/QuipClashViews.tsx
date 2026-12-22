'use client';

import { useEffect, useState } from 'react';
import { safetyQuip } from '@/components/party/PhoneExtras';
import { useHasTv, useWatchTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal } from '@/components/party/show/reveal';
import { EmojiText } from './shared';
import { FaceRow, MultiplierBadge, PointsPop, StatusDots, VoteBar, Who, pluralize, useResultReveal } from './comedyShow';

// Quip Clash's screens: on the TV the answer status, the head-to-head vote and its sequenced
// results, and the Final Round (one prompt, three votes each); on the phone the answer boxes,
// the votes, the waiting screen and your own result first.
// The game itself is lib/party/games/quip-clash.ts.

function TimerRow({ secondsLeft, pct, max = 600, small }: { secondsLeft: number | null; pct: number; max?: number; small?: boolean }) {
  if (secondsLeft === null) return null;
  const low = pct < 25;
  return (
    <div className="comedy-timer" style={{ maxWidth: max }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0, height: small ? 6 : undefined }}>
        <div className="host-timer-bar" style={{ width: `${pct}%`, background: low ? 'var(--party-red)' : 'var(--party-purple-lt)' }} />
      </div>
      <div className="comedy-timer-num" style={{ color: low ? 'var(--party-red)' : undefined, fontSize: small ? '1.2rem' : undefined }}>{Math.ceil(secondsLeft)}</div>
    </div>
  );
}

/** "Round 2 · ×2 points" or the Final Round's rules, so the TV announces the stakes. */
function StakesBanner({ hd }: { hd: any }) {
  if (hd.finalRound) {
    return <div className="comedy-stakes final">🔥 Everyone answers one prompt · 3 votes each · ×{hd.multiplier || 3} points</div>;
  }
  if ((hd.multiplier || 1) > 1) return <div className="comedy-stakes">Round {hd.round}: every vote is worth ×{hd.multiplier}!</div>;
  return null;
}

export function QuipClashHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="host-prompting phase-enter comedy-stack">
          <div className={`host-phase-title${hd.finalRound ? ' comedy-final-title' : ''}`}>
            <EmojiText text={hd.finalRound ? '🔥 Final Round!' : (hd.round || 1) > 1 ? `Round ${hd.round}` : 'Time to be Funny!'} />
          </div>
          <p className="host-prompting-sub">
            {hd.finalRound ? 'One prompt for everyone. Answer it on your phone!' : 'Check your phone and type your answers!'}
          </p>
          <StakesBanner hd={hd} />
          <TimerRow secondsLeft={secondsLeft} pct={pct} />
          <StatusDots seated={seated} done={state.done} />
        </div>
      )}
      {state.phase === 'VOTING' && (
        <div className="host-voting phase-enter comedy-stack">
          <div className="comedy-kicker">
            {hd.totalPrompts ? `Prompt ${hd.promptNumber} of ${hd.totalPrompts}` : null}
            <MultiplierBadge multiplier={hd.multiplier} />
          </div>
          <TimerRow secondsLeft={secondsLeft} pct={pct} max={500} />
          <div className="host-prompt-display">
            <div className="host-prompt-text">&ldquo;{hd.prompt}&rdquo;</div>
          </div>
          <div className="host-answers-grid comedy-answers-2">
            {hd.answers?.map((a: any, idx: number) => (
              <div key={idx} className="host-answer-card"><div className="host-answer-text">{a.answer}</div></div>
            ))}
          </div>
        </div>
      )}
      {state.phase === 'FINAL_VOTING' && (
        <div className="phase-enter comedy-stack comedy-wide">
          <div className="host-phase-title comedy-final-title comedy-title-sm"><EmojiText text="🔥 Final Round" /></div>
          <p className="host-prompting-sub comedy-sub-tight">Spread your {hd.votesEach || 3} votes on your phone · never on your own · {(hd.voteValue || 1500).toLocaleString()} pts a vote</p>
          <TimerRow secondsLeft={secondsLeft} pct={pct} max={500} small />
          <div className="host-prompt-display comedy-prompt-tight">
            <div className="host-prompt-text">&ldquo;{hd.prompt}&rdquo;</div>
          </div>
          <div className="comedy-final-grid" data-count={hd.answers?.length || 0}>
            {hd.answers?.map((a: any, i: number) => (
              <div key={a.id} className="comedy-final-card" style={{ animationDelay: `${i * 120}ms` }}>
                <div className="comedy-final-answer">{a.answer}</div>
              </div>
            ))}
          </div>
          <StatusDots seated={seated} done={state.done} />
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && hd.tally && <QuipMatchResult state={state} secondsLeft={secondsLeft} pct={pct} />}
      {state.phase === 'FINAL_ROUND_RESULTS' && Array.isArray(hd.results) && <QuipFinalResult state={state} />}
    </>
  );
}

/**
 * One matchup's result, in beats: voters' faces land → the vote bars fill → the authors slam in →
 * the points pop (→ CLEAN SWEEP!). A forfeit is shorter: the empty side, the winner, the points.
 */
function QuipMatchResult({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const hd = state.hostData;
  const forfeit = !!hd.forfeit;
  const key = `quip-${hd.round}-${hd.promptNumber}`;
  const step = useResultReveal(key, hd.revealTimeline, forfeit ? 2 : 3);
  const ids = Object.keys(hd.tally);
  const total = ids.reduce((sum, id) => sum + (hd.tally[id] || 0), 0);
  const best = Math.max(0, ...ids.map((id) => hd.tally[id] || 0));
  const authorBeat = forfeit ? 1 : 2;
  const pointsBeat = forfeit ? 2 : 3;
  return (
    <div className="host-round-results phase-enter comedy-stack">
      <div className="comedy-kicker">
        {hd.totalPrompts ? `Prompt ${hd.promptNumber} of ${hd.totalPrompts}` : null}
        <MultiplierBadge multiplier={hd.multiplier} />
      </div>
      <p className="host-round-prompt-text comedy-prompt-quote">&ldquo;{hd.prompt}&rdquo;</p>
      <TimerRow secondsLeft={secondsLeft} pct={pct} max={300} small />
      <div className="comedy-match">
        {ids.map((pid) => {
          const won = forfeit ? hd.forfeit === pid : (hd.tally[pid] || 0) === best && best > 0;
          const hasAnswer = !!hd.answers?.[pid];
          return (
            <div key={pid} className={`comedy-match-card${won && step >= authorBeat ? ' won' : ''}${!won && step >= authorBeat ? ' lost' : ''}`}>
              <div className={`comedy-match-answer${hasAnswer ? '' : ' empty'}`}>{hasAnswer ? hd.answers[pid] : '🏳️ No answer'}</div>
              {forfeit ? (
                <Reveal step={step} at={0} effect="fade" className="comedy-forfeit-note">
                  {hd.forfeit === pid ? 'Wins by forfeit' : 'Too slow!'}
                </Reveal>
              ) : (
                <>
                  <FaceRow ids={hd.voters?.[pid]} players={state.players} step={step} at={0} />
                  <VoteBar share={total ? (hd.tally[pid] || 0) / total : 0} step={step} at={1} label={pluralize(hd.tally[pid] || 0, 'vote')}
                    color={won ? 'var(--party-yellow)' : 'var(--party-purple-lt)'} />
                </>
              )}
              <div className="comedy-match-foot">
                <Reveal step={step} at={authorBeat} effect="slam" inline><Who id={pid} players={state.players} className="comedy-author" /></Reveal>
                <PointsPop points={hd.points?.[pid] ?? 0} step={step} at={pointsBeat} />
              </div>
              {hd.audienceTally && (
                <Reveal step={step} at={pointsBeat} effect="fade" className="comedy-audience">
                  👀 {hd.audienceTally[pid] || 0} audience{hd.audienceFavorite === pid ? ' · favourite +250' : ''}
                </Reveal>
              )}
            </div>
          );
        })}
        {hd.quipLash && (
          <Reveal step={step} at={4} effect="slam" className="comedy-sweep">
            ⚡ CLEAN SWEEP! ⚡<span className="comedy-sweep-who">{state.players[hd.quipLash]?.name} took every vote</span>
          </Reveal>
        )}
      </div>
    </div>
  );
}

/** The Final Round's answers, fewest votes first, building to the winner. */
function QuipFinalResult({ state }: { state: any }) {
  const hd = state.hostData;
  const results: any[] = hd.results;
  const lastPoints = Math.max(1, results.length * 2 - 1);
  const step = useResultReveal(`quip-final-${hd.round}`, hd.revealTimeline, lastPoints);
  const crownBeat = results.length * 2;
  const winners: string[] = hd.winners || [];
  return (
    <div className="phase-enter comedy-stack comedy-wide">
      <div className="host-phase-title comedy-final-title comedy-title-sm"><EmojiText text="🔥 Final Round Results" /></div>
      <p className="host-round-prompt-text comedy-prompt-quote">&ldquo;{hd.prompt}&rdquo;</p>
      <div className="comedy-final-grid" data-count={results.length}>
        {results.map((r, i) => {
          const crowned = step >= crownBeat && winners.includes(r.pid);
          const counts = Object.fromEntries((r.voters || []).map((v: any) => [v.pid, v.count]));
          return (
            <div key={r.id} className={`comedy-final-card${crowned ? ' won' : ''}`}>
              {crowned && <div className="comedy-crown" aria-hidden>👑</div>}
              <div className="comedy-final-answer">{r.answer}</div>
              {hd.forfeit ? (
                <Reveal step={step} at={i * 2} effect="fade" className="comedy-forfeit-note">The only answer in!</Reveal>
              ) : (
                <FaceRow ids={(r.voters || []).map((v: any) => v.pid)} counts={counts} players={state.players} step={step} at={i * 2} empty="No votes" />
              )}
              <Reveal step={step} at={i * 2 + 1} effect="slam" className="comedy-final-foot">
                <Who id={r.pid} players={state.players} className="comedy-author" />
                <span className="comedy-final-votes">{hd.forfeit ? '' : pluralize(r.votes, 'vote')}</span>
                <span className="comedy-points">+{(r.points || 0).toLocaleString()}</span>
              </Reveal>
            </div>
          );
        })}
      </div>
      <Reveal step={step} at={crownBeat} effect="slam" className="comedy-final-banner">
        {winners.length ? `🏆 ${winners.map((id) => state.players[id]?.name || '?').join(' & ')} ${winners.length > 1 ? 'share' : 'wins'} the Final Round!` : 'Nobody won a vote!'}
      </Reveal>
    </div>
  );
}

// ─── Phone ──────────────────────────────────────────────────────────────────

const answeredAll = (pd: any) => Array.isArray(pd?.answers) && pd.answers.length > 0 && pd.answers.every(Boolean);

/** Your own result, first thing on the phone's results screen. */
function QuipOwnOutcome({ state, mine, hd, final }: { state: any; mine: any; hd: any; final?: boolean }) {
  if (!mine) return null;
  let line: string;
  let good = false;
  if (mine.role === 'author') {
    if (hd.forfeit && !final) {
      line = mine.won ? `Win by forfeit! +${mine.points.toLocaleString()}` : `No answer from you, so it went to ${state.players[hd.forfeit]?.name || 'your rival'}`;
      good = mine.won;
    } else if (mine.sweep) {
      line = `⚡ CLEAN SWEEP! Every vote was yours: +${mine.points.toLocaleString()}`;
      good = true;
    } else if (final && mine.won) {
      line = `🏆 You won the Final Round! ${pluralize(mine.votes, 'vote')}: +${mine.points.toLocaleString()}`;
      good = true;
    } else {
      line = `Your answer ${mine.won ? 'won' : 'got'} ${pluralize(mine.votes, 'vote')}${mine.won ? '!' : '.'} +${(mine.points || 0).toLocaleString()}`;
      good = mine.won;
    }
  } else {
    const author = state.players[mine.votedFor]?.name;
    line = mine.won ? `You backed the winner${author ? `: ${author}` : ''} ✓` : `Your pick${author ? ` (${author})` : ''} lost this one`;
    good = mine.won;
  }
  return <div className={`comedy-own${good ? ' good' : ''}`} role="status">{line}</div>;
}

/** The Final Round ballot: tap an answer to give it a vote (stacking is fine), then lock in all three. */
function FinalBallot({ pd, sendAction }: { pd: any; sendAction: (action: any) => Promise<boolean> }) {
  const each: number = pd.votesEach || 3;
  const [given, setGiven] = useState<Record<string, number>>({});
  const [sending, setSending] = useState(false);
  const used = Object.values(given).reduce((a, b) => a + b, 0);
  const add = (id: string) => setGiven((g) => (used >= each ? g : { ...g, [id]: (g[id] || 0) + 1 }));
  const remove = (id: string) => setGiven((g) => {
    const next = { ...g };
    if ((next[id] || 0) > 1) next[id] -= 1; else delete next[id];
    return next;
  });
  const lockIn = async () => {
    setSending(true);
    if (!(await sendAction({ type: 'SUBMIT_FINAL_VOTES', votes: given }))) setSending(false);
  };
  return (
    <div className="comedy-ballot">
      <div className="comedy-ballot-left" aria-live="polite">
        {Array.from({ length: each }, (_, i) => <span key={i} className={`comedy-ballot-pip${i < used ? ' used' : ''}`} aria-hidden>●</span>)}
        <span>{used < each ? `${each - used} vote${each - used === 1 ? '' : 's'} left` : 'All votes placed'}</span>
      </div>
      {pd.answers?.map((a: any) => (
        <div key={a.id} className={`comedy-ballot-row${given[a.id] ? ' picked' : ''}`}>
          <button type="button" className="player-vote-btn comedy-ballot-btn" onClick={() => add(a.id)} disabled={used >= each}>
            {a.answer}
            {given[a.id] ? <span className="comedy-ballot-count">{'●'.repeat(given[a.id])}</span> : null}
          </button>
          {given[a.id] ? (
            <button type="button" className="comedy-ballot-minus" onClick={() => remove(a.id)} aria-label={`Take a vote off “${a.answer}”`}>−</button>
          ) : null}
        </div>
      ))}
      <button type="button" className="party-btn party-btn-primary" disabled={used !== each || sending} onClick={lockIn}>
        {used === each ? 'Lock in my votes 🔒' : `Place all ${each} votes`}
      </button>
    </div>
  );
}

export function QuipClashPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [answers, setAnswers] = useState(['', '']);
  const [voted, setVoted] = useState<string | null>(null);
  const hasTv = useHasTv();
  const watchTv = useWatchTv();
  /** The answer mine is up against: on the TV, or on my own phone without one. */
  const rival = pd?.phase === 'WAITING' && pd.myAnswer ? pd.answers?.find((a: any) => a.answer !== pd.myAnswer)?.answer : undefined;

  // New prompts (next Quip Clash round) start with empty answer boxes.
  const promptKey = JSON.stringify(state?.data?.prompts ?? null);
  useEffect(() => { setAnswers(['', '']); }, [promptKey]);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(null);
  }, [state?.phase, state?.data?.phase, state?.data?.prompt, state?.data?.round]);

  const submitOnce = async (action: any, text: string) => {
    setVoted(text);
    if (!(await sendAction(action))) setVoted(null);
  };
  const meId: string | undefined = state.me?.id;
  const waitProps = { waitingOn: state.waitingOn, players: state.players, meId };

  return (
    <>
      {pd?.phase === 'PROMPTING' && (answeredAll(pd) ? (
        <PhoneWaiting
          {...waitProps}
          title={pd.finalRound ? 'Final answer in ✓' : 'Answers in ✓'}
          detail={(pd.prompts || []).map((p: string, i: number) => (
            <div key={i} className="comedy-wait-pair"><span className="comedy-wait-prompt">“{p}”</span><span>{pd.answers[i]}</span></div>
          ))}
          tip={pd.finalRound ? 'Final Round: everyone gets 3 votes to spread, and they count for big points.' : 'Short and specific beats long and clever.'}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {pd.finalRound && <div className="comedy-phone-final">🔥 Final Round: one prompt for everyone · ×{pd.multiplier || 3} points</div>}
          {!pd.finalRound && (pd.multiplier || 1) > 1 && <div className="comedy-phone-stakes">Every vote is worth ×{pd.multiplier} this round!</div>}
          {(pd.prompts || []).map((prompt: string, i: number) => (
            <div key={i} className="player-prompt-card">
              <div className="player-prompt-text">&ldquo;{prompt}&rdquo;</div>
              {pd.answers?.[i] ? <div className="player-submitted-badge">✅ Submitted!</div> : (
                <form className="player-answer-row" onSubmit={e => { e.preventDefault(); if (answers[i]?.trim()) sendAction({ type: 'SUBMIT_ANSWER', promptIndex: i, answer: answers[i].trim() }); }}>
                  <input className="player-input" value={answers[i] ?? ''} maxLength={80} placeholder="Be funny…" enterKeyHint="send" autoFocus={i === 0}
                    onChange={e => { const c = [...answers]; c[i] = e.target.value; setAnswers(c); }} />
                  <button type="submit" disabled={!answers[i]?.trim()} className="party-btn party-btn-primary party-btn-inline">Send</button>
                </form>
              )}
              {!pd.answers?.[i] && (
                <button type="button" className="party-safety-btn" onClick={() => { const c = [...answers]; c[i] = safetyQuip(); setAnswers(c); }}>🛟 Safety quip</button>
              )}
            </div>
          ))}
        </div>
      ))}
      {pd?.phase === 'VOTING' && pd.finalRound && (
        pd.voted ? (
          <PhoneWaiting
            {...waitProps}
            title="Votes locked in ✓"
            detail={Object.entries(pd.voted as Record<string, number>).map(([id, n]) => (
              <div key={id} className="comedy-wait-pair"><span>{pd.answers?.find((a: any) => a.id === id)?.answer || '?'}</span><span className="comedy-wait-pips">{'●'.repeat(n)}</span></div>
            ))}
            tip={`The answers are revealed fewest votes first.${hasTv ? ' Watch the TV!' : ''}`}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
            <div className="comedy-phone-final">🔥 Final Round: spread {pd.votesEach || 3} votes · {(pd.voteValue || 1500).toLocaleString()} pts each</div>
            <div className="player-vote-prompt-text text-center">&ldquo;{pd.prompt}&rdquo;</div>
            <FinalBallot key={pd.prompt} pd={pd} sendAction={sendAction} />
          </div>
        )
      )}
      {pd?.phase === 'VOTING' && !pd.finalRound && (
        // The server remembers the vote, so a refreshed phone still shows it as cast.
        voted || pd.voted ? (
          <PhoneWaiting
            {...waitProps}
            title="Vote locked in ✓"
            detail={<><div className="comedy-wait-prompt">“{pd.prompt}”</div><div>{voted || pd.answers?.find((a: any) => a.slot === pd.voted)?.answer}</div></>}
            tip={(pd.multiplier || 1) > 1 ? `Votes are worth ×${pd.multiplier} this round.` : 'If every voter picks the same answer, it’s a clean sweep.'}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
            <div className="player-vote-prompt-text mb-4 text-center">&ldquo;{pd.prompt}&rdquo;</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {pd.answers?.map((a: any) => (
                <button key={a.slot} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', slot: a.slot }, a.answer)}>{a.answer}</button>
              ))}
            </div>
          </div>
        )
      )}
      {pd?.phase === 'WAITING' && (
        state.phase === 'VOTING' && (pd.prompt || hd?.prompt) ? (
          <PhoneWaiting
            {...waitProps}
            title={hasTv ? 'You’re on screen! 🤫' : 'They’re voting on yours! 🤫'}
            detail={<><div className="comedy-wait-prompt">“{pd.prompt || hd.prompt}”</div>{pd.myAnswer && <div>Yours: {pd.myAnswer}</div>}{!hasTv && rival && <div>Theirs: {rival}</div>}</>}
            tip="Keep a straight face: nobody knows which answer is yours."
          />
        ) : (
          <PhoneWaiting {...waitProps} title={watchTv} detail={pd.message} />
        )
      )}
      {state.phase === 'ROUND_RESULTS' && hd?.tally && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <QuipOwnOutcome state={state} mine={pd?.mine} hd={hd} />
          <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>&ldquo;{hd.prompt}&rdquo;</div>
          {Object.keys(hd.tally).map((pid) => {
            const isWinner = hd.quipLash === pid || hd.forfeit === pid;
            return (
              <div key={pid} className={`party-card comedy-phone-result${isWinner ? ' won' : ''}`}>
                <div className="comedy-phone-result-head">
                  <span style={{ fontWeight: 900, color: state.players[pid]?.avatarColor }}>
                    {state.players[pid]?.avatar} {state.players[pid]?.name}
                  </span>
                  <span className="comedy-phone-result-score">
                    {hd.forfeit ? (hd.forfeit === pid ? 'Forfeit win' : '') : pluralize(hd.tally[pid], 'vote')} {hd.quipLash === pid ? '⚡ CLEAN SWEEP!' : ''}
                  </span>
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{hd.answers?.[pid] ? `"${hd.answers[pid]}"` : <em style={{ opacity: 0.6 }}>No answer</em>}</div>
              </div>
            );
          })}
        </div>
      )}
      {state.phase === 'FINAL_ROUND_RESULTS' && Array.isArray(hd?.results) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <QuipOwnOutcome state={state} mine={pd?.mine} hd={hd} final />
          <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>&ldquo;{hd.prompt}&rdquo;</div>
          {[...hd.results].reverse().map((r: any) => (
            <div key={r.id} className={`party-card comedy-phone-result${(hd.winners || []).includes(r.pid) ? ' won' : ''}`}>
              <div className="comedy-phone-result-head">
                <span style={{ fontWeight: 900, color: state.players[r.pid]?.avatarColor }}>{state.players[r.pid]?.avatar} {state.players[r.pid]?.name}</span>
                <span className="comedy-phone-result-score">{pluralize(r.votes, 'vote')} · +{(r.points || 0).toLocaleString()}</span>
              </div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800 }}>&ldquo;{r.answer}&rdquo;</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
