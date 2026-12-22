'use client';

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { EmojiText } from './shared';
import { useLiveDials, useLiveSender } from './liveMeter';
import { safeVibrate } from '@/components/party/PhoneExtras';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal, useHoldScores, useRevealStep } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { wavelengthReveal } from '@/lib/party/reveal-timelines';
import { MISS, ZONES, spotWords, teamNeedle, zoneLabel, zoneOf } from '@/lib/party/mind-meter';

// Mind Meter's screens (game id `wavelength`): one wide meter that fills the TV, with the team's
// needle and everyone's face moving on it live, and a big thumb pad with the same meter on each phone.
// The game is lib/party/games/wavelength.ts; the live spots are lib/party/live-dials.ts.

// ─── The meter ─────────────────────────────────────────────────────────────────

const BARS = 56;
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
const COLD = [34, 211, 238], MID = [168, 85, 247], WARM = [251, 146, 60];
/** Each bar's place on the meter, colour and height (a gentle uneven skyline, the same every time). */
const BAR_LOOK = Array.from({ length: BARS }, (_, i) => {
  const t = i / (BARS - 1);
  return {
    value: t * 100,
    style: {
      '--c': t < 0.5 ? mix(COLD, MID, t * 2) : mix(MID, WARM, t * 2 - 1),
      '--h': (0.56 + 0.2 * Math.sin(i * 0.62) * Math.sin(i * 0.23 + 1)).toFixed(3),
      '--i': i,
    } as CSSProperties,
  };
});

/** idle: a slow wave. live: steady. frozen: dimmed, holding its breath. sweep: lights run along it. lit: the hidden zone. */
export type MeterMode = 'idle' | 'live' | 'frozen' | 'sweep' | 'lit';

export function Meter({ mode, target, needle, faint, small, children }: {
  mode: MeterMode;
  /** Shown only when lit. */
  target?: number;
  needle?: number | null;
  /** The needle as a hint rather than the main thing (a guesser's own phone). */
  faint?: boolean;
  small?: boolean;
  children?: ReactNode;
}) {
  const lit = mode === 'lit' && typeof target === 'number';
  return (
    <div className={`mm-meter mm-${mode}${small ? ' small' : ''}`} aria-hidden>
      <div className="mm-track">
        <div className="mm-bars">
          {BAR_LOOK.map((b, i) => (
            <span key={i} className={lit ? `z${zoneOf(b.value, target)}` : undefined} style={b.style} />
          ))}
        </div>
        {lit && [...ZONES].reverse().map((z, i) => {
          const from = Math.max(0, target - z.within);
          return <div key={z.within} className={`mm-zone z${ZONES.length - 1 - i}`} style={{ left: `${from}%`, width: `${Math.min(100, target + z.within) - from}%` }} />;
        })}
        {typeof needle === 'number' && (
          <div className={`mm-at mm-needle${faint ? ' faint' : ''}`} style={{ transform: `translateX(${needle}%)` }}><i /></div>
        )}
        {lit && <div className="mm-at mm-bull" style={{ transform: `translateX(${target}%)` }}><i>🎯</i></div>}
        {children}
      </div>
      <div className="mm-ticks">{Array.from({ length: 21 }, (_, i) => <span key={i} className={i % 5 === 0 ? 'big' : undefined} />)}</div>
    </div>
  );
}

/**
 * Where each face sits: its own spot, on the first row where it doesn't cover another. Once every
 * row is full there, faces fan out sideways a little rather than hide each other (back towards the
 * middle at the right-hand end).
 */
