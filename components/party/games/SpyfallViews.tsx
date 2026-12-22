'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { VoterFaces } from '@/components/party/HostShow';
import { partyAudio } from '@/components/party/audio';
import { EmojiText } from './shared';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PlayerStatusGrid } from '@/components/party/show/PlayerStatusDots';

// Out of Place's screens: on the TV who's asking whom and who hasn't been asked, the places, the
// clock, accusations and their votes, the final accusation turns, the caught Spy's last chance and
// the reveal (with everyone's roles); on the phone a dossier that looks the same for everyone until
// pressed, one tap to say who you're asking, the Places sheet (where the Spy can guess), accusing,
// voting and your result. Nothing on a phone at rest may differ for the Spy.
// The game is lib/party/games/spyfall.ts.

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

/** The places in play. `tall`: beside the question trail; otherwise across the screen. */
function PlaceGrid({ locations, tall }: { locations?: { name: string; emoji: string }[]; tall?: boolean }) {
  const n = locations?.length || 0;
  const cols = tall ? (n > 16 ? 3 : 2) : n > 16 ? 6 : 4;
  return (
    <div className={`spy-places${tall ? ' tall' : ''}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {locations?.map((loc) => (
        <div key={loc.name} className="spy-place" data-long={loc.name.length > 14 || undefined}><span aria-hidden>{loc.emoji}</span> {loc.name}</div>
      ))}
    </div>
  );
}

/** Who's asking whom, big; the trail behind it; and everyone in the game, with whoever hasn't been asked lit up. */
export function QuestionTrail({ state, seated, onPass }: { state: any; seated: any[]; onPass?: (pid: string) => void }) {
  const hd = state.hostData || {};
  const trail: { from: string; to: string }[] = hd.trail || [];
  const last = trail[trail.length - 1];
  // The last question is still on: whoever was asked is answering, and asks next.
  const on = last && last.to === hd.askerId ? last : null;
  const notAsked: string[] = hd.notAsked || [];
  return (
    <>
      <div className="spy-ask" key={hd.questionCount || 0} role="status">
        {on ? (
          <>
            <div className="spy-ask-faces"><span>{face(state, on.from)}</span><i aria-hidden>➜</i><span className="to">{face(state, on.to)}</span></div>
            <div className="spy-ask-line" data-long={name(state, on.from).length + name(state, on.to).length > 18 || undefined}><b>{name(state, on.from)}</b> asks <b className="to">{name(state, on.to)}</b></div>
            <div className="spy-ask-next">{name(state, on.to)} answers, then asks someone else</div>
          </>
        ) : (
          <>
            <div className="spy-ask-faces"><span className="to">{face(state, hd.askerId)}</span></div>
            <div className="spy-ask-line"><b className="to">{name(state, hd.askerId)}</b> asks {trail.length ? 'next' : 'first'}</div>
            <div className="spy-ask-next">Like: &ldquo;{hd.samplePrompt}&rdquo;</div>
          </>
        )}
      </div>
      <div className="spy-trail" aria-label="The questions so far">
        {trail.length === 0 ? <span className="spy-trail-empty">Ask out loud, then tap their name on your phone</span> : (
          <>
            {hd.questionCount > trail.length && <span className="spy-trail-more">+{hd.questionCount - trail.length}</span>}
            {trail.map((q, i) => (
              <span key={(hd.questionCount || 0) - trail.length + i} className="spy-trail-link">
                {(i === 0 || trail[i - 1].to !== q.from) && <span>{face(state, q.from)}</span>}
                <i aria-hidden>›</i><span>{face(state, q.to)}</span>
              </span>
            ))}
          </>
        )}
      </div>
      <div className="spy-roster">
        {seated.filter((p) => !p.left).map((p) => {
          const fresh = notAsked.includes(p.id);
          const asking = p.id === hd.askerId;
          const canPass = !!onPass && (hd.askable || []).includes(p.id);
          return (
            <button key={p.id} type="button" disabled={!canPass} onClick={() => onPass?.(p.id)}
              className={`spy-seat${asking ? ' asking' : fresh ? ' fresh' : ''}`} title={canPass ? `${name(state, hd.askerId)} asked ${p.name}` : undefined}>
              <span aria-hidden>{p.avatar}</span><span className="spy-seat-name">{p.name}</span>
              <small>{asking ? 'asking' : fresh ? 'not asked yet' : '✓ asked'}</small>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** One line, so it fits whatever else is up: who was accused last, and how the vote went. */
function LastAccusation({ state, la }: { state: any; la: any }) {
  if (!la || la.passed) return null;
  return (
    <div className="spy-failed">
      ❌ {name(state, la.accuserId)} accused {name(state, la.accusedId)}: <span className="yes">{la.yes?.length || 0} yes</span>, <span className="no">{la.no?.length || 0} no</span>
    </div>
  );
}

export function SpyfallHost({ state, secondsLeft, pct, seated, sendAction }: { state: any; secondsLeft: number | null; pct: number; seated: any[]; sendAction?: (action: any) => Promise<boolean> }) {
  const hd = state.hostData || {};
  // A small sound per question: the room is talking, so the narrator stays out of it.
  const questions = state.phase === 'DISCUSSION' ? hd.questionCount || 0 : null;
  const heard = useRef<number | null>(null);
  useEffect(() => {
    if (questions !== null && heard.current !== null && questions > heard.current) partyAudio.sfx('pop');
    heard.current = questions;
  }, [questions]);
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
        <div className="spy-floor phase-enter">
          <div className="spy-head">
            <div className="host-phase-title"><EmojiText text="🕵️‍♀️ Find the Spy!" /></div>
            <TimerRow secondsLeft={secondsLeft} pct={pct} />
          </div>
          <div className="spy-columns">
            <div className="spy-talk">
              <QuestionTrail state={state} seated={seated} onPass={sendAction ? (pid) => sendAction({ type: 'PASS_QUESTION', askedId: pid }) : undefined} />
              <LastAccusation state={state} la={hd.lastAccusation} />
            </div>
            <div className="spy-board">
              <div className="spy-board-title">📍 Where are we? One of these {hd.locations?.length} places</div>
              <PlaceGrid locations={hd.locations} tall />
              <div className="spy-accuse-line">
                {opensIn > 0
                  ? `☝️ Accusations open in ${clock(opensIn)}`
                  : `☝️ Accuse someone from your phone, once each a round${hd.accusers?.length ? ` (used: ${hd.accusers.map((p: string) => face(state, p)).join(' ')})` : ''}`}
              </div>
            </div>
          </div>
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
        <div className="center-stack phase-enter spy-wide">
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
        <div className="center-stack phase-enter spy-wide">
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
  borderRadius: '10px', padding: '0.5rem 0.55rem', minHeight: 44, color: '#fff', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left',
});

/**
 * The place list. Everyone can tap a place and gets the same button, so a glance (or a thumb
 * hovering over the list) says nothing; only the Spy's goes in.
 */
function PlacesSheet({ pd, hd, onGuess, busy, title }: { pd: any; hd: any; onGuess: (place: string) => void; busy: boolean; title?: string }) {
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState(false);
  const places: { name: string; emoji: string }[] = pd?.locations || hd.locations || [];
  return (
    <div className="party-card" style={{ padding: '1rem', maxWidth: 'none' }}>
      <div style={{ fontWeight: 900, fontSize: '0.9rem', marginBottom: '0.6rem', textAlign: 'center' }}>
        {title || `📍 The ${places.length} places. The Spy can lock one in: right wins the round, wrong loses it.`}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
        {places.map((loc) => (
          <button key={loc.name} type="button" aria-pressed={pick === loc.name} onClick={() => { setPick(loc.name); setNote(false); }} style={sheetBtn(pick === loc.name)}>{loc.emoji} {loc.name}</button>
        ))}
      </div>
      {pick && (
        <div className="spy-lock">
          <button type="button" disabled={busy} onClick={() => (pd?.isSpy ? onGuess(pick) : setNote(true))} className="party-btn party-btn-primary" style={{ width: '100%' }}>
            🔒 Lock in {pick}
          </button>
          {note && <div role="status">Only the Spy’s guess counts.</div>}
        </div>
      )}
    </div>
  );
}

/** Faces to tap, one tap each. */
function AskWho({ state, ids, onPick }: { state: any; ids: string[]; onPick: (pid: string) => void }) {
  return (
    <div className="spy-ask-who">
      {ids.map((pid) => <button key={pid} type="button" onClick={() => onPick(pid)}><span aria-hidden>{face(state, pid)}</span> {name(state, pid)}</button>)}
    </div>
  );
}

/**
 * The question going round. The asker taps who they asked, and that player asks next. It never
 * stops the round: a wrong tap can be changed, the VIP can pass it on, and if the asker's phone
 * has dropped off, whoever they asked says so.
 */
function QuestionTurn({ state, hd, me, sendAction, sendHostAction }: { state: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean>; sendHostAction?: (action: any) => Promise<boolean> }) {
  // Which question a picker was opened on, so the next one closes it.
  const [open, setOpen] = useState<{ at: number; what: 'change' | 'pass' } | null>(null);
  const at = hd.questionCount || 0;
  const picker = open && open.at === at ? open.what : null;
  const last = hd.trail?.[hd.trail.length - 1];
  const asking = hd.askerId === me.id;
  const iAsked = last?.from === me.id && last?.to === hd.askerId;
  const asleep = state.players?.[hd.askerId]?.connected === false;
  const toggle = (what: 'change' | 'pass') => setOpen(picker === what ? null : { at, what });

  useEffect(() => { if (asking) { try { navigator.vibrate?.(60); } catch { /* not on this phone */ } } }, [asking]);

  if (!hd.askerId) return null;
  if (asking) {
    return (
      <div className="party-card spy-turn mine">
        <div className="spy-turn-title">💬 Your turn to ask</div>
        <div className="spy-turn-sub">{last?.to === me.id ? `Answer ${name(state, last.from)}, then ask someone out loud and tap them` : 'Ask someone out loud, then tap them'}{at === 0 && hd.samplePrompt ? `, e.g. “${hd.samplePrompt}”` : ''}</div>
        <AskWho state={state} ids={hd.askable || []} onPick={(pid) => sendAction({ type: 'SUBMIT_QUESTION', askedId: pid })} />
      </div>
    );
  }
  return (
    <div className="party-card spy-turn">
      <div className="spy-turn-title">
        {last?.to === hd.askerId ? <>💬 {iAsked ? 'You' : name(state, last.from)} asked {face(state, last.to)} {name(state, last.to)}</> : <>💬 {face(state, hd.askerId)} {name(state, hd.askerId)} asks {at ? 'next' : 'first'}</>}
      </div>
      <div className="spy-turn-actions">
        {asleep && (hd.askable || []).includes(me.id) && <button type="button" onClick={() => sendAction({ type: 'SUBMIT_QUESTION', askedId: me.id })}>🙋 {name(state, hd.askerId)} asked me</button>}
        {iAsked && hd.changeable?.length > 0 && <button type="button" aria-expanded={picker === 'change'} onClick={() => toggle('change')}>Wrong name?</button>}
        {sendHostAction && <button type="button" aria-expanded={picker === 'pass'} onClick={() => toggle('pass')}>⏭️ Move it on for {name(state, hd.askerId)}</button>}
      </div>
      {picker === 'change' && <><div className="spy-turn-sub">Who did you ask?</div><AskWho state={state} ids={hd.changeable} onPick={(pid) => sendAction({ type: 'SUBMIT_QUESTION', askedId: pid, change: true })} /></>}
      {picker === 'pass' && sendHostAction && <><div className="spy-turn-sub">Who did {name(state, hd.askerId)} ask?</div><AskWho state={state} ids={hd.askable || []} onPick={(pid) => sendHostAction({ type: 'PASS_QUESTION', askedId: pid })} /></>}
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

export function SpyfallPhone({ state, pd, hd, me, sendAction, sendHostAction }: {
  state: any; pd: any; hd: any; me: any; sendAction: (action: any) => Promise<boolean>;
  /** Only on the VIP's phone. */
  sendHostAction?: (action: any) => Promise<boolean>;
}) {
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
          {phase === 'DISCUSSION' && <QuestionTurn state={state} hd={hd} me={me} sendAction={sendAction} sendHostAction={sendHostAction} />}
          {myTurn && <PickPlayer state={state} me={me} onPick={(pid) => send({ type: 'SUBMIT_ACCUSATION', accusedId: pid })} label="☝️ Accuse {name}" />}
          {toolbar}
          {sheet === 'accuse' && phase === 'DISCUSSION' && (
            <div className="party-card" style={{ padding: '1rem', maxWidth: 'none' }}>
              <div style={{ fontWeight: 900, fontSize: '0.9rem', marginBottom: '0.6rem', textAlign: 'center' }}>Who is the Spy? Everyone else votes; you get one accusation a round.</div>
              <PickPlayer state={state} me={me} onPick={(pid) => send({ type: 'SUBMIT_ACCUSATION', accusedId: pid })} label="☝️ Accuse {name}" />
            </div>
          )}
          {sheet === 'places' && <PlacesSheet pd={pd} hd={hd} onGuess={guess} busy={busy} />}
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
              tip="Stay calm: it only passes if (nearly) everyone agrees."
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
            <PlacesSheet pd={pd} hd={hd} onGuess={guess} busy={busy} title="Last chance: pick the place and lock it in" />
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

