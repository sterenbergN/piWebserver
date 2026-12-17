'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PlayerStatusGrid } from '@/components/party/show/PlayerStatusDots';
import { Reveal, useHoldScores, useRevealStep } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { wavelengthReveal } from '@/lib/party/reveal-timelines';

// Wavelength's screens: the spectrum on the TV, and on the phone the psychic's
// clue box, the dial and the results.
// The game itself is lib/party/games/wavelength.ts.

/** Stacks avatars that sit close together on the dial into rows, so none hides another. */
function markRows(entries: [string, any][]): Record<string, number> {
  const rows: Record<string, number> = {};
  const lastAt: number[] = [];
  for (const [pid, r] of [...entries].sort((a, b) => a[1].value - b[1].value)) {
    let row = 0;
    while (row < 3 && lastAt[row] !== undefined && r.value - lastAt[row] < 6) row++;
    rows[pid] = Math.min(row, 2);
    lastAt[rows[pid]] = r.value;
  }
  return rows;
}

/** "Double points!" on the last round. */
function DoubleBadge({ hd }: { hd: any }) {
  if (!(hd.multiplier > 1)) return null;
  return <div className="wl-double">⚡ Double points! Last round</div>;
}

/**
 * The TV's results, in beats (lib/party/reveal-timelines.ts): everyone's guess lands on the
 * dial, the target wedge sweeps in, each player's points by zone, then the Psychic's bonus.
 * The score strip waits for the bonus.
 */
function WavelengthReveal({ state, hd }: { state: any; hd: any }) {
  const order: string[] = state.playerOrder || [];
  const entries = Object.entries(hd.results || {}).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])) as [string, any][];
  const { timeline, beats } = wavelengthReveal(entries.length);
  const key = hd.voided ? null : `wl-${hd.round}`;
  const step = useRevealStep(key, timeline);
  useHoldScores(key, timeline[beats.psychic]);
  useBeatSfx(key, step, {
    ...Object.fromEntries(beats.marks.map((b) => [b, 'pop' as const])),
    [beats.wedge]: 'whoosh',
    [beats.points]: entries.some(([, r]) => r.points > 0) ? 'ding' : 'boo',
    [beats.psychic]: hd.psychicBonus > 0 ? 'cheer' : undefined,
  });
  const rows = markRows(entries);
  const target = Number(hd.target) || 0;
  // Widest first, so the bullseye sits on top.
  const zones: { within: number; points: number }[] = [...(hd.zones || [])].sort((a, b) => b.within - a.within);
  const ranked = [...entries].sort((a, b) => b[1].points - a[1].points || a[1].diff - b[1].diff);
  const psychic = state.players[hd.psychicId];

  return (
    <>
      <div className="party-card wl-dial-card">
        <div className="wl-dial-ends">
          <span style={{ color: 'var(--party-cyan)' }}>⬅️ {hd.spectrum?.[0]}</span>
          <span style={{ color: 'var(--party-orange, #f97316)' }}>{hd.spectrum?.[1]} ➡️</span>
        </div>
        <div className="wl-marks" style={{ height: `${(Math.max(0, ...Object.values(rows)) + 1) * 2.7}rem` }}>
          {entries.map(([pid, r], i) => {
            const p = state.players[pid];
            return (
              <Reveal key={pid} step={step} at={beats.marks[i]} effect="land" className="wl-mark" style={{ left: `${r.value}%`, bottom: `${rows[pid] * 2.7}rem` }}>
                <span className="wl-mark-face" style={{ borderColor: p?.avatarColor }}>{p?.avatar || p?.name?.charAt(0)}</span>
              </Reveal>
            );
          })}
        </div>
        <div className="wl-bar">
          <Reveal step={step} at={beats.wedge} effect="fill" className="wl-wedge">
            {zones.map((z, i) => {
              const from = Math.max(0, target - z.within);
              const to = Math.min(100, target + z.within);
              return <div key={z.within} className={`wl-zone wl-zone-${zones.length - 1 - i}`} style={{ left: `${from}%`, width: `${to - from}%` }} />;
            })}
            <div className="wl-target" style={{ left: `${target}%` }} />
          </Reveal>
          {entries.map(([pid, r], i) => (
            <Reveal key={pid} step={step} at={beats.marks[i]} effect="fade" className="wl-pin" style={{ left: `${r.value}%`, background: state.players[pid]?.avatarColor || '#fff' }} />
          ))}
        </div>
        <Reveal step={step} at={beats.wedge} effect="pop" className="wl-target-label">
          🎯 Target: {target}%
          {zones.length > 0 && (
            <span className="wl-zone-key">
              {[...zones].reverse().map((z, i) => <span key={z.within} className={`wl-key wl-zone-${i}`}>±{z.within} = {z.points}</span>)}
            </span>
          )}
        </Reveal>
      </div>
      <Reveal step={step} at={beats.points} effect="land" className="wl-results">
        {ranked.map(([pid, r]) => (
          <div key={pid} className={`wl-result${r.points > 0 ? ' scored' : ''}`}>
            <span className="wl-result-name">{state.players[pid]?.avatar} {state.players[pid]?.name}</span>
            <span className="wl-result-label">{r.label} · {r.value}%</span>
            <span className="wl-result-points">+{r.points}</span>
          </div>
        ))}
      </Reveal>
      <Reveal step={step} at={beats.psychic} effect="slam" className="wl-psychic">
        🔮 {psychic?.avatar} {hd.psychicName} (Psychic) +{hd.psychicBonus || 0}{hd.multiplier > 1 ? ' · double points!' : ''}
      </Reveal>
    </>
  );
}