export function stackFaces(spots: Record<string, number>, rows: number, gap: number): Record<string, { x: number; row: number }> {
  const lines: { pid: string; x: number }[][] = Array.from({ length: rows }, () => []);
  const end = (line: { x: number }[]) => (line.length ? line[line.length - 1].x : -Infinity);
  for (const [pid, value] of Object.entries(spots).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))) {
    const line = lines.find((l) => value - end(l) >= gap) || lines.reduce((a, b) => (end(b) < end(a) ? b : a));
    line.push({ pid, x: value - end(line) >= gap ? value : Math.max(value, end(line) + gap / 2) });
  }
  const out: Record<string, { x: number; row: number }> = {};
  lines.forEach((line, row) => {
    let limit = 100;
    for (const f of [...line].reverse()) {
      const x = Math.min(f.x, limit);
      out[f.pid] = { x, row };
      limit = x - gap / 2;
    }
  });
  return out;
}

function Faces({ state, spots, rows, gap, heroes }: { state: any; spots: Record<string, number>; rows: number; gap: number; heroes?: string[] }) {
  const at = stackFaces(spots, rows, gap);
  // In seat order, so React moves the faces instead of rebuilding them.
  return (
    <>
      {(state.playerOrder as string[]).filter((pid) => at[pid]).map((pid) => {
        const p = state.players[pid];
        const cls = `mm-face${state.done?.[pid] ? ' locked' : ''}${heroes?.includes(pid) ? ' hero' : ''}`;
        return (
          <div key={pid} className="mm-at" style={{ transform: `translateX(${at[pid].x}%)` }}>
            <span className={cls} style={{ borderColor: p?.avatarColor, '--row': at[pid].row } as CSSProperties}>{p?.avatar || p?.name?.charAt(0)}</span>
          </div>
        );
      })}
    </>
  );
}

/** Long text gets smaller type, so it stays on its line or two. */
const sizeOf = (text: string | undefined, big: number, mid: number) => ((text?.length ?? 0) <= big ? 'xl' : (text?.length ?? 0) <= mid ? 'lg' : 'md');

const DoubleBadge = () => <span className="mm-double">⚡ Double points! Last round</span>;

const HERO_LINES = ['You were right. They should have listened!', 'You had it. They talked right over you!'];

// ─── TV ────────────────────────────────────────────────────────────────────────

