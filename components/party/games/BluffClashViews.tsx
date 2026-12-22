'use client';

import { useEffect, useState } from 'react';
import { useHasTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal } from '@/components/party/show/reveal';
import { EmojiText } from './shared';
import { FaceRow, MultiplierBadge, StatusDots, useResultReveal } from './comedyShow';

// Bluff Clash's screens: the fact, the choices and the reveal on the TV (the lies one at a time,
// then the truth), and on the phone the lie box, the vote and your own result first.
// The game itself is lib/party/games/bluff-clash.ts.

function TimerRow({ secondsLeft, pct }: { secondsLeft: number | null; pct: number }) {
  if (secondsLeft === null) return null;
  return (
    <div className="comedy-timer" style={{ maxWidth: 500 }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
      <div className="comedy-timer-num">{Math.ceil(secondsLeft)}s</div>
    </div>
  );
}

const names = (state: any, ids: string[]) => ids.map((id) => state.players[id]?.name || '?').join(' & ');

export function BluffClashHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  if (!['BLUFFING', 'VOTING', 'ROUND_RESULTS'].includes(state.phase)) return null;
  const big = state.phase === 'BLUFFING';
  const title = big
    ? (hd.finalFib ? '🔥 The Final Fib!' : '🤥 Write a Believable Lie!')
    : state.phase === 'VOTING' ? '🔍 Spot the REAL Truth!' : '🤥 Who Fell for What?';
  return (
    <div className="center-stack phase-enter comedy-stack" style={{ maxWidth: '1300px', width: '100%' }}>
      <div className={`host-phase-title${big ? '' : ' comedy-title-sm'}${hd.finalFib ? ' comedy-final-title' : ''}`}>
        <EmojiText text={title} />
      </div>
      {hd.finalFib && big && <div className="comedy-stakes final">Last fact of the game · every point ×{hd.multiplier}</div>}
      {hd.finalFib && !big && <div className="comedy-kicker"><MultiplierBadge multiplier={hd.multiplier} label="Final Fib" /></div>}
      {state.phase !== 'ROUND_RESULTS' && <TimerRow secondsLeft={secondsLeft} pct={pct} />}
      {/* Once the choices are up they're the main event, so the fact shrinks to fit a 720p TV. */}
      <div className={`host-prompt-display${big ? '' : ' comedy-prompt-tight'}`} style={big ? { margin: '0.5rem 0' } : undefined}>
        <div className="host-prompt-text">{hd.prompt}</div>
      </div>
      {state.phase === 'BLUFFING' && <StatusDots seated={seated} done={state.done} />}
      {state.phase === 'VOTING' && (
        <>
          <div className="comedy-bluff-grid" data-count={hd.choices?.length || 0}>
            {hd.choices?.map((c: any, i: number) => (
              <div key={c.id} className="comedy-bluff-card" style={{ animationDelay: `${i * 90}ms` }}>
                <div className="comedy-bluff-text">{c.text}</div>
              </div>
            ))}
          </div>
          <StatusDots seated={seated} done={state.done} />
        </>
      )}
      {state.phase === 'ROUND_RESULTS' && Array.isArray(hd.revealed) && <BluffReveal state={state} />}
    </div>
  );
}

/**
 * The lies that fooled someone, one at a time: who fell for it → whose lie it was → the points.
 * Then the truth, with everyone who found it. Lies nobody picked are unmasked with the truth.
 */
