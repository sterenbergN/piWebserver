'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';

// Herd Mentality's screens: the prompt, the herd check (where the TV host or the VIP merges
// groups that mean the same thing), the results and the Pink Cow's cost at the end on the TV;
// the answer box, the herd check and the results on the phone.
// The game itself is lib/party/games/herd-mentality.ts.

const PINK = '#f472b6';
const nameOf = (state: any, pid: string) => state.players?.[pid]?.name || '?';

/**
 * The TV page doesn't hand this screen a way to send actions, so the host's merge taps go
 * straight to the action endpoint with the host token from the page's address.
 */
async function sendFromTv(roomCode: string, action: any) {
  const hostId = new URLSearchParams(window.location.search).get('hostId');
  if (!hostId) return false;
  const res = await fetch('/api/party/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomCode, playerId: hostId, action }),
  });
  return res.ok;
}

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

/** The results: groups smallest first so the herd lands last, lone answers folded into one row. */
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
              <span key={l.playerId} style={{ padding: '0.15rem 0.6rem', borderRadius: '999px', fontWeight: 800, fontSize: big ? '1rem' : '0.85rem', background: l.isPinkCow ? 'rgba(236,72,153,0.2)' : 'rgba(255,255,255,0.06)', border: `1px solid ${l.isPinkCow ? '#ec4899' : 'var(--party-border)'}`, color: l.isPinkCow ? PINK : undefined }}>
                {l.isPinkCow ? '🐄🍓 ' : ''}"{l.label}" · {nameOf(state, l.playerId)}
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
            {g.playerIds.length} {g.isMajority ? '✅ HERD (+600)' : ''}
          </div>
        </div>
      ))}
      {hd.noAnswer?.length > 0 && (
        <div style={{ color: 'var(--party-text-muted)', fontWeight: 700, fontSize: big ? '0.95rem' : '0.8rem' }}>No answer: {hd.noAnswer.map((pid: string) => nameOf(state, pid)).join(', ')}</div>
      )}
    </div>
  );
}

function CowRule() {
  return <span>Whoever holds the Pink Cow when the game ends loses up to 1,000 pts.</span>;
}

export function HerdMentalityHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  return (
    <>
      {state.phase === 'PROMPTING' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '760px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text="🐄 Think Like The Herd!" /></div>
          <div className="host-prompt-display" style={{ margin: '1rem 0' }}>
            <div className="host-prompt-text">"{hd.prompt}"</div>
          </div>
          {hd.pinkCowHolder && (
            <div style={{ color: PINK, fontWeight: 900, marginBottom: '1rem' }}>
              🐄🍓 Pink Cow Holder: {nameOf(state, hd.pinkCowHolder)}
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
      {state.phase === 'HERD_CHECK' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '1100px', width: '100%' }}>
          <div className="host-phase-title" style={{ fontSize: '2.2rem' }}><EmojiText text="🐄 Herd Check" /></div>
          <p className="text-muted" style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>"{hd.prompt}"</p>
          <p style={{ fontWeight: 800, marginBottom: '0.75rem' }}>Same answer, different words? Tap two groups to merge them{state.vipId ? ' (or the VIP can on their phone)' : ''}.</p>
          {secondsLeft !== null && (
            <div className="host-timer-bar-wrap" style={{ maxWidth: 300, height: '6px', margin: '0 auto 1rem' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
          )}
          <MergeBoard state={state} groups={hd.groups || []} canMerge send={(a) => sendFromTv(state.roomCode, a)} big />
          <button type="button" className="party-btn party-btn-primary party-btn-inline" style={{ marginTop: '1rem' }} onClick={() => sendFromTv(state.roomCode, { type: 'SCORE_HERD' })}>Looks right — score it ✓</button>
        </div>
      )}
      {state.phase === 'ROUND_RESULTS' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '1000px', width: '100%' }}>
          <div className="host-phase-title" style={{ fontSize: '2rem', marginBottom: '0.25rem' }}>
            <EmojiText text={hd.splitHerd ? '🤷 Split Herd! Nobody scores' : '🐄 Herd Results!'} />
          </div>
          <p className="text-muted" style={{ fontSize: '1.15rem', marginBottom: '0.6rem' }}>"{hd.prompt}"</p>
          {secondsLeft !== null && (
            <div className="host-timer-bar-wrap" style={{ maxWidth: 300, height: '6px', margin: '0 auto 0.75rem' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-yellow)' }} /></div>
          )}
          <Results state={state} hd={hd} big />
          {hd.pinkCowHolder && (
            <div style={{ color: PINK, fontWeight: 900, marginTop: '0.75rem' }}>
              🐄🍓 {hd.newPinkCowId ? `Moo! ${nameOf(state, hd.newPinkCowId)} gets the Pink Cow.` : `${nameOf(state, hd.pinkCowHolder)} still has the Pink Cow.`} <CowRule />
            </div>
          )}
        </div>
      )}
      {state.phase === 'FINAL_RESULTS' && hd.pinkCowHolder && (
        <div className="party-card" style={{ maxWidth: 760, width: '100%', margin: '0 auto 1.25rem', padding: '0.8rem 1.2rem', textAlign: 'center', border: '2px solid #ec4899', background: 'rgba(236,72,153,0.12)' }}>
          <div style={{ fontWeight: 900, fontSize: '1.4rem', color: PINK }}>
            🐄🍓 {nameOf(state, hd.pinkCowHolder)} ended with the Pink Cow: −{(hd.pinkCowPenalty || 0).toLocaleString()} pts
          </div>
          <div className="text-muted" style={{ fontWeight: 700 }}><CowRule /></div>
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
            🐄 Think Like The Herd!
          </div>
          {(pd.hasPinkCow || hd.pinkCowHolder === me.id) && (
            <div style={{ background: 'rgba(236, 72, 153, 0.15)', border: '2px solid #ec4899', borderRadius: '12px', padding: '0.5rem 0.85rem', textAlign: 'center', color: PINK, fontWeight: 900, fontSize: '0.85rem' }}>
              🐄🍓 You have the Pink Cow: it costs up to 1,000 pts at the end. It passes to the next lone odd answer.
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
      {pd?.phase === 'HERD_CHECK' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.1rem', color: 'var(--party-yellow)' }}>🐄 Herd Check</div>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.05rem', color: pd.gotCow ? PINK : pd.inMajority ? 'var(--party-green)' : 'var(--party-yellow)' }}>
            {pd.message}
          </div>
          {hd.prompt && <div className="player-prompt-box" style={{ marginBottom: '0.25rem' }}>"{hd.prompt}"</div>}
          <Results state={state} hd={hd} />
        </div>
      )}
      {state.phase === 'FINAL_RESULTS' && pd?.pinkCowPenalty > 0 && (
        <div style={{ textAlign: 'center', color: PINK, fontWeight: 900, marginBottom: '0.75rem' }}>🐄🍓 You ended with the Pink Cow: −{pd.pinkCowPenalty.toLocaleString()} pts</div>
      )}
    </>
  );
}
