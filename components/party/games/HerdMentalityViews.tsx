'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PlayerStatusGrid } from '@/components/party/show/PlayerStatusDots';
import { Reveal, useHoldScores, useRevealStep } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { herdReveal } from '@/lib/party/reveal-timelines';

// Flock Together's screens (game id `herd-mentality`): the prompt, the flock check (where the TV host or the VIP merges
// groups that mean the same thing), the results and the Odd Duck's cost at the end on the TV;
// the answer box, the flock check and the results on the phone.
// The game itself is lib/party/games/herd-mentality.ts.

/** The Odd Duck's orange. */
const DUCK = '#fdba74';
const nameOf = (state: any, pid: string) => state.players?.[pid]?.name || '?';

/** Answer groups to merge: tap one, then another. Read-only for players who aren't hosting. */
function MergeBoard({ state, groups, canMerge, send, big }: { state: any; groups: any[]; canMerge: boolean; send: (action: any) => Promise<boolean>; big?: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const tap = async (key: string) => {
    if (!canMerge) return;
    if (!picked || picked === key) { setPicked(picked === key ? null : key); return; }
    setPicked(null);
    await send({ type: 'MERGE_HERD_GROUPS', a: picked, b: key });
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: big ? `repeat(${groups.length > 6 ? 3 : 2}, 1fr)` : '1fr', gap: big ? '0.6rem' : '0.45rem', width: '100%' }}>
      {groups.map((g: any) => {
        const on = picked === g.key;
        const Tag = canMerge ? 'button' : 'div';
        return (
          <Tag
            key={g.key}
            type={canMerge ? 'button' : undefined}
            onClick={canMerge ? () => tap(g.key) : undefined}
            className="party-card"
            style={{
              maxWidth: 'none', textAlign: 'left', color: 'inherit', cursor: canMerge ? 'pointer' : 'default',
              padding: big ? '0.6rem 1rem' : '0.6rem 0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem',
              border: `2px solid ${on ? 'var(--party-yellow)' : 'var(--party-border)'}`, background: on ? 'rgba(250,204,21,0.15)' : undefined,
            }}
          >
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 900, fontSize: big ? '1.3rem' : '1.05rem', overflowWrap: 'anywhere' }}>"{g.label}"</span>
              {g.aliases?.length > 0 && <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--party-text-muted)', fontWeight: 700 }}>also: {g.aliases.join(', ')}</span>}
            </span>
            <span style={{ fontWeight: 900, fontSize: big ? '1.3rem' : '1rem', flexShrink: 0 }}>{g.playerIds.length}</span>
          </Tag>
        );
      })}
    </div>
  );
}

/** The results: groups smallest first so the flock lands last, lone answers folded into one row. */
function Results({ state, hd, big }: { state: any; hd: any; big?: boolean }) {
  const groups: any[] = hd.groups || [];
  const lone: any[] = hd.loneWolves || [];
  const pad = big ? '0.55rem 1.1rem' : '0.6rem 0.8rem';
  const font = big ? '1.35rem' : '1.05rem';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: big ? '0.5rem' : '0.45rem', width: '100%' }}>
      {lone.length > 0 && (
        <div className="party-card" style={{ maxWidth: 'none', padding: pad, textAlign: 'left' }}>
          <div style={{ fontWeight: 900, fontSize: big ? '0.95rem' : '0.8rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', marginBottom: '0.3rem' }}>🐺 Lone wolves ({lone.length})</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem 0.5rem' }}>
            {lone.map((l: any) => (
              <span key={l.playerId} style={{ padding: '0.15rem 0.6rem', borderRadius: '999px', fontWeight: 800, fontSize: big ? '1rem' : '0.85rem', background: l.isPinkCow ? 'rgba(251,146,60,0.2)' : 'rgba(255,255,255,0.06)', border: `1px solid ${l.isPinkCow ? '#fb923c' : 'var(--party-border)'}`, color: l.isPinkCow ? DUCK : undefined }}>
                {l.isPinkCow ? '🦆 ' : ''}"{l.label}" · {nameOf(state, l.playerId)}
              </span>
            ))}
          </div>
        </div>
      )}
      {groups.map((g: any) => (
        <div key={g.key} className="party-card" style={{
          maxWidth: 'none', padding: pad, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', textAlign: 'left',
          border: `${big ? 3 : 2}px solid ${g.isMajority ? 'var(--party-green)' : 'var(--party-border)'}`, background: g.isMajority ? 'rgba(34,197,94,0.12)' : undefined,
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: font, fontWeight: 900, overflowWrap: 'anywhere' }}>"{g.label}"</div>
            <div style={{ color: 'var(--party-text-muted)', fontWeight: 700, fontSize: big ? '0.95rem' : '0.8rem' }}>
              {g.playerIds.map((pid: string) => `${state.players[pid]?.avatar || ''} ${nameOf(state, pid)}`).join(', ')}
            </div>
          </div>
          <div style={{ fontSize: font, fontWeight: 900, whiteSpace: 'nowrap', flexShrink: 0, color: g.isMajority ? 'var(--party-green)' : undefined }}>
            {g.playerIds.length} {g.isMajority ? '✅ FLOCK (+600)' : ''}
          </div>
        </div>
      ))}
      {hd.noAnswer?.length > 0 && (
        <div style={{ color: 'var(--party-text-muted)', fontWeight: 700, fontSize: big ? '0.95rem' : '0.8rem' }}>No answer: {hd.noAnswer.map((pid: string) => nameOf(state, pid)).join(', ')}</div>
      )}
    </div>
  );
}