function BluffReveal({ state }: { state: any }) {
  const hd = state.hostData;
  const order: string[] = hd.revealOrder || [];
  const timeline: number[] = hd.revealTimeline || [];
  const step = useResultReveal(`bluff-${hd.round}`, timeline, timeline.length - 1);
  const truthIdx = Math.max(0, order.length - 1);
  const truthBeat = truthIdx * 3;
  const active = step < 0 ? null : order[Math.min(Math.floor(step / 3), truthIdx)];
  return (
    <div className="comedy-bluff-grid" data-count={hd.revealed.length} data-spotting={active ? 'yes' : undefined}>
      {hd.revealed.map((r: any) => {
        const i = order.indexOf(r.id);
        const base = i >= 0 ? i * 3 : truthBeat;
        const done = i >= 0 && step >= base + 2 && r.id !== active;
        const cls = [
          'comedy-bluff-card', 'result',
          r.id === active ? 'spot' : '',
          r.isTruth && step >= truthBeat ? 'truth' : '',
          !r.isTruth && (done || (i < 0 && step >= truthBeat)) ? 'unmasked' : '',
        ].filter(Boolean).join(' ');
        return (
          <div key={r.id} className={cls}>
            <div className="comedy-bluff-main">
              <div className="comedy-bluff-text">&ldquo;{r.text}&rdquo;</div>
              {r.isTruth ? (
                <Reveal step={step} at={base} effect="slam" className="comedy-bluff-label truth">✅ THE TRUTH</Reveal>
              ) : (
                <Reveal step={step} at={i >= 0 ? base + 1 : truthBeat} effect={i >= 0 ? 'slam' : 'fade'} className="comedy-bluff-label">
                  {r.authorIds.length ? `🤥 ${names(state, r.authorIds)}’s lie` : '🏠 House lie'}
                  {i < 0 ? ' · fooled nobody' : ''}
                </Reveal>
              )}
            </div>
            <div className="comedy-bluff-side">
              {i >= 0 && (
                <FaceRow ids={r.voterIds} players={state.players} step={step} at={r.isTruth ? base + 1 : base} empty={r.isTruth ? 'Nobody found it!' : ''} />
              )}
              {i >= 0 && (r.isTruth ? r.voterIds.length > 0 : r.authorIds.length > 0) && (
                <Reveal step={step} at={base + 2} effect="pop" inline className="comedy-points comedy-bluff-points">
                  {r.isTruth ? `+${(r.pointsEach || 0).toLocaleString()} each` : `+${(r.pointsEach || 0).toLocaleString()}`}
                </Reveal>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Phone ──────────────────────────────────────────────────────────────────

/** Your own round first: what your lie did, then whether you found the truth. */
function BluffOwnOutcome({ state, pd }: { state: any; pd: any }) {
  const lines: { text: string; good: boolean }[] = [];
  if (pd.fooledCount > 0) lines.push({ text: `🤥 Your lie fooled ${pd.fooledCount} ${pd.fooledCount === 1 ? 'person' : 'people'}! +${(pd.fooledPoints || 0).toLocaleString()}`, good: true });
  else if (pd.myLie) lines.push({ text: 'Nobody fell for your lie', good: false });
  if (pd.pickedTruth) {
    lines.push(pd.probed
      ? { text: '✅ You found the truth (no bonus: you hit it while writing)', good: true }
      : { text: `✅ You found the truth! +${(pd.truthPoints || 0).toLocaleString()}`, good: true });
  } else if (pd.fellFor) {
    const by = pd.fellFor.authorIds?.length ? `${names(state, pd.fellFor.authorIds)}’s lie` : 'a house lie';
    lines.push({ text: `❌ You fell for ${by}`, good: false });
  } else if (pd.voted === false) {
    lines.push({ text: '⏰ You didn’t vote this round', good: false });
  }
  if (!lines.length) return pd.message ? <div className="comedy-own">{pd.message}</div> : null;
  const [first, ...rest] = lines;
  return (
    <div className={`comedy-own${first.good ? ' good' : ''}`} role="status">
      {first.text}
      {rest.map((l) => <span key={l.text} className="comedy-own-sub">{l.text}</span>)}
    </div>
  );
}

export function BluffClashPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const hasTv = useHasTv();

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(null);
    setInputValue('');
  }, [state?.phase, state?.data?.phase, state?.data?.prompt, state?.data?.round]);

  const submitOnce = async (action: any, text: string) => {
    setVoted(text);
    if (!(await sendAction(action))) setVoted(null);
  };
  const waitProps = { waitingOn: state.waitingOn, players: state.players, meId: state.me?.id as string | undefined };

  return (
    <>
      {pd?.phase === 'BLUFFING' && (pd.submitted ? (
        <PhoneWaiting
          {...waitProps}
          title="Lie planted 🤥"
          detail={<><div className="comedy-wait-prompt">{pd.prompt}</div><div>“{pd.submitted}”</div></>}
          tip={pd.finalFib ? `The Final Fib: every fooled player is worth ×${pd.multiplier}.` : 'You score 400 for every player who falls for it.'}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          {pd.finalFib ? (
            <div className="comedy-phone-final">🔥 The Final Fib · ×{pd.multiplier} points</div>
          ) : (
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
              🤥 Write a Believable Lie!
            </div>
          )}
          <div className="player-prompt-box">{pd.prompt}</div>
          {pd.truthWarning && (
            <div style={{ background: 'rgba(250, 204, 21, 0.15)', border: '2px solid var(--party-yellow)', borderRadius: '12px', padding: '0.6rem', textAlign: 'center', color: 'var(--party-yellow)', fontWeight: 800, fontSize: '0.85rem' }}>
              {pd.truthWarning}
            </div>
          )}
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
        </div>
      ))}
      {pd?.phase === 'VOTING' && (
        // The server remembers the vote, so a refreshed phone still shows it as cast.
        voted || pd.voted ? (
          <PhoneWaiting
            {...waitProps}
            title="Choice locked in ✓"
            detail={<><div className="comedy-wait-prompt">{pd.prompt}</div><div>“{voted || pd.votedText || '…'}”</div></>}
            tip="The lies are unmasked one at a time, and the truth comes last."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', flex: 1 }}>
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-cyan)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
              🔍 Find the REAL Truth!{pd.finalFib ? ` · ×${pd.multiplier}` : ''}
            </div>
            <div className="player-prompt-box" style={{ fontSize: '1rem' }}>{pd.prompt}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {pd.choices?.map((c: any) => (
                <button key={c.id} className="player-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', choiceId: c.id }, c.text)}>
                  {c.text}
                </button>
              ))}
            </div>
          </div>
        )
      )}
      {pd?.phase === 'ROUND_RESULTS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <BluffOwnOutcome state={state} pd={pd} />
          {hd.prompt && <div className="player-prompt-box" style={{ fontSize: '0.95rem', marginBottom: '0.2rem' }}>{hd.prompt}</div>}
          {/* The TV builds up to the truth; a phone on its own starts with it, or it's below the fold. */}
          {(hasTv ? hd.revealed : [...(hd.revealed || [])].sort((a: any, b: any) => Number(Boolean(b.isTruth)) - Number(Boolean(a.isTruth))))?.map((r: any) => (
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
                <span style={{ fontWeight: 900, fontSize: '1.1rem', minWidth: 0, overflowWrap: 'anywhere' }}>&ldquo;{r.text}&rdquo;</span>
                <span style={{ fontWeight: 900, fontSize: '0.85rem', marginLeft: 'auto', color: r.isTruth ? 'var(--party-green)' : 'var(--party-yellow)' }}>
                  {r.isTruth
                    ? '✅ THE TRUTH'
                    : r.authorIds.length
                    ? `🤥 ${names(state, r.authorIds)}'s Lie`
                    : '🏠 House Lie'}
                </span>
              </div>
              {r.voterIds?.length > 0 && (
                <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)', marginTop: '0.3rem', fontWeight: 700 }}>
                  {r.isTruth ? '🎯 Spotted by: ' : r.authorIds.length ? `🎣 Fooled (+${(r.pointsEach || 0).toLocaleString()} to the liar): ` : '🎣 Fooled: '}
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
