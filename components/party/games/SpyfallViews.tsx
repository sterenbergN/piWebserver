'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { EmojiText } from './shared';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PlayerStatusGrid } from '@/components/party/show/PlayerStatusDots';

// Spyfall's screens: on the TV the places, the clock, accusations and their votes, the final
// accusation turns, the caught Spy's last chance and the reveal (with everyone's roles); on
// the phone a dossier that looks the same for everyone until pressed, the Places sheet (where
// the Spy can guess), accusing, voting and your result. The game is lib/party/games/spyfall.ts.

/** 7:37, not 457s. */
export function clock(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.ceil(seconds ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const name = (state: any, pid?: string) => state.players?.[pid || '']?.name || '?';
const face = (state: any, pid?: string) => state.players?.[pid || '']?.avatar || '🕵️';

function TimerRow({ secondsLeft, pct, color = 'var(--party-red)', max = 600 }: { secondsLeft: number | null; pct: number; color?: string; max?: number }) {
  if (secondsLeft === null) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: max, width: '100%', margin: '0 auto 1rem' }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: color }} /></div>
      <div style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{clock(secondsLeft)}</div>
    </div>
  );
}

function PlaceGrid({ locations, cols = 4 }: { locations?: { name: string; emoji: string }[]; cols?: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: '0.5rem', width: '100%' }}>
      {locations?.map((loc) => (
        <div key={loc.name} className="party-card" style={{ padding: '0.45rem 0.6rem', textAlign: 'center', fontWeight: 800, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 'none' }}>
          <span style={{ fontSize: '1.15rem', marginRight: '0.35rem' }}>{loc.emoji}</span> {loc.name}
        </div>
      ))}
    </div>
  );
}