const faces = (state: any, ids: string[]) => ids.map((pid) => `${state.players[pid]?.avatar || ''} ${nameOf(state, pid)}`).join(', ');

/**
 * The TV's results, in beats (lib/party/reveal-timelines.ts): the lone wolves, then each group
 * smallest → biggest, a pause, and the flock slamming in last (or the split-flock moment), the
 * flock's points, then the Odd Duck. The score strip waits for the points.
 */
function HerdReveal({ state, hd, secondsLeft, pct }: { state: any; hd: any; secondsLeft: number | null; pct: number }) {
  const groups: any[] = hd.groups || [];
  const lone: any[] = hd.loneWolves || [];
  const herdIndex = groups.findIndex((g) => g.isMajority);
  const { timeline, beats } = herdReveal({ lone: lone.length, groups: groups.length, herd: herdIndex >= 0, splitHerd: Boolean(hd.splitHerd), newCow: Boolean(hd.newPinkCowId) });
  const key = `herd-${hd.round}`;
  const step = useRevealStep(key, timeline);
  useHoldScores(key, beats.points !== null ? timeline[beats.points] : 0);
  const sounds: Record<number, 'pop' | 'slam' | 'buzzer' | 'cheer' | 'boo'> = {};
  if (beats.lone !== null) sounds[beats.lone] = 'pop';
  beats.groups.forEach((b, i) => { sounds[b] = i === herdIndex ? 'slam' : 'pop'; });
  if (beats.split !== null) sounds[beats.split] = 'buzzer';
  if (beats.points !== null) sounds[beats.points] = 'cheer';
  // The nearest thing to a sad quack in the synth: a falling growl.
  if (beats.cow !== null) sounds[beats.cow] = 'boo';
  useBeatSfx(key, step, sounds);
  const last = timeline.length - 1;
  const points = hd.herdPoints ?? 600;

  return (
    <div className={`center-stack phase-enter herd-reveal flock-tv${state.playerOrder?.length > 9 ? ' crowded' : ''}`}>
      <div className="host-phase-title herd-reveal-title"><EmojiText text="🦆 What did the flock say?" /></div>
      <p className="herd-reveal-prompt">"{hd.prompt}"</p>
      <div className="herd-reveal-rows">
        {lone.length > 0 && beats.lone !== null && (
          <Reveal step={step} at={beats.lone} effect="land" className="party-card herd-row herd-lone">
            <div className="herd-row-label">🐺 Lone wolves ({lone.length})</div>
            <div className="herd-lone-chips">
              {lone.map((l: any) => (
                <span key={l.playerId} className={`herd-chip${l.isPinkCow && step >= (beats.cow ?? last) ? ' duck' : ''}`}>
                  {state.players[l.playerId]?.avatar} “{l.label}”
                </span>
              ))}
            </div>
          </Reveal>
        )}
        {groups.map((g: any, i: number) => {
          const isHerd = i === herdIndex;
          return (
            <Reveal key={g.key} step={step} at={beats.groups[i]} effect={isHerd ? 'slam' : 'land'} className={`party-card herd-row herd-group${isHerd ? ' herd' : ''}`}>
              <div style={{ minWidth: 0 }}>
                <div className="herd-group-label">“{g.label}”</div>
                <div className="herd-group-names">{faces(state, g.playerIds)}</div>
              </div>
              <div className="herd-group-count">
                {g.playerIds.length}
                {isHerd && beats.points !== null && (
                  <Reveal step={step} at={beats.points} effect="pop" inline className="herd-points">FLOCK +{points}</Reveal>
                )}
              </div>
            </Reveal>
          );
        })}
        {hd.noAnswer?.length > 0 && <div className="herd-noanswer">No answer: {hd.noAnswer.map((pid: string) => nameOf(state, pid)).join(', ')}</div>}
      </div>
      {beats.split !== null && (
        <Reveal step={step} at={beats.split} effect="slam" className="herd-banner split">🤷 Split flock! A tie at the top, so nobody scores</Reveal>
      )}
      {beats.cow !== null && (
        <Reveal step={step} at={beats.cow} effect="slam" className="herd-banner duck">
          <span className="herd-duck-line"><i aria-hidden>🦆</i> QUACK! {state.players[hd.newPinkCowId]?.avatar} {nameOf(state, hd.newPinkCowId)} is the Odd Duck</span>
          <span className="herd-banner-sub"><DuckRule /></span>
        </Reveal>
      )}
      {hd.pinkCowHolder && !hd.newPinkCowId && (
        <Reveal step={step} at={last} effect="fade" className="herd-duck-note">🦆 {nameOf(state, hd.pinkCowHolder)} is still the Odd Duck. <DuckRule /></Reveal>
      )}
      {secondsLeft !== null && step >= last && (
        <div className="host-timer-bar-wrap" style={{ maxWidth: 300, height: '6px', margin: '0.6rem auto 0' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
      )}
    </div>
  );
}

function DuckRule() {
  return <span>Whoever is the Odd Duck when the game ends loses up to 1,000 pts.</span>;
}

export function HerdMentalityHost({ state, secondsLeft, pct, seated, sendAction }: { state: any; secondsLeft: number | null; pct: number; seated: any[]; sendAction: (action: any) => Promise<boolean> }) {
  const hd = state.hostData || {};
  const crowded = seated.length > 9 ? ' crowded' : '';
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className={`center-stack phase-enter flock-ask flock-tv${crowded}`}>
          <div className="host-phase-title"><EmojiText text="🦆 Think Like The Flock!" /></div>
          <div className="host-prompt-display" style={{ margin: '1rem 0' }}>
            <div className="host-prompt-text">"{hd.prompt}"</div>
          </div>
          {hd.pinkCowHolder && (
            <div style={{ color: DUCK, fontWeight: 900, fontSize: '1.4rem', marginBottom: '0.75rem' }}>
              🦆 The Odd Duck: {nameOf(state, hd.pinkCowHolder)}
            </div>
          )}
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0 auto 0.75rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
              <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <PlayerStatusGrid players={seated} done={state.done} />
        </div>
      )}
      {state.phase === 'HERD_CHECK' && (
        <div className={`center-stack phase-enter flock-tv${crowded}`} style={{ maxWidth: '1100px', width: '100%' }}>
          <div className="host-phase-title" style={{ fontSize: '2.2rem' }}><EmojiText text="🦆 Flock Check" /></div>
          <p className="text-muted" style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>"{hd.prompt}"</p>
          <p style={{ fontWeight: 800, marginBottom: '0.75rem' }}>Same answer, different words? Tap two groups to merge them{state.vipId ? ' (or the VIP can on their phone)' : ''}.</p>
          {secondsLeft !== null && (
            <div className="host-timer-bar-wrap" style={{ maxWidth: 300, height: '6px', margin: '0 auto 1rem' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
          )}
          <MergeBoard state={state} groups={hd.groups || []} canMerge send={sendAction} big />
          <button type="button" className="party-btn party-btn-primary party-btn-inline" style={{ marginTop: '1rem' }} onClick={() => sendAction({ type: 'SCORE_HERD' })}>Looks right — score it ✓</button>
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && <HerdReveal state={state} hd={hd} secondsLeft={secondsLeft} pct={pct} />}
      {state.phase === 'FINAL_RESULTS' && hd.pinkCowHolder && (
        <div className="party-card" style={{ maxWidth: 760, width: '100%', margin: '0 auto 1.25rem', padding: '0.8rem 1.2rem', textAlign: 'center', border: '2px solid #fb923c', background: 'rgba(251,146,60,0.12)' }}>
          <div style={{ fontWeight: 900, fontSize: '1.4rem', color: DUCK }}>
            🦆 {nameOf(state, hd.pinkCowHolder)} ended as the Odd Duck: −{(hd.pinkCowPenalty || 0).toLocaleString()} pts
          </div>
          <div className="text-muted" style={{ fontWeight: 700 }}><DuckRule /></div>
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
  }, [state?.phase, state?.data?.phase, state?.data?.prompt, state?.data?.round]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };

  return (
    <>
      {pd?.phase === 'PROMPTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.95rem', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            🦆 Think Like The Flock!
          </div>
          {(pd.hasPinkCow || hd.pinkCowHolder === me.id) && (
            <div style={{ background: 'rgba(251, 146, 60, 0.15)', border: '2px solid #fb923c', borderRadius: '12px', padding: '0.5rem 0.85rem', textAlign: 'center', color: DUCK, fontWeight: 900, fontSize: '0.85rem' }}>
              🦆 You’re the Odd Duck: it costs up to 1,000 pts at the end. It passes to the next lone odd answer.
            </div>
          )}
          <div className="player-prompt-box">"{pd.prompt}"</div>
          {pd.submitted || voted ? (
            <PhoneWaiting
              title="Quack! Locked in 🦆"
              detail={<>“{pd.submitted || inputValue}”</>}
              waitingOn={state.waitingOn}
              players={state.players}
              meId={me.id}
              tip="Only the one biggest group scores. A tie at the top means nobody does."
            />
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
                Join the flock 🦆
              </button>
            </form>
          )}
        </div>
      )}
      {pd?.phase === 'HERD_CHECK' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.1rem', color: 'var(--party-yellow)' }}>🦆 Flock Check</div>
          {hd.prompt && <div className="player-prompt-box" style={{ marginBottom: 0 }}>"{hd.prompt}"</div>}
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '0.9rem', color: 'var(--party-text-muted)' }}>
            {me.isVip ? 'Same answer, different words? Tap two groups to merge them.' : 'The host is checking for answers that mean the same thing…'}
          </div>
          <MergeBoard state={state} groups={hd.groups || []} canMerge={Boolean(me.isVip)} send={sendAction} />
          {me.isVip && (
            <button type="button" className="party-btn party-btn-primary" onClick={() => sendAction({ type: 'SCORE_HERD' })}>Looks right — score it ✓</button>
          )}
        </div>
      )}
      {pd?.phase === 'ROUND_RESULTS' && (
        <PhoneRevealGate revealKey={`herd-${hd.round}`} revealMs={hd.revealMs} tip="Smallest groups first. The flock lands last.">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div className="party-card mind-my-outcome" style={{ color: pd.gotCow ? DUCK : pd.inMajority ? 'var(--party-green)' : 'var(--party-yellow)', border: `2px solid ${pd.gotCow ? DUCK : pd.inMajority ? 'var(--party-green)' : 'var(--party-border)'}` }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>You said “{pd.myAnswer}”</div>
              {pd.message}
            </div>
            {hd.prompt && <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>"{hd.prompt}"</div>}
            <Results state={state} hd={hd} />
          </div>
        </PhoneRevealGate>
      )}
      {state.phase === 'FINAL_RESULTS' && pd?.pinkCowPenalty > 0 && (
        <div style={{ textAlign: 'center', color: DUCK, fontWeight: 900, marginBottom: '0.75rem' }}>🦆 You ended as the Odd Duck: −{pd.pinkCowPenalty.toLocaleString()} pts</div>
      )}
    </>
  );
}