/** Everyone writes at once: a fader each, which slides up as their clue comes in. */
function WritingStage({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const inCount = seated.filter((p) => state.done?.[p.id]).length;
  return (
    <div className={`mm-stage phase-enter${seated.length > 9 ? ' crowded' : ''}`}>
      <div className="host-phase-title mm-write-title"><EmojiText text="🎚️ Everyone, write your clue!" /></div>
      <p className="mm-write-sub">Your phone has a secret spot between two ends. Say something that sits right on it. No numbers!</p>
      <div className="mm-desk">
        <Meter mode="idle" />
        <div className="mm-faders">
          {seated.map((p) => {
            const done = Boolean(state.done?.[p.id]);
            return (
              <div key={p.id} className={`mm-fader${done ? ' up' : ''}`}>
                <div className="mm-slot"><span className="mm-knob" style={{ borderColor: p.avatarColor }}>{p.avatar || p.name?.charAt(0)}</span></div>
                <span className="mm-fader-name">{p.name}</span>
              </div>
            );
          })}
        </div>
      </div>
      <Clock secondsLeft={secondsLeft} pct={pct} note={`${inCount} of ${seated.length} clues in`} />
    </div>
  );
}

function Clock({ secondsLeft, pct, note }: { secondsLeft: number | null; pct: number; note?: string }) {
  if (secondsLeft === null) return null;
  return (
    <div className="mm-clock">
      {note && <span className="mm-clock-note">{note}</span>}
      <div className="mm-clock-bar"><span style={{ transform: `scaleX(${Math.max(0, Math.min(100, pct)) / 100})` }} /></div>
      <span className="mm-clock-num">{Math.ceil(secondsLeft)}s</span>
    </div>
  );
}

/**
 * One clue, from the argument to the answer. The same meter carries straight on into the results, so
 * the faces freeze where they were; then the lights sweep, the hidden zone lights up, and the verdict
 * lands (the beats in lib/party/reveal-timelines.ts). The score strip waits for the last of them.
 */
function RoundStage({ state, hd, secondsLeft, pct }: { state: any; hd: any; secondsLeft: number | null; pct: number }) {
  const results = state.phase === 'ROUND_RESULTS';
  const live = useLiveDials(state.liveDials, hd.round);
  const heroes: string[] = hd.heroes || [];
  const { timeline, beats } = wavelengthReveal(heroes.length > 0);
  const key = results ? `mm-${hd.round}` : null;
  const reached = useRevealStep(key, timeline);
  const step = results ? reached : -1;
  useHoldScores(key, timeline[timeline.length - 1]);
  useBeatSfx(key, step, {
    [beats.sweep]: 'whoosh',
    [beats.target]: 'slam',
    [beats.verdict]: hd.teamZone === 0 ? 'cheer' : hd.teamZone === MISS ? 'boo' : 'ding',
    ...(beats.hero !== null ? { [beats.hero]: 'pop' as const } : {}),
  });

  const spots: Record<string, number> = results
    ? Object.fromEntries(Object.entries(hd.results || {}).map(([pid, r]: [string, any]) => [pid, r.value]))
    : live?.spots || {};
  const needle: number | null = results ? hd.needle ?? null : live?.needle ?? null;
  const mode: MeterMode = !results ? 'live' : step >= beats.target ? 'lit' : step >= beats.sweep ? 'sweep' : 'frozen';
  const ends: string[] = hd.spectrum || [];
  const giver = state.players[hd.psychicId];
  const guessers = (state.playerOrder as string[]).filter((pid) => pid !== hd.psychicId && state.players[pid] && !state.players[pid].left);
  const missing = guessers.filter((pid) => spots[pid] === undefined);
  const locked = guessers.filter((pid) => state.done?.[pid]).length;
  const crowded = guessers.length > 8;
  const endSize = sizeOf(ends.reduce((a, b) => (b.length > a.length ? b : a), ''), 12, 22);

  return (
    <div className={`mm-stage phase-enter${crowded ? ' crowded' : ''}`}>
      <div className="mm-head">
        <span className="mm-giver">
          <span className="mm-giver-face" style={{ borderColor: giver?.avatarColor }}>
            {giver?.avatar || giver?.name?.charAt(0)}
            {!results && (live?.squirms ?? 0) > 0 && <i key={live!.squirms} className="mm-squirm">😬</i>}
          </span>
          <span className="mm-giver-name">{hd.psychicName}’s clue</span>
        </span>
        {hd.multiplier > 1 && <DoubleBadge />}
        {!results && <Clock secondsLeft={secondsLeft} pct={pct} />}
      </div>
      <div className={`mm-clue ${sizeOf(hd.clue, 16, 34)}`}><span>{hd.clue}</span></div>
      <Meter mode={mode} target={hd.target} needle={needle}>
        <Faces state={state} spots={spots} rows={crowded ? 5 : 4} gap={crowded ? 3.4 : 4.3} heroes={beats.hero !== null && step >= beats.hero ? heroes : undefined} />
      </Meter>
      <div className={`mm-ends ${endSize}`}>
        <span className="mm-end left">{ends[0]}</span>
        <div className="mm-middle">
          {!results && (
            <div className="mm-readout">
              <span>{needle === null ? 'Grab the needle!' : 'The team says'}</span>
              <strong>{needle === null ? 'Drag on your phone' : spotWords(needle, ends)}</strong>
            </div>
          )}
          {results && (
            <Reveal step={step} at={beats.verdict} effect="slam" className={`mm-verdict z${hd.teamZone}`}>
              <strong>{needle === null ? 'Nobody moved it' : zoneLabel(hd.teamZone)}</strong>
              <span>{hd.teamPoints > 0 ? `+${hd.teamPoints} for everyone` : `It was ${spotWords(hd.target, ends)}`}</span>
            </Reveal>
          )}
        </div>
        <span className="mm-end right">{ends[1]}</span>
      </div>
      <div className="mm-foot">
        {!results && (
          <>
            {hd.noClue?.length > 0 && <span className="mm-note">No clue from {hd.noClue.join(', ')}, so {hd.noClue.length > 1 ? 'they miss their turns' : 'they miss their turn'}.</span>}
            {missing.length > 0
              ? <span className="mm-note">Not on the meter yet: {missing.map((pid) => <b key={pid} className="mm-note-face" title={state.players[pid]?.name}>{state.players[pid]?.avatar || state.players[pid]?.name}</b>)}</span>
              : <span className="mm-note">🔒 {locked} of {guessers.length} locked in</span>}
          </>
        )}
        {results && beats.hero !== null && (
          <Reveal step={step} at={beats.hero} effect="pop" className="mm-heroes">
            <span className="mm-heroes-say">🙌 They were closer. You should have listened!</span>
            {heroes.slice(0, 4).map((pid) => (
              <span key={pid} className="mm-hero">{state.players[pid]?.avatar} {state.players[pid]?.name} <b>+{hd.results[pid].bonus}</b></span>
            ))}
            {heroes.length > 4 && <span className="mm-hero">+{heroes.length - 4} more</span>}
          </Reveal>
        )}
      </div>
    </div>
  );
}

export function WavelengthHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  if (state.phase === 'CLUE_GIVING') return <WritingStage state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />;
  if (state.phase === 'ROUND_RESULTS' && hd.voided) {
    return (
      <div className="mm-stage mm-void phase-enter">
        <div className="host-phase-title"><EmojiText text="🎚️ Not a word!" /></div>
        <p className="mm-write-sub">{hd.voidReason}, so nobody scores.</p>
        <Meter mode="idle" />
      </div>
    );
  }
  // One element for both phases, so the meter and its faces stay put as the reveal begins.
  if (state.phase === 'DIALING' || state.phase === 'ROUND_RESULTS') return <RoundStage key={hd.round} state={state} hd={hd} secondsLeft={secondsLeft} pct={pct} />;
  return null;
}