export function WavelengthHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  const results = state.phase === 'ROUND_RESULTS' && !hd.voided;
  return (
    <>
      {(state.phase === 'CLUE_GIVING' || state.phase === 'DIALING' || state.phase === 'ROUND_RESULTS') && (
        <div className="center-stack phase-enter" style={{ maxWidth: '900px', width: '100%' }}>
          {state.phase !== 'ROUND_RESULTS' && <DoubleBadge hd={hd} />}
          {/* The clue is free text (up to 120 chars), so it gets a smaller size than a fixed title. */}
          <div className="host-phase-title" style={state.phase === 'CLUE_GIVING' ? undefined : { fontSize: 'clamp(1.8rem, 3.5vw, 3rem)', overflowWrap: 'anywhere' }}>
            <EmojiText text={state.phase === 'CLUE_GIVING'
              ? `🔮 ${state.players[hd.psychicId]?.name} is the Psychic!`
              : hd.voided
              ? '📡 No clue this round'
              : `📡 Clue: "${hd.clue}"`} />
          </div>
          {hd.voided && (
            <p className="host-prompting-sub">{hd.voidReason}, so this round is skipped. Nobody scores.</p>
          )}
          {secondsLeft !== null && !results && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0.5rem auto' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          {results ? <WavelengthReveal state={state} hd={hd} /> : (
            <div className="party-card wl-dial-card">
              <div className="wl-dial-ends">
                <span style={{ color: 'var(--party-cyan)' }}>⬅️ {hd.spectrum?.[0]}</span>
                <span style={{ color: 'var(--party-orange, #f97316)' }}>{hd.spectrum?.[1]} ➡️</span>
              </div>
              <div className="wl-bar" />
            </div>
          )}
          {state.phase === 'DIALING' && (
            <PlayerStatusGrid players={seated.filter((p: any) => p.id !== hd.psychicId)} done={state.done} />
          )}
        </div>
      )}
    </>
  );
}

