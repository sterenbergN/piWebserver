'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { useHasTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PlayerStatusGrid } from '@/components/party/show/PlayerStatusDots';
import { Reveal, useHoldScores, useRevealStep } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { fakerReveal } from '@/lib/party/reveal-timelines';

// The Faker's screens: on the TV the task's category, the synced 3-2-1, the freeze, the
// discussion (with the task revealed), the vote and the reveal; on the phone the secret
// task behind a press-and-hold card that looks the same for everyone, the same 3-2-1,
// the vote and your own result. The game itself is lib/party/games/the-faker.ts.

/**
 * The server's clock, as best this device can tell. Every update carries the server time
 * it was saved at (`updatedAt`); it can only arrive after that, so the largest
 * `updatedAt - now` seen is the closest estimate of how far this clock is behind. The TV
 * and the phones both count down to the server's `goAt` with it, so they say GO together.
 */
function useServerNow(updatedAt?: number) {
  const offset = useRef<number | null>(null);
  useEffect(() => {
    if (typeof updatedAt !== 'number' || !updatedAt) return;
    const sample = updatedAt - Date.now();
    if (offset.current === null || sample > offset.current) offset.current = sample;
  }, [updatedAt]);
  return () => Date.now() + (offset.current ?? 0);
}

/** Re-render every `ms` while `on`, returning the server time of the latest tick (0 before the first). */
function useServerTick(on: boolean, updatedAt: number | undefined, ms = 100) {
  const serverNow = useServerNow(updatedAt);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!on) return;
    const tick = () => setNow(serverNow());
    tick();
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [on, ms]);
  return now;
}

/** 3, 2, 1 before `goAt`, then 0 (GO) — the same on every screen. Null until the first tick. */
function countdownValue(now: number, goAt?: number): number | null {
  if (!now || typeof goAt !== 'number') return null;
  const left = goAt - now;
  return left > 0 ? Math.min(3, Math.ceil(left / 1000)) : 0;
}

function CategoryChip({ emoji, category, big }: { emoji?: string; category?: string; big?: boolean }) {
  if (!category) return null;
  return (
    <div
      style={{
        display: 'inline-flex', alignItems: 'center', gap: big ? '0.9rem' : '0.45rem',
        padding: big ? '0.7rem 1.8rem' : '0.35rem 0.9rem', borderRadius: '999px',
        background: 'rgba(255,255,255,0.08)', border: '2px solid rgba(255,255,255,0.25)',
        fontWeight: 900, fontSize: big ? '3rem' : '1rem', whiteSpace: 'nowrap',
      }}
    >
      <span>{emoji}</span><span>{category}</span>
    </div>
  );
}

function roundLabel(hd: any) {
  if (!hd?.round) return '';
  const parts = [`Round ${hd.round}${hd.totalRounds ? ` of ${hd.totalRounds}` : ''}`];
  if (hd.taskNumber && hd.tasksPerRound) parts.push(`Task ${hd.taskNumber} of ${hd.tasksPerRound}`);
  return parts.join(' · ');
}