// ─── Phone ─────────────────────────────────────────────────────────────────────

const PhoneEnds = ({ ends }: { ends?: string[] }) => (
  <div className="mm-phone-ends"><span>◀&nbsp;{ends?.[0]}</span><span>{ends?.[1]}&nbsp;▶</span></div>
);

/** Writing: your scale, your secret spot lit up on it, and a box. */
function ClueForm({ state, pd, sendAction }: { state: any; pd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  // Same rule as the server (clueHasNumber in lib/party/games/wavelength.ts).
  const hasNumber = /[\p{N}%٪％]/u.test(text);
  const send = async () => {
    const clue = text.trim();
    if (!clue || hasNumber) return;
    setSending(true);
    if (await sendAction({ type: 'SUBMIT_CLUE', clue })) setEditing(false);
    setSending(false);
  };
  const sent = pd.clueSent && !editing;
  return (
    <div className="mm-phone">
      <div className="mm-phone-title">Your secret spot</div>
      <div>
        <PhoneEnds ends={pd.spectrum} />
        <Meter mode="lit" target={pd.target} small />
      </div>
      <div className="mm-phone-say">It’s <strong>{spotWords(pd.target, pd.spectrum)}</strong>.</div>
      {sent ? (
        <>
          <PhoneWaiting
            title="Clue sent ✓"
            detail={<>“{pd.clueSent}”</>}
            waitingOn={state.waitingOn}
            meId={state.me?.id}
            tip="Everyone’s clue gets its own round. Keep yours to yourself until it’s up!"
          />
          <button type="button" className="party-btn party-btn-outline" onClick={() => { setText(pd.clueSent); setEditing(true); }}>✏️ Change my clue</button>
        </>
      ) : (
        <form className="mm-phone-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label className="mm-phone-hint" htmlFor="mm-clue">What sits right there? The room has to find it from your clue.</label>
          <input id="mm-clue" type="text" value={text} onChange={(e) => setText(e.target.value)} className="party-input mm-phone-input" placeholder="Type your clue…" maxLength={60} autoComplete="off" enterKeyHint="send" />
          {(hasNumber || pd.clueError) && <div role="alert" className="mm-phone-error">No numbers in your clue. Describe it in words!</div>}
          <button type="submit" disabled={!text.trim() || hasNumber || sending} className="party-btn party-btn-primary">Send my clue 🎚️</button>
        </form>
      )}
    </div>
  );
}

const PAD_EDGE = 26;

/** A guesser's thumb pad: drag anywhere on it, nudge, lock in, and change your mind until time runs out. */
function DialPad({ state, pd, hd, sendAction, roomCode, playerKey }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean>; roomCode?: string; playerKey?: string }) {
  const meId: string = state.me?.id;
  const live = useLiveDials(hd.live, hd.round);
  // Back where this phone had it after a refresh.
  const [mine, setMine] = useState<number | null>(() => pd.lockedDial ?? hd.live?.spots?.[meId] ?? null);
  const [busy, setBusy] = useState(false);
  const pad = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const locked = typeof pd.lockedDial === 'number';
  const frozen = locked || busy || Boolean(state.paused);
  const sender = useLiveSender(roomCode, playerKey, !locked && !state.paused);
  const shown: number | null = locked ? pd.lockedDial : mine;

  // The needle with this phone's own spot as it is now, not as the server last heard it.
  const spots: Record<string, number> = { ...(live?.spots || {}), ...(shown !== null ? { [meId]: shown } : {}) };
  const needle = teamNeedle(Object.values(spots));

  const move = (to: number) => {
    if (frozen) return;
    const value = Math.max(0, Math.min(100, Math.round(to)));
    if (value === mine) return;
    // A tick under the thumb at every mark on the scale.
    if (Math.floor(value / 5) !== Math.floor((mine ?? -5) / 5)) safeVibrate(6);
    setMine(value);
    sender?.move(value);
  };
  const toPointer = (e: PointerEvent) => {
    const box = pad.current?.getBoundingClientRect();
    if (!box) return;
    move(((e.clientX - box.left - PAD_EDGE) / (box.width - PAD_EDGE * 2)) * 100);
  };
  const onKey = (e: KeyboardEvent) => {
    const by = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 } as Record<string, number>)[e.key];
    if (!by) return;
    e.preventDefault();
    move((mine ?? 50) + by);
  };
  const act = async (action: any) => {
    setBusy(true);
    await sendAction(action);
    setBusy(false);
  };
  const phonesOnly = Boolean(state.settings?.phonesOnly);
  const others = Object.fromEntries(Object.entries(spots).filter(([pid]) => pid !== meId));
  const waiting = (state.waitingOn || []).filter((n: string) => n !== state.me?.name);

  return (
    <div className="mm-phone">
      {(hd.multiplier ?? 1) > 1 && <div className="mm-phone-center"><DoubleBadge /></div>}
      <div>
        <div className="mm-phone-title">{pd.psychicName}’s clue</div>
        <div className={`mm-phone-clue ${sizeOf(pd.clue, 16, 34)}`}>{pd.clue}</div>
      </div>
      <div>
        <PhoneEnds ends={pd.spectrum} />
        <div
          ref={pad}
          className={`mm-pad${locked ? ' locked' : ''}${shown === null ? ' untouched' : ''}`}
          role="slider" tabIndex={0} aria-label={`Where the clue sits, from ${pd.spectrum?.[0]} to ${pd.spectrum?.[1]}`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown ?? 50} aria-valuetext={shown === null ? 'not placed yet' : spotWords(shown, pd.spectrum)} aria-disabled={frozen}
          onKeyDown={onKey}
          onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); toPointer(e); }}
          onPointerMove={(e) => { if (dragging.current) toPointer(e); }}
          onPointerUp={() => { dragging.current = false; }}
          onPointerCancel={() => { dragging.current = false; }}
        >
          <Meter mode="live" needle={needle} faint small>
            {phonesOnly && <Faces state={{ ...state, done: undefined }} spots={others} rows={3} gap={8} />}
            {shown !== null && <div className="mm-at mm-mine" style={{ transform: `translateX(${shown}%)` }}><i style={{ borderColor: state.me?.avatarColor }}>{locked ? '🔒' : state.me?.avatar || '●'}</i></div>}
          </Meter>
          {shown === null && <span className="mm-pad-hint">👆 Drag here</span>}
        </div>
      </div>
      <div className="mm-phone-say">
        {shown === null ? 'Put yourself on the meter to pull the team’s needle.' : <>You: <strong>{spotWords(shown, pd.spectrum)}</strong>{needle !== null && Object.keys(others).length > 0 && <> · Team: {spotWords(needle, pd.spectrum)}</>}</>}
      </div>
      {locked ? (
        <>
          <button type="button" className="party-btn party-btn-outline" disabled={busy} onClick={() => act({ type: 'SUBMIT_DIAL_UNLOCK' })}>🔓 Unlock and move</button>
          <div className="mm-phone-hint" role="status">Locked in ✓ {waiting.length ? `Waiting on ${waiting.length > 3 ? `${waiting.slice(0, 3).join(', ')} +${waiting.length - 3}` : waiting.join(', ')}` : ''}</div>
        </>
      ) : (
        <>
          <div className="mm-nudge">
            <button type="button" className="party-btn party-btn-outline" disabled={frozen} aria-label={`Nudge towards ${pd.spectrum?.[0]}`} onClick={() => move((mine ?? 50) - 1)}>◀ Nudge</button>
            <button type="button" className="party-btn party-btn-outline" disabled={frozen} aria-label={`Nudge towards ${pd.spectrum?.[1]}`} onClick={() => move((mine ?? 50) + 1)}>Nudge ▶</button>
          </div>
          <button type="button" className="party-btn party-btn-primary" disabled={frozen || mine === null} onClick={() => act({ type: 'SUBMIT_DIAL', value: mine })}>🔒 Lock in</button>
          <div className="mm-phone-hint">No lock? Wherever you leave it counts.</div>
        </>
      )}
    </div>
  );
}