export function WavelengthPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [dialValue, setDialValue] = useState(50);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setInputValue('');
    setDialValue(50);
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

  // Same rule as the server (clueHasNumber in lib/party/games/wavelength.ts).
  const clueHasNumber = /[\p{N}%٪％]/u.test(inputValue);
  // The server refused the clue: let the Psychic fix it.
  const clueError: string | undefined = pd?.clueError;
  const clueRejected: number = pd?.clueRejected || 0;
  useEffect(() => {
    if (clueRejected) setVoted(false);
  }, [clueRejected]);

  return (
    <>
      {pd?.phase === 'CLUE_GIVING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          <div className="party-card" style={{ padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: '1.05rem', marginBottom: '0.5rem' }}>
              <span style={{ color: 'var(--party-cyan)' }}>⬅️ {pd.spectrum?.[0]}</span>
              <span style={{ color: 'var(--party-orange, #f97316)' }}>{pd.spectrum?.[1]} ➡️</span>
            </div>
            <div style={{ position: 'relative', height: '24px', borderRadius: '999px', background: 'linear-gradient(90deg, #06b6d4, #a855f7, #f97316)', overflow: 'hidden' }}>
              {pd.isPsychic && pd.target !== null && pd.target !== undefined && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `calc(${pd.target}% - 6px)`,
                    width: '12px',
                    background: '#fff',
                    border: '2px solid #000',
                    borderRadius: '4px',
                    boxShadow: '0 0 12px #fff',
                  }}
                />
              )}
            </div>
            {pd.isPsychic && pd.target !== null && pd.target !== undefined && (
              <div style={{ textAlign: 'center', marginTop: '0.5rem', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '1.1rem' }}>
                🎯 Secret Target: {pd.target}%
              </div>
            )}
          </div>

          {pd.isPsychic ? (
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (inputValue.trim() && !clueHasNumber) submitOnce({ type: 'SUBMIT_CLUE', clue: inputValue.trim() });
              }}
            >
              <div style={{ textAlign: 'center', fontSize: '0.9rem', color: 'var(--party-text-muted)', fontWeight: 700 }}>
                🔮 You are the Psychic! Give a clue that sits at <strong>{pd.target}%</strong> on this spectrum:
              </div>
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                className="party-input"
                placeholder="Type your clue…"
                maxLength={60}
                autoFocus
                enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.15rem', padding: '1rem' }}
              />
              {(clueHasNumber || (clueError && !voted)) && (
                <div role="alert" style={{ textAlign: 'center', color: 'var(--party-red)', fontWeight: 800, fontSize: '0.9rem' }}>
                  No numbers or % in your clue. Describe it in words!
                </div>
              )}
              <button type="submit" disabled={!inputValue.trim() || clueHasNumber || voted} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>
                Broadcast Clue 📡
              </button>
            </form>
          ) : (
            <PhoneWaiting
              title={`🔮 ${pd.psychicName || state.players[hd.psychicId]?.name} is the Psychic`}
              detail="Waiting for their clue on the spectrum…"
              waitingOn={state.waitingOn}
              players={state.players}
              meId={state.me?.id}
              tip={(pd.multiplier || hd.multiplier) > 1 ? 'Last round: every point counts double!' : 'Think about where they’d put things on this spectrum.'}
            />
          )}
        </div>
      )}
      {pd?.phase === 'DIALING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          {(pd.multiplier || hd.multiplier) > 1 && <DoubleBadge hd={{ multiplier: pd.multiplier || hd.multiplier }} />}
          <div style={{ textAlign: 'center', fontSize: '0.8rem', fontWeight: 800, color: 'var(--party-text-muted)', textTransform: 'uppercase' }}>
            🔮 {pd.psychicName || state.players[hd.psychicId]?.name}'s Clue:
          </div>
          <div className="player-prompt-box" style={{ fontSize: '1.4rem', marginBottom: '0.25rem' }}>
            "{pd.clue}"
          </div>

          <div className="party-card" style={{ padding: '1.1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: '1rem', marginBottom: '0.6rem' }}>
              <span style={{ color: 'var(--party-cyan)' }}>0% · {pd.spectrum?.[0]}</span>
              <span style={{ color: 'var(--party-orange, #f97316)' }}>{pd.spectrum?.[1]} · 100%</span>
            </div>

            <div style={{ position: 'relative', height: '28px', borderRadius: '999px', background: 'linear-gradient(90deg, #06b6d4, #a855f7, #f97316)', marginBottom: '0.75rem' }}>
              <div
                style={{
                  position: 'absolute',
                  top: '-4px',
                  bottom: '-4px',
                  left: `calc(${(pd.isPsychic ? pd.target : (pd.lockedDial ?? dialValue))}% - 5px)`,
                  width: '10px',
                  background: '#fff',
                  border: '2px solid #000',
                  borderRadius: '4px',
                }}
              />
            </div>

            {!pd.isPsychic && pd.lockedDial === null && !voted && (
              <>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={dialValue}
                  onChange={(e) => setDialValue(Number(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--party-cyan)', height: '2rem', cursor: 'pointer' }}
                />
                <div style={{ textAlign: 'center', fontFamily: 'monospace', fontWeight: 900, fontSize: '1.5rem', color: 'var(--party-yellow)', marginTop: '0.25rem' }}>
                  {dialValue}%
                </div>
              </>
            )}
          </div>

          {pd.isPsychic ? (
            <PhoneWaiting
              title="Clue sent ✓"
              detail={<>“{pd.clue}” · target {pd.target}%</>}
              waitingOn={state.waitingOn}
              players={state.players}
              meId={state.me?.id}
              tip="Poker face! You score 60% of your team’s average."
            />
          ) : pd.lockedDial !== null || voted ? (
            <PhoneWaiting
              title="Locked in ✓"
              detail={<>📡 {pd.lockedDial ?? dialValue}% on “{pd.clue}”</>}
              waitingOn={state.waitingOn}
              players={state.players}
              meId={state.me?.id}
              tip={(pd.multiplier || hd.multiplier) > 1 ? 'Last round: double points!' : 'Within 4% is a bullseye: 800 points.'}
            />
          ) : (
            <button
              type="button"
              onClick={() => submitOnce({ type: 'SUBMIT_DIAL', value: dialValue })}
              className="party-btn party-btn-primary"
              style={{ padding: '1rem', fontSize: '1.15rem' }}
            >
              Lock In {dialValue}% 📡
            </button>
          )}
        </div>
      )}
      {pd?.phase === 'ROUND_RESULTS' && pd.voided && (
        <div className="player-waiting">
          <div style={{ fontSize: '3rem' }}>📡</div>
          <div className="player-waiting-title">Round skipped</div>
          <p className="player-waiting-sub">{pd.message}</p>
        </div>
      )}
      {pd?.phase === 'ROUND_RESULTS' && !pd.voided && (
        <PhoneRevealGate revealKey={`wl-${hd.round}`} revealMs={hd.revealMs} tip="Everyone’s dial lands first, then the target.">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {pd.message && (
            <div className="party-card mind-my-outcome" style={{ color: (pd.myResult?.points || pd.psychicBonus) ? 'var(--party-green)' : 'var(--party-text-muted)', border: `2px solid ${(pd.myResult?.points || pd.psychicBonus) ? 'var(--party-green)' : 'var(--party-border)'}` }}>
              {pd.message}
            </div>
          )}
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.05rem', color: 'var(--party-yellow)' }}>
            🎯 Target: {pd.target}% — Clue: "{pd.clue}"
          </div>
          <div className="party-card" style={{ padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '0.85rem', marginBottom: '0.5rem' }}>
              <span style={{ color: 'var(--party-cyan)' }}>{pd.spectrum?.[0]}</span>
              <span style={{ color: 'var(--party-orange, #f97316)' }}>{pd.spectrum?.[1]}</span>
            </div>
            <div style={{ position: 'relative', height: '28px', borderRadius: '999px', background: 'linear-gradient(90deg, #06b6d4, #a855f7, #f97316)' }}>
              <div
                title={`Target: ${pd.target}%`}
                style={{
                  position: 'absolute',
                  top: '-5px',
                  bottom: '-5px',
                  left: `calc(${pd.target}% - 6px)`,
                  width: '12px',
                  background: 'var(--party-green)',
                  border: '2px solid #fff',
                  borderRadius: '4px',
                  zIndex: 3,
                }}
              />
              {Object.entries(hd.results || {}).map(([pid, r]: [string, any]) => (
                <div
                  key={pid}
                  title={`${state.players[pid]?.name}: ${r.value}%`}
                  style={{
                    position: 'absolute',
                    top: '2px',
                    bottom: '2px',
                    left: `calc(${r.value}% - 4px)`,
                    width: '8px',
                    background: state.players[pid]?.avatarColor || '#fff',
                    border: '1px solid #000',
                    borderRadius: '999px',
                    zIndex: 2,
                  }}
                />
              ))}
            </div>
          </div>
          {Object.entries(hd.results || {}).map(([pid, r]: [string, any]) => (
            <div key={pid} className="party-card" style={{ padding: '0.65rem 0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                <span style={{ fontWeight: 800, color: state.players[pid]?.avatarColor, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {state.players[pid]?.avatar} {state.players[pid]?.name}
                </span>
                <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: r.points > 0 ? 'var(--party-green)' : 'var(--party-text-muted)' }}>
                  +{r.points}
                </span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)', fontWeight: 700, marginTop: '0.15rem' }}>
                {r.label} · guessed {r.value}% (off by {r.diff})
              </div>
            </div>
          ))}
        </div>
        </PhoneRevealGate>
      )}
    </>
  );
}