function TaskList({ tasks, size = 1 }: { tasks?: { category: string; emoji: string; text: string }[]; size?: number }) {
  if (!tasks?.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: `${0.4 * size}rem`, width: '100%', maxWidth: 900 }}>
      {tasks.map((t, i) => (
        <div key={i} className="party-card" style={{ maxWidth: 'none', padding: `${0.45 * size}rem ${0.9 * size}rem`, display: 'flex', gap: '0.6rem', alignItems: 'baseline', textAlign: 'left', fontSize: `${1.05 * size}rem` }}>
          <span style={{ flexShrink: 0 }}>{t.emoji}</span>
          <span style={{ fontWeight: 800 }}>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

/** A voter's face, landing on the card they voted for at its own beat. */
function Face({ p, step, at }: { p: any; step: number; at: number }) {
  return (
    <Reveal step={step} at={at} effect="land" inline className="mind-face" style={{ borderColor: p?.avatarColor }}>
      <span title={p?.name}>{p?.avatar || p?.name?.charAt(0) || '?'}</span>
    </Reveal>
  );
}

/**
 * The results, in beats (lib/party/reveal-timelines.ts): the suspects' cards, each vote landing
 * on its card, a beat, "The Faker was…", the name, caught or escaped, then the points. The score
 * strip waits for the points so it can't give the Faker away.
 */
function FakerReveal({ state, hd }: { state: any; hd: any }) {
  const voters: Record<string, string[]> = hd.voters || {};
  const order: string[] = state.playerOrder || [];
  // Fewest votes first, so the cards don't point at the Faker by position.
  const suspects = Object.keys(voters).filter((id) => voters[id].length > 0)
    .sort((a, b) => voters[a].length - voters[b].length || order.indexOf(a) - order.indexOf(b));
  const faces: { target: string; voter: string }[] = suspects.flatMap((target) => voters[target].map((voter) => ({ target, voter })));
  const { timeline, beats } = fakerReveal(faces.length);
  const key = `faker-results-${hd.round}`;
  const step = useRevealStep(key, timeline);
  useHoldScores(key, timeline[beats.points]);
  useBeatSfx(key, step, {
    ...Object.fromEntries(beats.faces.map((b) => [b, 'pop' as const])),
    [beats.fakerWas]: 'drumroll',
    [beats.name]: 'slam',
    [beats.verdict]: hd.fakerCaught ? 'cheer' : 'boo',
    [beats.points]: 'ding',
  });
  const faker = state.players[hd.fakerId];
  const named = step >= beats.name;
  const detectives: string[] = voters[hd.fakerId] || [];
  let faceIndex = 0;

  return (
    <div className="faker-reveal phase-enter">
      <div className="faker-reveal-title">🗳️ The votes are in…</div>
      {suspects.length > 0 ? (
        <div className="faker-suspects">
          {suspects.map((target) => {
            const p = state.players[target];
            const isFaker = named && target === hd.fakerId;
            return (
              <div key={target} className={`faker-suspect${isFaker ? ' is-faker' : named ? ' cleared' : ''}`}>
                <div className="faker-suspect-avatar" style={{ borderColor: p?.avatarColor }}>{p?.avatar || p?.name?.charAt(0)}</div>
                <div className="faker-suspect-name">{p?.name}</div>
                <div className="faker-suspect-faces">
                  {voters[target].map((voter) => <Face key={voter} p={state.players[voter]} step={step} at={beats.faces[faceIndex++]} />)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="faker-reveal-none">Nobody voted!</div>
      )}
      <div className="faker-reveal-answer">
        <Reveal step={step} at={beats.fakerWas} effect="fade" className="faker-reveal-label">The Faker was…</Reveal>
        <Reveal step={step} at={beats.name} effect="slam" className="faker-reveal-name">
          {faker?.avatar} {faker?.name}
        </Reveal>
      </div>
      <Reveal step={step} at={beats.verdict} effect="slam" className={`faker-reveal-verdict ${hd.fakerCaught ? 'caught' : 'escaped'}`}>
        {hd.fakerCaught ? '🎯 Caught!' : '👻 Got away!'}
        <span className="faker-reveal-count">
          {hd.votesOnFaker} of {hd.eligibleCount} detectives{hd.fakerCaught ? '' : ' (not a majority)'}
        </span>
      </Reveal>
      <Reveal step={step} at={beats.points} effect="pop" className="faker-reveal-points">
        {hd.fakerPoints > 0 && <span className="mind-points">{faker?.avatar} +{hd.fakerPoints.toLocaleString()}</span>}
        {detectives.map((id) => (
          <span key={id} className="mind-points">{state.players[id]?.avatar} +{(hd.detectivePoints ?? 1000).toLocaleString()}</span>
        ))}
        {hd.isGameOver && <span className="faker-reveal-next">Final results next…</span>}
      </Reveal>
    </div>
  );
}

export function FakerHost({ state, pct }: { state: any; pct: number }) {
  const hd = state.hostData || {};
  const now = useServerTick(state.phase === 'ACTION', state.updatedAt);
  const seated = (state.playerOrder || []).map((pid: string) => state.players[pid]).filter((p: any) => p && !p.left);
  const count = state.phase === 'ACTION' ? countdownValue(now, hd.goAt) : null;
  const freezePct = now && hd.goAt && hd.freezeUntil ? Math.max(0, Math.min(100, ((hd.freezeUntil - now) / (hd.freezeUntil - hd.goAt)) * 100)) : 100;

  return (
    <>
      {state.phase === 'TASK_DELIVERY' && (
        <div className="host-faker-delivery phase-enter center-stack">
          <div className="text-muted" style={{ fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.75rem' }}>{roundLabel(hd)}</div>
          <div className="host-faker-delivery-icon">📱</div>
          <div className="host-faker-heading">Check Your Phones!</div>
          <div style={{ margin: '1rem 0 1.25rem' }}><CategoryChip emoji={hd.categoryEmoji} category={hd.category} big /></div>
          <p className="host-faker-sub">{hd.subMessage}</p>
          <div className="host-timer-bar-wrap" style={{ maxWidth: '300px' }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
        </div>
      )}
      {state.phase === 'ACTION' && (
        <div className="center-stack phase-enter">
          {count === null || count > 0 ? (
            <div className="host-countdown-number" key={count ?? 'wait'}>{count || 3}</div>
          ) : (
            <>
              <div className="host-go-text" style={{ marginBottom: '1rem' }}>GO! FREEZE! 🧊</div>
              <div style={{ marginBottom: '1.25rem' }}><CategoryChip emoji={hd.categoryEmoji} category={hd.category} big /></div>
              <div className="host-timer-bar-wrap" style={{ maxWidth: '300px', height: '6px' }}><div className="host-timer-bar" style={{ width: `${freezePct}%` }} /></div>
            </>
          )}
        </div>
      )}
      {state.phase === 'DISCUSSION' && (
        <div className="center-stack phase-enter" style={{ width: '100%', maxWidth: 1000 }}>
          <div className="text-muted" style={{ fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.5rem' }}>{roundLabel(hd)}</div>
          <div className="host-faker-heading">🗣️ Who was faking it?</div>
          <div className="host-faker-task-reveal" style={{ width: '100%', maxWidth: 900, margin: '1rem 0' }}>
            <div className="host-faker-task-reveal-label">Everyone was told</div>
            <div style={{ fontSize: '2.2rem', fontWeight: 900, lineHeight: 1.25 }}>{hd.task}</div>
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, marginBottom: '1rem' }}>
            The Faker only knew: <CategoryChip emoji={hd.categoryEmoji} category={hd.category} />
          </div>
          <p className="host-faker-sub">{hd.subMessage}</p>
          <div className="host-timer-bar-wrap" style={{ maxWidth: '400px' }}><div className="host-timer-bar" style={{ width: `${pct}%` }} /></div>
          {hd.tasksSoFar?.length > 1 && (
            <div style={{ marginTop: '1.25rem', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem' }}>
              <div className="text-muted" style={{ fontWeight: 800, fontSize: '0.9rem', textTransform: 'uppercase' }}>Earlier this round</div>
              <TaskList tasks={hd.tasksSoFar.slice(0, -1)} size={0.9} />
            </div>
          )}
        </div>
      )}
      {state.phase === 'VOTING' && (
        <div className="center-stack phase-enter" style={{ width: '100%', maxWidth: 1000 }}>
          <div style={{ fontSize: '3rem' }}>🗳️</div>
          <div className="host-faker-heading">Time to Vote!</div>
          <p className="host-faker-sub">Who is The Faker? Vote on your phones.</p>
          <div className="host-timer-bar-wrap" style={{ maxWidth: '400px' }}><div className="host-timer-bar" style={{ width: `${pct}%` }} /></div>
          <PlayerStatusGrid players={seated} done={state.done} style={{ margin: '1rem 0' }} />
          <TaskList tasks={hd.tasksSoFar} size={0.9} />
        </div>
      )}
      {state.phase === 'RESULTS' && hd.voided && (
        <div className="host-faker-results phase-enter center-stack">
          <div className="host-faker-result-heading escaped">🏃 The Faker fled!</div>
          <div style={{ fontSize: '1.5rem', marginBottom: '1rem' }}>{state.players[hd.fakerId]?.name} left the game. No points this round.</div>
          <TaskList tasks={hd.tasks} />
        </div>
      )}
      {state.phase === 'RESULTS' && !hd.voided && <FakerReveal state={state} hd={hd} />}
      {state.phase === 'FINAL_RESULTS' && hd.roundHistory?.length > 0 && (
        <div className="center-stack" style={{ width: '100%', maxWidth: 900, marginBottom: '1.25rem' }}>
          <div className="host-faker-task-reveal-label" style={{ marginBottom: '0.5rem' }}>The rounds</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', width: '100%' }}>
            {hd.roundHistory.map((r: any) => {
              const p = state.players[r.fakerId];
              const verdict = r.voided ? '🏃 fled — no points' : r.fakerCaught ? `🎯 caught (${r.votesOnFaker} of ${r.eligible} votes)` : `👻 got away (${r.votesOnFaker} of ${r.eligible} votes)`;
              return (
                <div key={r.round} className="party-card" style={{ maxWidth: 'none', padding: '0.45rem 1rem', display: 'flex', gap: '0.75rem', alignItems: 'center', textAlign: 'left' }}>
                  <span style={{ fontWeight: 900, color: 'var(--party-text-muted)', flexShrink: 0 }}>R{r.round}</span>
                  <span style={{ fontWeight: 900, flexShrink: 0 }}>{p?.avatar} {p?.name || '?'}</span>
                  <span style={{ fontWeight: 800, color: r.fakerCaught ? 'var(--party-green)' : 'var(--party-red)', flexShrink: 0 }}>{verdict}</span>
                  <span className="text-muted" style={{ fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {(r.tasks || []).map((t: any) => t.emoji).join(' ')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The secret, hidden until pressed. Every phone shows exactly this box at rest (same colour,
 * same size, same words), so nobody can spot the Faker from across the room.
 */
function HoldToReveal({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  return (
    <button
      type="button"
      className="faker-hold-card"
      onPointerDown={show}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') show(); }}
      onKeyUp={hide}
      onBlur={hide}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Press and hold to see your secret"
      style={{
        width: '100%', height: '11rem', borderRadius: '18px', padding: '1rem',
        background: 'rgba(255,255,255,0.06)', border: '2px solid var(--party-border)',
        color: 'var(--party-text)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: '0.45rem', overflow: 'hidden', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none', touchAction: 'none',
      }}
    >
      {open ? children : (
        <>
          <span style={{ fontSize: '2rem' }}>👆</span>
          <span style={{ fontWeight: 900, fontSize: '1.1rem' }}>Press and hold to see your task</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>Keep your screen to yourself</span>
        </>
      )}
    </button>
  );
}

/** The card every player gets: the public category above, the secret behind the hold. */
function SecretCard({ pd }: { pd: any }) {
  const faker = pd.role === 'FAKER';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', width: '100%' }}>
      <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 800, color: 'var(--party-text-muted)' }}>{roundLabel(pd)}</div>
      <CategoryChip emoji={pd.categoryEmoji} category={pd.category} />
      <HoldToReveal>
        <span style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 800, color: 'var(--party-text-muted)' }}>
          {faker ? 'You’re the Faker' : 'Your task'}
        </span>
        <span style={{ fontWeight: 900, fontSize: '1.15rem', lineHeight: 1.3 }}>
          {faker ? `Blend in — watch the others and copy their “${pd.category}” move.` : `“${pd.prompt}”`}
        </span>
      </HoldToReveal>
    </div>
  );
}

export function FakerPhone({ state, pd, hd, me, sendAction }: { state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const hasTv = useHasTv();
  const now = useServerTick(pd?.phase === 'ACTION', state?.updatedAt);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
  }, [state?.phase, state?.data?.phase, state?.data?.round, state?.data?.taskNumber]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };

  const count = pd?.phase === 'ACTION' ? countdownValue(now, hd.goAt) : null;
  const hasVoted = voted || Boolean(pd?.hasVoted);

  return (
    <>
      {pd?.phase === 'TASK_DELIVERY' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center' }}>
          <SecretCard pd={pd} />
          <p style={{ textAlign: 'center', color: 'var(--party-text-muted)', fontWeight: 700 }}>Don’t say it out loud! When {hasTv ? 'the TV' : 'your phone'} says GO, do it and freeze.</p>
        </div>
      )}
      {pd?.phase === 'ACTION' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center' }}>
          {count === null || count > 0 ? (
            <div style={{ fontSize: '6rem', fontWeight: 900, lineHeight: 1, fontFamily: 'var(--party-font-display)' }}>{count || 3}</div>
          ) : (
            <div className="player-waiting-title text-red" style={{ fontSize: '2.4rem' }}>GO! FREEZE! 🧊</div>
          )}
          <SecretCard pd={pd} />
        </div>
      )}
      {pd?.phase === 'DISCUSSION' && (
        <div className="player-result-screen" style={{ gap: '0.85rem' }}>
          <div style={{ fontSize: '2.5rem' }}>🗣️</div>
          <div className="player-waiting-title">Who was faking it?</div>
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>Everyone was told</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, marginTop: '0.3rem' }}>{hd.categoryEmoji} {hd.task}</div>
          </div>
          <p style={{ color: 'var(--party-text-muted)', fontWeight: 700, textAlign: 'center' }}>{hasTv ? 'Talk it over, and watch the TV.' : 'Talk it over. The vote is next.'}</p>
        </div>
      )}
      {pd?.phase === 'VOTING' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div className="player-vote-prompt text-red text-center mb-4 font-bold">Who is The Faker?</div>
          {hasVoted ? (
            <PhoneWaiting
              title="Vote locked in ✓"
              detail={pd.votedFor ? <>You accused {state.players[pd.votedFor]?.avatar} {state.players[pd.votedFor]?.name}</> : undefined}
              waitingOn={state.waitingOn}
              players={state.players}
              meId={me.id}
              tip={pd.role === 'FAKER' ? 'Keep a straight face. A majority is needed to catch you.' : 'It takes more than half the detectives to catch the Faker.'}
            />
          ) : (
            <div className="player-faker-vote-grid">
              {(pd.activePlayers || []).filter((pid: string) => pid !== me.id).map((pid: string) => (
                <button key={pid} className="player-faker-vote-btn" onClick={() => submitOnce({ type: 'SUBMIT_VOTE', votedFor: pid })}>
                  {state.players[pid]?.avatar} {state.players[pid]?.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {state.phase === 'RESULTS' && (
        <PhoneRevealGate revealKey={`faker-${hd.round}`} revealMs={hd.revealMs} tip="The votes are landing one by one. Who did the room pick?">
        <div className="player-result-screen" style={{ gap: '0.85rem' }}>
          {pd?.message && (
            <div className="party-card mind-my-outcome" style={{ border: `2px solid ${pd.points > 0 ? 'var(--party-green)' : 'var(--party-border)'}` }}>
              <div style={{ fontSize: '2.2rem' }}>{hd.voided ? '🏃' : pd.points > 0 ? '🎉' : pd.wasFaker ? '🚔' : '🤷'}</div>
              {pd.message}
            </div>
          )}
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.3rem', color: hd.voided ? 'var(--party-yellow)' : hd.fakerCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {hd.voided ? '🏃 The Faker Fled!' : hd.fakerCaught ? '🎯 Faker Caught!' : '👻 Faker Escaped!'}
          </div>
          {!hd.voided && typeof hd.votesOnFaker === 'number' && (
            <div style={{ fontWeight: 800, color: 'var(--party-text-muted)' }}>{hd.votesOnFaker} of {hd.eligibleCount} detectives voted for the Faker</div>
          )}
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>The Faker Was</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.2rem' }}>
              {state.players[hd.fakerId]?.avatar} {state.players[hd.fakerId]?.name}
            </div>
          </div>
          {hd.tasks?.length > 0 && (
            <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'left' }}>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800, textAlign: 'center' }}>This round’s tasks</div>
              {hd.tasks.map((t: any, i: number) => (
                <div key={i} style={{ fontSize: '0.95rem', fontWeight: 800, marginTop: '0.35rem' }}>{t.emoji} {t.text}</div>
              ))}
            </div>
          )}
        </div>
        </PhoneRevealGate>
      )}
    </>
  );
}