const SQUIRM_WAIT_MS = 2_600;

/** The clue-giver watches the needle, says nothing, and may squirm. */
function SquirmPad({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const live = useLiveDials(hd.live, hd.round);
  const [resting, setResting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const squirm = () => {
    safeVibrate(15);
    setResting(true);
    timer.current = setTimeout(() => setResting(false), SQUIRM_WAIT_MS);
    sendAction({ type: 'SUBMIT_SQUIRM' });
  };
  return (
    <div className="mm-phone">
      {(hd.multiplier ?? 1) > 1 && <div className="mm-phone-center"><DoubleBadge /></div>}
      <div>
        <div className="mm-phone-title">Your clue is up. Not a word!</div>
        <div className={`mm-phone-clue ${sizeOf(pd.clue, 16, 34)}`}>{pd.clue}</div>
      </div>
      <div>
        <PhoneEnds ends={pd.spectrum} />
        <Meter mode="lit" target={pd.target} needle={live?.needle} small>
          {Boolean(state.settings?.phonesOnly) && <Faces state={{ ...state, done: undefined }} spots={live?.spots || {}} rows={3} gap={8} />}
        </Meter>
      </div>
      <div className="mm-phone-say">{typeof live?.needle === 'number' ? 'That’s their needle, live. 🎯 is where you want it.' : 'Nobody has moved the needle yet…'}</div>
      {/* The squirm is a wobble on the TV; without one there is nothing to see. */}
      {!state.settings?.phonesOnly && <button type="button" className="mm-squirm-btn" disabled={resting || Boolean(state.paused)} onClick={squirm}><span aria-hidden>😬</span> Squirm on the TV</button>}
      <div className="mm-phone-hint">You score what the team scores. Poker face!</div>
    </div>
  );
}

const GIVER_LINES = ['They read your mind!', 'So nearly in sync.', 'Same ballpark, at least.', 'What were they thinking?'];

function PhoneResult({ state, pd, hd }: { state: any; pd: any; hd: any }) {
  const r = pd.myResult;
  const total = (hd.teamPoints || 0) + (r?.bonus || 0);
  const double = (hd.multiplier ?? 1) > 1;
  const line = pd.isPsychic
    ? GIVER_LINES[hd.teamZone] ?? ''
    : r?.bonus > 0
    ? (Object.keys(hd.results || {}).length > 1 ? HERO_LINES[(hd.round || 0) % HERO_LINES.length] : 'Dead on. Take a bonus!')
    : r ? `Your spot: ${r.label.toLowerCase().replace('!', '')}.` : 'You weren’t on the meter.';
  return (
    <div className="mm-phone">
      <div className="party-card mind-my-outcome mm-outcome" data-good={total > 0 || undefined}>
        <div className="mm-outcome-zone">{hd.needle === null ? 'Nobody moved it' : zoneLabel(hd.teamZone)}</div>
        <div className="mm-outcome-points">+{total}{double && total > 0 ? ' (double points!)' : ''}</div>
        {r?.bonus > 0 && <div className="mm-outcome-split">{hd.teamPoints} for the team + {r.bonus} for you</div>}
        <div>{line}</div>
      </div>
      <div className={`mm-phone-clue ${sizeOf(pd.clue, 16, 34)}`}>{pd.clue}</div>
      <div>
        <PhoneEnds ends={pd.spectrum} />
        <Meter mode="lit" target={pd.target} needle={hd.needle} small>
          {r && <div className="mm-at mm-mine" style={{ transform: `translateX(${r.value}%)` }}><i style={{ borderColor: state.me?.avatarColor }}>{state.me?.avatar || '●'}</i></div>}
        </Meter>
      </div>
      <div className="mm-phone-say">🎯 It was <strong>{spotWords(pd.target, pd.spectrum)}</strong>.</div>
    </div>
  );
}

export function WavelengthPhone({ state, pd, hd, sendAction, roomCode, playerKey }: {
  state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean>;
  /** For this phone's live moves, which go out on their own (see liveMeter.ts). */
  roomCode?: string; playerKey?: string;
}) {
  if (pd?.phase === 'CLUE_GIVING') return <ClueForm key={`${pd.spectrum?.join('|')}-${pd.target}`} state={state} pd={pd} sendAction={sendAction} />;
  if (pd?.phase === 'DIALING') {
    return pd.isPsychic
      ? <SquirmPad key={hd.round} state={state} pd={pd} hd={hd} sendAction={sendAction} />
      : <DialPad key={hd.round} state={state} pd={pd} hd={hd} sendAction={sendAction} roomCode={roomCode} playerKey={playerKey} />;
  }
  if (pd?.phase === 'ROUND_RESULTS' && pd.voided) {
    return (
      <div className="player-waiting">
        <div style={{ fontSize: '3rem' }}>🎚️</div>
        <div className="player-waiting-title">Not a word!</div>
        <p className="player-waiting-sub">{pd.message}</p>
      </div>
    );
  }
  if (pd?.phase === 'ROUND_RESULTS') {
    return (
      // With no TV there's nothing to wait for.
      <PhoneRevealGate revealKey={`mm-${hd.round}`} revealMs={state.settings?.phonesOnly ? 0 : hd.revealMs} tip="The needle’s frozen. Watch where the lights stop.">
        <PhoneResult state={state} pd={pd} hd={hd} />
      </PhoneRevealGate>
    );
  }
  return null;
}
