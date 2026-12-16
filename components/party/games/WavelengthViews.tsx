'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';

// Wavelength's screens: the spectrum on the TV, and on the phone the psychic's
// clue box, the dial and the results.
// The game itself is lib/party/games/wavelength.ts.

export function WavelengthHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {(state.phase === 'CLUE_GIVING' || state.phase === 'DIALING' || state.phase === 'ROUND_RESULTS') && (
        <div className="center-stack phase-enter" style={{ maxWidth: '820px', width: '100%' }}>
          {/* The clue is free text (up to 120 chars), so it gets a smaller size than a fixed title. */}
          <div className="host-phase-title" style={state.phase === 'CLUE_GIVING' ? undefined : { fontSize: 'clamp(1.8rem, 3.5vw, 3rem)', overflowWrap: 'anywhere' }}>
            <EmojiText text={state.phase === 'CLUE_GIVING'
              ? `🔮 ${state.players[state.hostData.psychicId]?.name} is the Psychic!`
              : state.hostData.voided
              ? '📡 No clue this round'
              : `📡 Clue: "${state.hostData.clue}"`} />
          </div>
          {state.hostData.voided && (
            <p className="host-prompting-sub">{state.hostData.voidReason}, so this round is skipped. Nobody scores.</p>
          )}
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0.5rem auto' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-cyan)' }} /></div>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          <div className="party-card" style={{ width: '100%', maxWidth: 'none', padding: '1.25rem 1.75rem', margin: '0.5rem 0 1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.6rem', fontWeight: 900, marginBottom: '1rem' }}>
              <span style={{ color: 'var(--party-cyan)' }}>⬅️ {state.hostData.spectrum?.[0]}</span>
              <span style={{ color: 'var(--party-orange, #f97316)' }}>{state.hostData.spectrum?.[1]} ➡️</span>
            </div>
            <div style={{ position: 'relative', height: '42px', borderRadius: '999px', background: 'linear-gradient(90deg, #06b6d4, #a855f7, #f97316)' }}>
              {state.phase === 'ROUND_RESULTS' && state.hostData.target !== undefined && (
                <div
                  style={{
                    position: 'absolute',
                    top: '-8px',
                    bottom: '-8px',
                    left: `calc(${state.hostData.target}% - 8px)`,
                    width: '16px',
                    background: 'var(--party-green)',
                    border: '3px solid #fff',
                    borderRadius: '6px',
                    zIndex: 3,
                  }}
                />
              )}
              {state.phase === 'ROUND_RESULTS' && Object.entries(state.hostData.results || {}).map(([pid, r]: [string, any]) => (
                <div
                  key={pid}
                  style={{
                    position: 'absolute',
                    top: '4px',
                    bottom: '4px',
                    left: `calc(${r.value}% - 6px)`,
                    width: '12px',
                    background: state.players[pid]?.avatarColor || '#fff',
                    border: '2px solid #000',
                    borderRadius: '999px',
                    zIndex: 2,
                  }}
                />
              ))}
            </div>
            {state.phase === 'ROUND_RESULTS' && !state.hostData.voided && (
              <div style={{ textAlign: 'center', fontSize: '1.5rem', fontWeight: 900, color: 'var(--party-yellow)', marginTop: '1rem' }}>
                🎯 Target: {state.hostData.target}%
                {state.hostData.psychicBonus > 0 && (
                  <span style={{ color: 'var(--party-green)', marginLeft: '1rem' }}>🔮 {state.hostData.psychicName} +{state.hostData.psychicBonus}</span>
                )}
              </div>
            )}
          </div>
          {state.phase === 'DIALING' && (
            <div className="host-player-status-grid">
              {seated
                .filter((p: any) => p.id !== state.hostData.psychicId)
                .map((p: any) => {
                  const done = state.done?.[p.id];
                  return (
                    <div key={p.id} className="host-player-status">
                      <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`}>{done ? '✓' : p.name.charAt(0)}</div>
                      <span>{p.name}</span>
                    </div>
                  );
                })}
            </div>
          )}
          {state.phase === 'ROUND_RESULTS' && state.hostData.results && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center', width: '100%' }}>
              {Object.entries(state.hostData.results).map(([pid, r]: [string, any]) => (
                <div key={pid} className="party-card" style={{ width: 'auto', maxWidth: 'none', padding: '0.75rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontWeight: 900, color: state.players[pid]?.avatarColor }}>{state.players[pid]?.name}</span>
                  <span className="text-muted">({r.value}%)</span>
                  <span style={{ fontWeight: 900, color: r.points > 0 ? 'var(--party-green)' : 'var(--party-text-muted)' }}>+{r.points} pts</span>
                </div>
              ))}
            </div>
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
            <div className="player-waiting">
              <div style={{ fontSize: '3rem' }}>🔮</div>
              <div className="player-waiting-title">
                {pd.psychicName || state.players[hd.psychicId]?.name} is the Psychic
              </div>
              <p className="player-waiting-sub">Waiting for their clue on the spectrum…</p>
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'DIALING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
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
            <div className="player-waiting">
              <div className="player-waiting-title">Target: {pd.target}%</div>
              <p className="player-waiting-sub">Players are dialing in their guesses…</p>
            </div>
          ) : pd.lockedDial !== null || voted ? (
            <div className="player-waiting">
              <div className="player-waiting-title">Locked In at {pd.lockedDial ?? dialValue}%! 📡</div>
            </div>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.1rem', color: 'var(--party-yellow)' }}>
            🎯 Target: {pd.target}% — Clue: "{pd.clue}"
          </div>
          {pd.message && (
            <div style={{ textAlign: 'center', fontWeight: 800, fontSize: '0.95rem', color: (pd.myResult?.points || pd.psychicBonus) ? 'var(--party-green)' : 'var(--party-text-muted)' }}>
              {pd.message}
            </div>
          )}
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
      )}
    </>
  );
}