function LastAccusation({ state, la }: { state: any; la: any }) {
  if (!la || la.passed) return null;
  return (
    <div className="party-card" style={{ maxWidth: 'none', width: 'auto', padding: '0.6rem 1.1rem', margin: '0 auto 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
      <span style={{ fontWeight: 900 }}>❌ {name(state, la.accuserId)}’s accusation of {name(state, la.accusedId)} failed</span>
      <span style={{ color: 'var(--party-green)', fontWeight: 800 }}>yes</span><VoterFaces ids={la.yes || []} players={state.players} />
      <span style={{ color: 'var(--party-red)', fontWeight: 800 }}>no</span><VoterFaces ids={la.no || []} players={state.players} />
    </div>
  );
}

export function SpyfallHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  // Re-render each second so "accusations open in…" counts down.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (state.phase !== 'DISCUSSION') return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [state.phase]);
  const opensIn = hd.accuseOpensAt ? Math.ceil((hd.accuseOpensAt - Date.now()) / 1000) : 0;

  return (
    <>
      {state.phase === 'DISCUSSION' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '880px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text="🕵️‍♀️ Find the Spy!" /></div>
          <p className="host-prompting-sub">{hd.subMessage || hd.message}</p>
          <TimerRow secondsLeft={secondsLeft} pct={pct} />
          <div style={{ fontWeight: 800, marginBottom: '0.75rem', color: 'var(--party-cyan)' }}>
            {opensIn > 0
              ? `☝️ Accusations open in ${clock(opensIn)}`
              : `☝️ Accuse someone from your phone — once each per round${hd.accusers?.length ? ` (used: ${hd.accusers.map((p: string) => name(state, p)).join(', ')})` : ''}`}
          </div>
          <LastAccusation state={state} la={hd.lastAccusation} />
          {/* Compact so all 16 locations fit above the score ticker on a 720p TV. */}
          <PlaceGrid locations={hd.locations} />
        </div>
      )}
      {state.phase === 'ACCUSATION' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '760px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text={hd.message || '☝️ Accusation!'} /></div>
          <div style={{ fontSize: '4rem', margin: '0.5rem 0' }}>{face(state, hd.accuserId)} ➡️ {face(state, hd.accusedId)}</div>
          <p className="host-prompting-sub">{hd.subMessage}</p>
          <div style={{ fontSize: '1.3rem', fontWeight: 900, marginBottom: '0.75rem' }}>Needs {hd.required} of {hd.votersCount} to agree</div>
          <TimerRow secondsLeft={secondsLeft} pct={pct} max={500} />
          <PlayerStatusGrid players={seated.filter((p: any) => p.id !== hd.accusedId)} done={state.done} />
          {!hd.final && hd.discussionLeft > 0 && (
            <div className="text-muted" style={{ marginTop: '1rem', fontWeight: 800 }}>⏸️ Clock stopped at {clock(hd.discussionLeft)}</div>
          )}
        </div>
      )}
      {state.phase === 'ACCUSE_TURN' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '880px', width: '100%' }}>
          <div className="host-phase-title"><EmojiText text={hd.message || '⏰ Final accusations'} /></div>
          <p className="host-prompting-sub">{hd.subMessage}</p>
          <TimerRow secondsLeft={secondsLeft} pct={pct} max={500} />
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '1rem' }}>
            {(hd.finalQueue || []).map((pid: string, i: number) => (
              <div key={pid} className="party-card" style={{ width: 'auto', maxWidth: 'none', padding: '0.5rem 0.9rem', fontWeight: 900, opacity: i < hd.finalIndex ? 0.4 : 1, border: i === hd.finalIndex ? '3px solid var(--party-yellow)' : undefined }}>
                {face(state, pid)} {name(state, pid)}
              </div>
            ))}
          </div>
          <LastAccusation state={state} la={hd.lastAccusation} />
          <PlaceGrid locations={hd.locations} />
        </div>
      )}
      {state.phase === 'SPY_LAST_CHANCE' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '880px', width: '100%' }}>
          <div className="host-phase-title" style={{ background: 'none', WebkitTextFillColor: 'var(--party-green)', color: 'var(--party-green)' }}>{hd.message}</div>
          <div style={{ fontSize: '4rem' }}>{face(state, hd.spyId)}</div>
          <p className="host-prompting-sub">{hd.subMessage}</p>
          <TimerRow secondsLeft={secondsLeft} pct={pct} max={500} color="var(--party-yellow)" />
          <PlaceGrid locations={hd.locations} />
        </div>
      )}
      {state.phase === 'RESULTS' && (
        <div className="center-stack phase-enter" style={{ maxWidth: '900px', width: '100%' }}>
          <div className="host-phase-title" style={{ background: 'none', WebkitTextFillColor: hd.spyCaught ? 'var(--party-green)' : 'var(--party-red)', color: hd.spyCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {hd.headline}
          </div>
          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.75rem', width: '100%' }}>
            <div className="party-card" style={{ padding: '1.1rem 1.5rem', textAlign: 'center', flex: 1, minWidth: '240px' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>The Spy Was</div>
              <div style={{ fontSize: '1.9rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.3rem' }}>{face(state, hd.spyId)} {name(state, hd.spyId)}</div>
            </div>
            <div className="party-card" style={{ padding: '1.1rem 1.5rem', textAlign: 'center', flex: 1, minWidth: '240px' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>Secret Location</div>
              <div style={{ fontSize: '1.9rem', fontWeight: 900, color: 'var(--party-green)', marginTop: '0.3rem' }}>{hd.locationEmoji} {hd.location}</div>
            </div>
          </div>
          {hd.lastAccusation?.passed && (
            <div className="party-card" style={{ maxWidth: 'none', width: 'auto', padding: '0.6rem 1.1rem', marginTop: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span style={{ fontWeight: 900 }}>☝️ {name(state, hd.lastAccusation.accuserId)} accused {name(state, hd.lastAccusation.accusedId)}</span>
              <VoterFaces ids={hd.lastAccusation.yes || []} players={state.players} />
            </div>
          )}
          {hd.roles && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '0.5rem', width: '100%', marginTop: '1rem' }}>
              {seated.map((p: any) => {
                const spy = p.id === hd.spyId;
                const pts = hd.points?.[p.id];
                return (
                  <div key={p.id} className="party-card" style={{ maxWidth: 'none', padding: '0.5rem 0.75rem', textAlign: 'left', border: spy ? '2px solid var(--party-red)' : undefined }}>
                    <div style={{ fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.avatar} {p.name}</div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: spy ? 'var(--party-red)' : 'var(--party-text-muted)' }}>
                      {spy ? '🕵️ The Spy' : hd.roles[p.id] || '—'}{pts ? <span style={{ color: 'var(--party-yellow)' }}> · +{pts}</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** Press and hold to read; identical for everyone at rest so nobody can spot the Spy's phone. */
function HoldToPeek({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const hide = () => setOpen(false);
  return (
    <button
      type="button"
      onPointerDown={() => setOpen(true)}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setOpen(true); }}
      onKeyUp={hide}
      onBlur={hide}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Press and hold to see your secret role"
      style={{
        width: '100%', height: '10rem', borderRadius: '18px', padding: '1rem',
        background: 'rgba(255,255,255,0.06)', border: '2px solid var(--party-border)', color: 'var(--party-text)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
        overflow: 'hidden', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', touchAction: 'none',
      }}
    >
      {open ? children : (
        <>
          <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 800, color: 'var(--party-text-muted)' }}>Secret Dossier</span>
          <span style={{ fontSize: '2rem' }}>👆</span>
          <span style={{ fontWeight: 900, fontSize: '1.05rem' }}>Press and hold to peek</span>
        </>
      )}
    </button>
  );
}

function Dossier({ pd }: { pd: any }) {
  return (
    <HoldToPeek>
      <span style={{ fontSize: '2rem' }}>{pd.isSpy ? '🕵️‍♀️' : pd.locationEmoji}</span>
      <span style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.35rem', fontWeight: 900 }}>{pd.isSpy ? 'You are the Spy' : pd.location}</span>
      <span style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--party-text-muted)' }}>{pd.isSpy ? 'Work out the place from the questions' : `Your role: ${pd.role}`}</span>
    </HoldToPeek>
  );
}

const sheetBtn = (on: boolean): React.CSSProperties => ({
  background: on ? 'rgba(250, 204, 21, 0.25)' : 'rgba(255,255,255,0.06)', border: `1px solid ${on ? 'var(--party-yellow)' : 'var(--party-border)'}`,
  borderRadius: '10px', padding: '0.55rem', color: '#fff', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left',
});

/** The place list. The Spy can pick one and lock in a guess; detectives just read it. */
function PlacesSheet({ pd, hd, canGuess, onGuess, busy, title }: { pd: any; hd: any; canGuess: boolean; onGuess: (place: string) => void; busy: boolean; title?: string }) {
  const [pick, setPick] = useState<string | null>(null);
  const places: { name: string; emoji: string }[] = pd?.locations || hd.locations || [];
  return (
    <div className="party-card" style={{ padding: '1rem', maxWidth: 'none' }}>
      <div style={{ fontWeight: 900, fontSize: '0.9rem', marginBottom: '0.6rem', textAlign: 'center' }}>
        {title || (canGuess ? '🎯 Know where you are? Pick it and lock it in — right wins, wrong loses.' : `📍 All possible places (${places.length})`)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
        {places.map((loc) => canGuess ? (
          <button key={loc.name} type="button" onClick={() => setPick(loc.name)} style={sheetBtn(pick === loc.name)}>{loc.emoji} {loc.name}</button>
        ) : (
          <div key={loc.name} style={{ ...sheetBtn(false), cursor: 'default' }}>{loc.emoji} {loc.name}</div>
        ))}
      </div>
      {canGuess && pick && (
        <button type="button" disabled={busy} onClick={() => onGuess(pick)} className="party-btn party-btn-primary" style={{ width: '100%', marginTop: '0.75rem' }}>
          Final answer: {pick}
        </button>
      )}
    </div>
  );
}

function PickPlayer({ state, me, exclude, onPick, label }: { state: any; me: any; exclude?: string[]; onPick: (pid: string) => void; label: string }) {
  const [pick, setPick] = useState<string | null>(null);
  const ids = (state.playerOrder || []).filter((pid: string) => pid !== me.id && !state.players[pid]?.left && !exclude?.includes(pid));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div className="player-faker-vote-grid">
        {ids.map((pid: string) => (
          <button key={pid} type="button" className="player-faker-vote-btn" style={pick === pid ? { borderColor: 'var(--party-red)', background: 'rgba(239,68,68,0.2)' } : undefined} onClick={() => setPick(pid)}>
            {face(state, pid)} {name(state, pid)}
          </button>
        ))}
      </div>
      {pick && (
        <button type="button" className="party-btn" style={{ background: 'var(--party-red)', color: '#fff', fontWeight: 900 }} onClick={() => onPick(pick)}>
          {label.replace('{name}', name(state, pick))}
        </button>
      )}
    </div>
  );
}

export function SpyfallPhone({ state, pd, hd, me, sendAction }: { state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'none' | 'places' | 'accuse'>('none');
  const [myVote, setMyVote] = useState<boolean | null>(null);
  const [, setTick] = useState(0);

  // A new screen starts fresh.
  useEffect(() => {
    setBusy(false);
    setSheet('none');
    setMyVote(null);
  }, [state?.phase, state?.data?.phase, state?.data?.round, hd?.turnPlayerId, hd?.accusedId]);
  useEffect(() => {
    if (pd?.phase !== 'DISCUSSION') return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [pd?.phase]);

  const send = async (action: any) => {
    setBusy(true);
    if (!(await sendAction(action))) setBusy(false);
  };
  const guess = (place: string) => send({ type: 'SPY_GUESS_LOCATION', location: place });

  const phase = pd?.phase;
  const usedAccusation = (hd.accusers || []).includes(me.id);
  // The phone page only renders once the live stream has sent the room, so reading the clock here is safe.
  const opensIn = hd.accuseOpensAt ? Math.ceil((hd.accuseOpensAt - Date.now()) / 1000) : 0;
  const myTurn = phase === 'ACCUSE_TURN' && hd.turnPlayerId === me.id;
  const hasVoted = busy || Boolean(pd?.hasVoted);

  const toolbar = (
    <div style={{ display: 'flex', gap: '0.6rem' }}>
      <button type="button" className="party-btn" onClick={() => setSheet(sheet === 'places' ? 'none' : 'places')}
        style={{ flex: 1, background: 'rgba(255,255,255,0.08)', border: '2px solid var(--party-border)', color: '#fff', fontWeight: 900 }}>
        📍 Places
      </button>
      {phase === 'DISCUSSION' && (
        <button type="button" className="party-btn" disabled={usedAccusation || opensIn > 0} onClick={() => setSheet(sheet === 'accuse' ? 'none' : 'accuse')}
          style={{ flex: 1, background: 'rgba(255,255,255,0.08)', border: '2px solid var(--party-border)', color: '#fff', fontWeight: 900, opacity: usedAccusation || opensIn > 0 ? 0.5 : 1 }}>
          {usedAccusation ? '☝️ Accusation used' : opensIn > 0 ? `☝️ Accuse in ${clock(opensIn)}` : '☝️ Accuse'}
        </button>
      )}
    </div>
  );

  return (
    <>
      {(phase === 'DISCUSSION' || phase === 'ACCUSE_TURN') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {phase === 'ACCUSE_TURN' && (
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)' }}>
              {myTurn ? '⏰ Your turn: accuse someone!' : `⏰ Time’s up — ${name(state, hd.turnPlayerId)} is accusing…`}
            </div>
          )}
          <Dossier pd={pd} />
          {phase === 'DISCUSSION' && hd.firstAskerName && (
            <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--party-cyan)', fontWeight: 800 }}>
              💬 {hd.firstAskerName} asks the first question{hd.samplePrompt ? ` (e.g. "${hd.samplePrompt}")` : ''}. Whoever answers asks the next one.
            </div>
          )}
          {myTurn && <PickPlayer state={state} me={me} onPick={(pid) => send({ type: 'SUBMIT_ACCUSATION', accusedId: pid })} label="☝️ Accuse {name}" />}
          {toolbar}
          {sheet === 'accuse' && phase === 'DISCUSSION' && (
            <div className="party-card" style={{ padding: '1rem', maxWidth: 'none' }}>
              <div style={{ fontWeight: 900, fontSize: '0.9rem', marginBottom: '0.6rem', textAlign: 'center' }}>Who is the Spy? Everyone else votes; you get one accusation a round.</div>
              <PickPlayer state={state} me={me} onPick={(pid) => send({ type: 'SUBMIT_ACCUSATION', accusedId: pid })} label="☝️ Accuse {name}" />
            </div>
          )}
          {sheet === 'places' && <PlacesSheet pd={pd} hd={hd} canGuess={Boolean(pd.isSpy)} onGuess={guess} busy={busy} />}
        </div>
      )}
      {phase === 'ACCUSATION' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-red)', fontSize: '1.2rem' }}>{hd.message || '☝️ Accusation!'}</div>
          {hd.accusedId === me.id ? (
            <PhoneWaiting
              title="You’re accused! 😱"
              detail="Make your case out loud: everyone else is voting."
              waitingOn={state.waitingOn}
              players={state.players}
              meId={me.id}
              tip={pd.isSpy ? 'Stay calm. It only passes if (nearly) everyone agrees.' : 'Ask them a question only someone at the place could answer.'}
            />
          ) : hasVoted ? (
            <PhoneWaiting
              title="Vote locked in ✓"
              detail={myVote === null ? (hd.accuserId === me.id ? <>You accused {face(state, hd.accusedId)} {name(state, hd.accusedId)}</> : undefined) : <>{myVote ? '👍 Agree' : '👎 Disagree'}: {face(state, hd.accusedId)} {name(state, hd.accusedId)} is the Spy</>}
              waitingOn={state.waitingOn}
              players={state.players}
              meId={me.id}
              tip={`It needs ${hd.required} of ${hd.votersCount} to agree.`}
            />
          ) : (
            <>
              <div style={{ textAlign: 'center', fontWeight: 800 }}>Is {name(state, hd.accusedId)} the Spy? It needs {hd.required} of {hd.votersCount} to agree.</div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" className="party-btn" style={{ flex: 1, background: 'var(--party-green)', color: '#0b0b12', fontWeight: 900, padding: '1.1rem' }} onClick={() => { setMyVote(true); send({ type: 'SUBMIT_ACCUSATION_VOTE', agree: true }); }}>👍 Agree</button>
                <button type="button" className="party-btn" style={{ flex: 1, background: 'var(--party-red)', color: '#fff', fontWeight: 900, padding: '1.1rem' }} onClick={() => { setMyVote(false); send({ type: 'SUBMIT_ACCUSATION_VOTE', agree: false }); }}>👎 Disagree</button>
              </div>
            </>
          )}
          <Dossier pd={pd} />
        </div>
      )}
      {phase === 'SPY_LAST_CHANCE' && (
        pd.isSpy ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '1.2rem' }}>🎯 Caught! Name the place for partial points</div>
            <PlacesSheet pd={pd} hd={hd} canGuess onGuess={guess} busy={busy} title="Last chance — pick the place and lock it in" />
          </div>
        ) : (
          <PhoneWaiting
            title={`🎯 ${name(state, hd.spyId)} was the Spy!`}
            detail="They get one guess at the place."
            waitingOn={state.waitingOn}
            players={state.players}
            meId={me.id}
            tip="Don’t give the place away. Poker faces!"
          />
        )
      )}
      {phase === 'RESULTS' && (
        <div className="player-result-screen" style={{ gap: '0.85rem' }}>
          {pd.message && (
            <div className="party-card mind-my-outcome" style={{ color: pd.points ? 'var(--party-green)' : 'var(--party-text-muted)', border: `2px solid ${pd.points ? 'var(--party-green)' : 'var(--party-border)'}` }}>
              <div style={{ fontSize: '2.2rem' }}>{pd.points ? '🎉' : '🤷'}</div>
              {pd.message}
            </div>
          )}
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.25rem', textAlign: 'center', color: pd.spyCaught ? 'var(--party-green)' : 'var(--party-red)' }}>
            {pd.spyCaught ? '🎉' : '🕵️‍♀️'} {pd.headline || hd.headline}
          </div>
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>The Spy Was</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-red)', marginTop: '0.25rem' }}>{face(state, hd.spyId)} {pd.spyName || name(state, hd.spyId)}</div>
          </div>
          <div className="party-card" style={{ width: '100%', padding: '1rem', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--party-text-muted)', fontWeight: 800 }}>Secret Location</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--party-green)', marginTop: '0.25rem' }}>{pd.location || `${hd.locationEmoji || ''} ${hd.location || ''}`}</div>
          </div>
        </div>
      )}
    </>
  );
}

