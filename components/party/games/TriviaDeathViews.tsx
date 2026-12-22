'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { partyAudio } from '@/components/party/audio';
import { Reveal, useHoldScores, useRevealStep, useScoresHeld } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { killingFloorReveal, triviaReveal } from '@/lib/party/reveal-timelines';
import { Candles, faceOf, LETTERS, money, nameOf, useGate } from './triviaShared';

// Trivia Death's TV screens: the questions, the Crypt (phases KILLING_FLOOR*) and the Final
// Escape. The phone's are in TriviaDeathPhone.tsx, the game in lib/party/games/trivia-death.ts.
// Styles: app/party/games-css/trivia.css.

export { TriviaDeathPhone } from './TriviaDeathPhone';

const seatedIds = (state: any): string[] => (state.playerOrder || []).filter((pid: string) => state.players?.[pid] && !state.players[pid].left);

/**
 * `value` as it stood before a reveal's points beat: while a reveal holds the scores
 * (useHoldScores), the strip keeps the last value it showed. Catching up waits a moment, so a
 * reveal that starts in the same update gets to put its hold on first.
 */
function useHeldValue<T>(value: T, key: string): T {
  const held = useScoresHeld();
  const [shown, setShown] = useState({ key, value });
  useEffect(() => {
    if (held || shown.key === key) return;
    const t = setTimeout(() => setShown({ key, value }), 60);
    return () => clearTimeout(t);
    // The key stands for the value.
  }, [held, key, shown.key]);
  return shown.key === key ? value : shown.value;
}

/** Cash that just went up, floating off the chip. */
function useGains(amounts: Record<string, number>) {
  const before = useRef<Record<string, number> | null>(null);
  const [gains, setGains] = useState<Record<string, { n: number; key: number }>>({});
  const key = JSON.stringify(amounts);
  useEffect(() => {
    const was = before.current;
    before.current = amounts;
    if (!was) return;
    const up = Object.entries(amounts).filter(([pid, n]) => was[pid] !== undefined && n > was[pid]);
    if (!up.length) return;
    setGains(Object.fromEntries(up.map(([pid, n]) => [pid, { n: n - was[pid], key: Date.now() }])));
    const t = setTimeout(() => setGains({}), 2200);
    return () => clearTimeout(t);
    // The key stands for the amounts.
  }, [key]);
  return gains;
}

/**
 * Everyone, once, along the bottom: alive or a ghost (with candles), their cash, and a tick when
 * they've answered. It stands in for the score strip (the host page leaves that out for this
 * game) and holds still until a reveal says who died or earned what.
 */
function SoulStrip({ state, h }: { state: any; h: any }) {
  const live = { statuses: h.playerStatuses || {}, money: h.playerMoney || {}, candles: h.ghostStreaks || {} };
  const shown = useHeldValue(live, JSON.stringify(live));
  const gains = useGains(shown.money);
  const answering = state.phase === 'QUESTION' || state.phase === 'FINAL_ESCAPE';
  const ids = seatedIds(state).filter((pid) => shown.statuses[pid]);
  const alive = ids.filter((pid) => shown.statuses[pid] === 'alive');
  const last = alive.length === 1 && ids.length > 1 && ids.every((pid) => shown.statuses[pid] !== 'escaped') ? alive[0] : null;
  const ranked = [...ids].sort((a, b) => (shown.money[b] ?? 0) - (shown.money[a] ?? 0));
  return (
    <div className="trv-souls">
      {ranked.map((pid) => {
        const p = state.players[pid];
        const status = shown.statuses[pid];
        const done = answering && Boolean(state.done?.[pid]);
        return (
          <div key={pid} className={`trv-soul ${status}${pid === last ? ' last' : ''}${done ? ' done' : ''}`} style={{ '--soul': p.avatarColor } as CSSProperties}>
            <span className={`trv-face${status === 'ghost' ? ' ghost' : ''}`}>{faceOf(p)}</span>
            {done && <b className="trv-tick" aria-label="answered">✓</b>}
            <span className="trv-soul-text">
              <span className="trv-soul-name">{p.name}</span>
              <span className="trv-soul-cash">{money(shown.money[pid])}{status === 'ghost' && <Candles lit={shown.candles[pid] ?? 0} />}</span>
            </span>
            {pid === last && <span className="trv-soul-tag">Last one breathing</span>}
            {gains[pid] && <span key={gains[pid].key} className="trv-gain">+{money(gains[pid].n)}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** The countdown: a disc that empties, and for the last three seconds swells while the screen's edges pulse. */
function TimerDisc({ secondsLeft, pct }: { secondsLeft: number | null; pct: number }) {
  if (secondsLeft === null) return <div className="trv-disc-space" />;
  const n = Math.ceil(secondsLeft);
  const final = n <= 3;
  return (
    <div className={`trv-disc${final ? ' final' : ''}`} style={{ '--left': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties} role="timer">
      <span key={final ? n : 'n'}>{n}</span>
    </div>
  );
}

/** The red edges of the last three seconds. Outside anything animated: a transform would trap it. */
const FinalEdge = ({ secondsLeft }: { secondsLeft: number | null }) =>
  secondsLeft !== null && secondsLeft > 0 && secondsLeft <= 3 ? <div className="trv-edge" aria-hidden /> : null;

/** Smaller type for longer words, so a paragraph of a question still fits with its choices. */
const qSize = (text?: string) => { const n = text?.length ?? 0; return n <= 60 ? 'xl' : n <= 110 ? 'l' : n <= 170 ? 'm' : n <= 280 ? 's' : 'xs'; };
const choiceSize = (choices: string[]) => { const n = Math.max(0, ...choices.map((c) => c.length)); return n <= 22 ? 'l' : n <= 45 ? 'm' : 's'; };

/** A face on the choice it picked. */
const PickFace = ({ p, ghost }: { p: any; ghost?: boolean }) => (
  <span className={`trv-face small${ghost ? ' ghost' : ''}`} title={p?.name} style={{ '--soul': p?.avatarColor } as CSSProperties}>{faceOf(p)}</span>
);

function QuestionHead({ h, children }: { h: any; children?: ReactNode }) {
  return (
    <header className="trv-head">
      <div className="trv-head-side">
        <div className="trv-pips" aria-label={`Question ${h.round} of ${h.totalRounds}`}>
          {Array.from({ length: h.totalRounds || 0 }, (_, i) => <i key={i} className={i < h.round - 1 ? 'done' : i === h.round - 1 ? 'now' : ''} />)}
        </div>
        {h.category && <div className="trv-category">{h.category}</div>}
      </div>
      <div className="trv-stake">{money(h.stake ?? 500)} question</div>
      <div className="trv-head-side right">{children}</div>
    </header>
  );
}

function Question({ h, secondsLeft, pct }: { h: any; secondsLeft: number | null; pct: number }) {
  const choices: string[] = h.choices || [];
  return (
    <div className="trv-stage phase-enter">
      <QuestionHead h={h}><TimerDisc secondsLeft={secondsLeft} pct={pct} /></QuestionHead>
      <div className={`trv-q ${qSize(h.question)}`}>{h.question}</div>
      <div className={`trv-choices ${choiceSize(choices)}`}>
        {choices.map((c, i) => <div key={i} className="trv-choice"><b>{LETTERS[i]}</b><span>{c}</span></div>)}
      </div>
      <div className="trv-foot">{h.flavor && <div className="trv-flavor">“{h.flavor}”</div>}</div>
    </div>
  );
}

/**
 * A question's results, in beats (lib/party/reveal-timelines.ts): who picked what lands choice
 * by choice, the right answer lights up, the money, then who's off to the Crypt. The strip
 * waits for the money.
 */
function QuestionReveal({ state, h }: { state: any; h: any }) {
  const choices: string[] = h.choices || [];
  const { timeline, beats } = triviaReveal(choices.length);
  const key = `trivia-q-${h.round}`;
  const step = useRevealStep(key, timeline);
  useHoldScores(key, timeline[beats.money]);
  const answers: Record<string, number> = h.playerAnswers || {};
  const order = seatedIds(state);
  const pickers = (idx: number) => order.filter((pid) => answers[pid] === idx);
  useBeatSfx(key, step, {
    ...Object.fromEntries(beats.picks.map((b, i) => [b, pickers(i).length ? 'pop' as const : undefined])),
    [beats.correct]: 'ding',
    [beats.money]: pickers(h.correctAnswer).length ? 'cheer' : undefined,
    [beats.floor]: h.killingFloorPlayers?.length ? 'buzzer' : undefined,
  });
  const lit = step >= beats.correct;
  const earners = order.filter((pid) => h.earned?.[pid]);
  const floor: string[] = h.killingFloorPlayers || [];
  const candles: Record<string, number> = h.candles || {};

  return (
    <div className="trv-stage">
      <QuestionHead h={h} />
      <div className={`trv-q told ${qSize(h.question)}`}>{h.question}</div>
      <div className={`trv-choices ${choiceSize(choices)}${h.explanation ? ' tight' : ''}`}>
        {choices.map((c, idx) => (
          <div key={idx} className={`trv-choice trivia-choice-reveal ${lit ? (idx === h.correctAnswer ? 'correct' : 'incorrect') : ''}`}>
            <b>{LETTERS[idx]}</b>
            <span>{c}</span>
            <Reveal step={step} at={beats.picks[idx]} effect="land" inline className="trivia-choice-faces">
              {pickers(idx).map((pid) => <PickFace key={pid} p={state.players[pid]} ghost={candles[pid] !== undefined} />)}
            </Reveal>
          </div>
        ))}
      </div>
      {h.explanation && <Reveal step={step} at={beats.correct} effect="fade" className={`trv-explain${h.explanation.length > 320 ? ' long' : ''}`}>{h.explanation}</Reveal>}
      <div className="trv-foot results">
        <Reveal step={step} at={beats.money} effect="pop" className="trv-paid">
          {earners.length > 0
            ? earners.map((pid) => (
              <span key={pid} className={`trv-pay${candles[pid] !== undefined ? ' ghost' : ''}`}>
                {faceOf(state.players[pid])} +{money(h.earned[pid])}
                {h.revived?.includes(pid) ? <em>alive again!</em> : candles[pid] !== undefined && <Candles lit={candles[pid]} />}
              </span>
            ))
            : <span className="trv-nobody">Nobody got it</span>}
        </Reveal>
        {floor.length > 0 && (
          <Reveal step={step} at={beats.floor} effect="slam" className="trivia-floor-row">
            <span className="trv-down">Down to the Crypt</span>
            {floor.map((pid) => <span key={pid} className="trv-doomed">{faceOf(state.players[pid])} {nameOf(state, pid)}</span>)}
          </Reveal>
        )}
      </div>
    </div>
  );
}

// ─── The Crypt ─────────────────────────────────────────────────────────────────

/** The room itself: stone walls, an arch, two torches and drifting fog, behind everything. */
const CryptRoom = ({ calm }: { calm?: boolean }) => (
  <div className={`cry-room${calm ? ' calm' : ''}`} aria-hidden>
    <div className="cry-arch" />
    <div className="cry-torch left"><i /></div>
    <div className="cry-torch right"><i /></div>
    <div className="cry-fog" />
  </div>
);

type SoulState = { tone?: 'safe' | 'dead' | 'hot' | 'done'; badge?: ReactNode; ghost?: boolean };

/** Whoever is down there, large and centre stage, with the faces of those who called their fate. */
function AtRisk({ state, h, look }: { state: any; h: any; look: (pid: string) => SoulState }) {
  const floor: string[] = h.killingFloorPlayers || [];
  const calls = Object.entries((h.calls || h.callResults || {}) as Record<string, { target: string; lives: boolean; right?: boolean }>);
  const watchers = seatedIds(state).length > floor.length;
  const callers = (pid: string, lives: boolean) => calls.filter(([by, c]) => c.target === pid && c.lives === lives && state.players[by] && !state.players[by].left);
  const size = floor.length <= 3 ? 'big' : floor.length <= 5 ? 'mid' : 'many';
  return (
    <div className={`cry-row ${size}`}>
      {floor.map((pid) => {
        const p = state.players[pid];
        const { tone, badge, ghost } = look(pid);
        return (
          <div key={pid} className={`cry-soul ${tone || ''}`} style={{ '--soul': p?.avatarColor } as CSSProperties}>
            <div className={`trv-face${ghost ? ' ghost kf-dies' : ''}`}>{ghost ? '👻' : faceOf(p)}</div>
            <div className="cry-name">{p?.name}</div>
            <div className="cry-badge">{badge}</div>
            {watchers && (
              <div className="cry-calls">
                {([[true, '🕯️'], [false, '⚰️']] as const).map(([lives, icon]) => {
                  const by = callers(pid, lives);
                  return by.length > 0 && (
                    <span key={icon} className={`cry-call ${lives ? 'lives' : 'dies'}`} aria-label={`${by.map(([b]) => nameOf(state, b)).join(', ')}: ${lives ? 'makes it out' : 'doesn’t make it'}`}>
                      <em>{icon}</em>
                      {by.map(([b, c]) => <PickFace key={`${b}-${c.lives}`} p={state.players[b]} ghost={h.playerStatuses?.[b] === 'ghost'} />)}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const pctText = (risk: number) => `${Math.round(risk * 100)}%`;

/** A ring that empties until the next scoop or knock. */
function TickRing({ h, pausedAt, children, className }: { h: any; pausedAt?: number; children: ReactNode; className: string }) {
  return (
    <div className={`cry-tick ${className}`}>
      {children}
      <div className="cry-tick-track"><i key={h.tickAt} style={{ animationDuration: `${h.tickMs}ms`, animationPlayState: pausedAt ? 'paused' : undefined }} /></div>
    </div>
  );
}

/** What each mini-game puts under the players. */
function CryptProp({ state, h, gate }: { state: any; h: any; gate: 'wait' | 'bat' | 'drop' }) {
  const pausedAt = state.paused?.at;
  switch (h.miniGame) {
    case 'spin': {
      const g = h.grave || {};
      return (
        <TickRing h={h} pausedAt={pausedAt} className="grave">
          <div className="cry-pit">
            <div className="cry-gold" key={g.scoop}>{money(g.gold)}<small>each, so far</small></div>
          </div>
          <div className="cry-odds">
            <div className="cry-odds-big">{pctText(g.risk ?? 0)}</div>
            <div>chance the next scoop <b>wakes the dead</b>.<br />If it doesn’t: {money(g.nextGold)}</div>
          </div>
        </TickRing>
      );
    }
    case 'hotpotato': {
      const c = h.coffin || {};
      return (
        <TickRing h={h} pausedAt={pausedAt} className="coffin">
          <div className="cry-coffin" key={c.knock}><span>⚰️</span></div>
          <div className="cry-odds">
            <div className="cry-odds-big">{pctText(c.risk ?? 0)}</div>
            <div>
              chance it opens on <b>{nameOf(state, h.hotPotatoHolder)}</b> at the next knock.
              <br />{c.risk >= 1 ? 'Last knock. It WILL open.' : c.shoved ? 'Shoved! It’s stuck with them until the knock.' : `If it stays shut: +${money(c.cash)}`}
            </div>
          </div>
        </TickRing>
      );
    }
    case 'math':
      return (
        <div className="cry-lock">
          <div className="cry-lock-target"><small>add up to</small>{h.lock?.target}</div>
          {h.lock?.numbers?.map((n: number, i: number) => <div key={i} className="cry-skull"><span>💀</span><b>{n}</b></div>)}
        </div>
      );
    case 'password':
      return (
        <div className="cry-doors-wrap">
          <Doors doors={h.doorRow || []} />
          <ul className="cry-clues">{(h.clues || []).map((c: string) => <li key={c}>{c}</li>)}</ul>
        </div>
      );
    case 'memory':
      return (
        <div className="cry-seance">
          <div className="cry-tiles">
            {h.seanceStage === 'ask'
              ? Array.from({ length: h.tiles || 6 }, (_, i) => <div key={i} className="cry-tile hidden">?</div>)
              : h.grid?.map((sym: string, i: number) => <div key={i} className="cry-tile">{sym}</div>)}
          </div>
          <div className="cry-ask">{h.seanceStage === 'ask' ? <>Where was <span>{h.seanceTarget}</span>?</> : 'Remember them…'}</div>
        </div>
      );
    case 'scramble':
      return <Tombstone letters={h.scrambled || ''} />;
    case 'reaction':
      return (
        <div className={`cry-gate ${gate}`}>
          <div className="cry-gate-bars" />
          <div className="cry-gate-word">{gate === 'drop' ? 'DROP!' : gate === 'bat' ? '🦇' : 'Wait…'}</div>
        </div>
      );
    case 'auction':
      return (
        <div className="cry-ferry">
          <div className="cry-boat">🛶<i>🏮</i></div>
          <div className="cry-odds">{h.solo ? <>How much is your life worth?</> : <>Fares of up to <b>{money(h.fareCap)}</b>.<br />Sealed until everyone has paid.</>}</div>
        </div>
      );
    default:
      return null;
  }
}

function Doors({ doors, exit, picks }: { doors: { n: number; sign: string; torch: boolean }[]; exit?: number; picks?: (n: number) => ReactNode }) {
  return (
    <div className="cry-doors">
      {doors.map((d) => (
        <div key={d.n} className={`cry-door${exit === undefined ? '' : d.n === exit ? ' exit' : ' wall'}`}>
          <div className={`cry-door-torch${d.torch ? ' lit' : ''}`}>{d.torch ? '🔥' : ''}</div>
          <div className="cry-door-leaf"><b>{d.n}</b><span>{d.sign}</span></div>
          {picks && <div className="cry-door-picks">{picks(d.n)}</div>}
        </div>
      ))}
    </div>
  );
}

const Tombstone = ({ letters, solved }: { letters: string; solved?: boolean }) => (
  <div className={`cry-tomb${solved ? ' solved' : ''}`}>
    <small>Here lies</small>
    <div>{[...letters].map((l, i) => <span key={i}>{l}</span>)}</div>
  </div>
);

function Crypt({ state, h, secondsLeft, pct }: { state: any; h: any; secondsLeft: number | null; pct: number }) {
  const gate = useGate(h, state.paused?.at);
  // The sound of each scoop and knock, and of the drop.
  const tick = h.grave ? `s${h.grave.scoop}` : h.coffin ? `k${h.coffin.knock}` : gate;
  const heard = useRef(tick);
  useEffect(() => {
    if (heard.current === tick) return;
    heard.current = tick;
    partyAudio.sfx(tick === 'bat' ? 'whoosh' : tick.startsWith('s') ? 'pop' : tick === 'wait' ? 'pop' : 'slam');
  }, [tick]);

  const look = (pid: string): SoulState => {
    if (h.miniGame === 'spin') {
      const out = h.grave?.out?.[pid];
      return out === undefined ? { badge: 'digging…', tone: 'hot' } : { tone: 'done', badge: `out with ${money(out)}` };
    }
    if (h.miniGame === 'hotpotato') {
      const paid = h.coffin?.paid;
      if (h.hotPotatoHolder === pid) return { tone: 'hot', badge: <>⚰️ has it</> };
      return { badge: paid?.pid === pid ? `kept their nerve: +${money(paid.cash)}` : null };
    }
    if (!state.done?.[pid] || (h.miniGame === 'memory' && h.seanceStage !== 'ask')) return {};
    return { tone: 'done', badge: h.miniGame === 'math' ? 'unlocked!' : h.miniGame === 'scramble' ? 'solved!' : h.miniGame === 'auction' ? 'paid' : h.miniGame === 'reaction' ? 'jumped' : 'chosen' };
  };

  return (
    <div className="trv-stage cry-stage phase-enter">
      <header className="cry-head">
        <div className="trv-head-side"><div className="cry-place">The Crypt</div></div>
        <div className="cry-title">
          <div className="host-phase-title">{h.miniGameName}</div>
          <div className="cry-how">{h.miniGameSubtitle}</div>
        </div>
        <div className="trv-head-side right"><TimerDisc secondsLeft={secondsLeft} pct={pct} /></div>
      </header>
      <AtRisk state={state} h={h} look={look} />
      <CryptProp state={state} h={h} gate={gate} />
    </div>
  );
}

/** The answer to whatever they were playing. The coffin's is the death itself, so it waits for that beat. */
function CryptAnswer({ state, h, deathTold }: { state: any; h: any; deathTold: boolean }) {
  switch (h.miniGame) {
    case 'spin':
      return <div className="cry-answer">{h.answer?.woke ? <>The dead woke at scoop <b>{(h.answer.scoop ?? 0) + 1}</b></> : <>The dead slept through it</>}</div>;
    case 'math':
      return <div className="cry-answer">{(h.answer?.solution || []).map((i: number) => h.answer.numbers[i]).join(' + ')} = <b>{h.answer?.target}</b></div>;
    case 'password':
      return (
        <Doors doors={h.doorRow || []} exit={h.answer}
          picks={(n) => (h.killingFloorPlayers || []).filter((pid: string) => h.doors?.[pid] === n).map((pid: string) => <PickFace key={pid} p={state.players[pid]} />)} />
      );
    case 'memory':
      return (
        <div className="cry-tiles told">
          {(h.answer?.grid || []).map((sym: string, i: number) => <div key={i} className={`cry-tile${i === h.answer.targetIndex ? ' target' : ' dim'}`}>{sym}</div>)}
        </div>
      );
    case 'hotpotato':
      return <div className="cry-answer">{!h.answer ? 'The coffin went with them' : deathTold ? <>⚰️ It opened on <b>{nameOf(state, h.answer)}</b></> : '⚰️ The lid creaks open…'}</div>;
    case 'scramble':
      return <Tombstone letters={h.answer || ''} solved />;
    case 'auction':
      return h.solo ? <div className="cry-answer">The ferryman wanted <b>{money(h.reserve ?? 0)}</b></div> : null;
    default:
      return null;
  }
}

/**
 * The Crypt's results, in beats: the answer, the survivors, then each death landing on its own
 * beat, then whoever called it, then the last one breathing. The strip waits until the end.
 */
function CryptReveal({ state, h }: { state: any; h: any }) {
  const survived: string[] = h.survived || [];
  const dead: string[] = h.dead || [];
  const { timeline, beats } = killingFloorReveal(survived.length, dead.length, h.revealExtras);
  const key = `trivia-kf-${h.round ?? ''}-${(h.killingFloorPlayers || []).join(',')}`;
  const step = useRevealStep(key, timeline);
  useHoldScores(key, timeline[timeline.length - 1]);
  const calls = Object.entries((h.callResults || {}) as Record<string, { target: string; lives: boolean; right: boolean; cash: number; revived: boolean }>)
    .filter(([pid]) => state.players[pid]);
  const right = calls.filter(([, c]) => c.right);
  useBeatSfx(key, step, {
    ...Object.fromEntries(beats.saved.map((b) => [b, 'ding' as const])),
    ...Object.fromEntries(beats.dead.map((b) => [b, 'slam' as const])),
    [beats.verdict]: dead.length ? 'boo' : 'cheer',
    ...(beats.calls === null ? {} : { [beats.calls]: right.some(([, c]) => c.revived) ? 'fanfare' as const : right.length ? 'cheer' as const : 'boo' as const }),
  });
  const beatOf = (pid: string) => (survived.includes(pid) ? beats.saved[survived.indexOf(pid)] : beats.dead[dead.indexOf(pid)]);
  const done = step >= beats.verdict;
  const detail = (pid: string) => {
    const a = h.answer?.[pid];
    if (h.miniGame === 'auction') return `paid ${money(a ?? 0)}`;
    if (h.miniGame === 'reaction') return a === 'early' ? 'too early!' : typeof a === 'number' ? `${(a / 1000).toFixed(2)} s` : 'never moved';
    if (h.miniGame === 'spin') { const g = h.answer?.out?.[pid]; return g === undefined ? 'still digging' : `out with ${money(g)}`; }
    if (h.miniGame === 'password') return h.doors?.[pid] ? `door ${h.doors[pid]}` : 'no door';
    return null;
  };
  const look = (pid: string): SoulState => {
    if (step < beatOf(pid)) return { badge: <span className="kf-pending">…</span> };
    const isDead = dead.includes(pid);
    return { tone: isDead ? 'dead' : 'safe', ghost: isDead, badge: <><span className={isDead ? 'reveal-slam' : 'reveal-pop'}>{isDead ? 'SLAIN' : 'SURVIVED'}</span>{detail(pid) && <small>{detail(pid)}</small>}</> };
  };

  return (
    <div className="trv-stage cry-stage results">
      <header className="cry-head">
        <div className="cry-title wide">
          <div className="host-phase-title">{!done ? `${h.miniGameName || 'The Crypt'}: who lives?` : dead.length > 0 ? 'The Crypt keeps what it’s given' : 'Everyone got out. This time.'}</div>
          <Reveal step={step} at={beats.verdict} effect="fade" className="cry-how">“{h.flavor}”</Reveal>
        </div>
      </header>
      <AtRisk state={state} h={h} look={look} />
      <CryptAnswer state={state} h={h} deathTold={step >= (beats.dead[0] ?? beats.verdict)} />
      <div className="cry-after">
        {beats.calls !== null && (
          <Reveal step={step} at={beats.calls} effect="pop" className="cry-called">
            {right.length === 0 ? <span className="trv-nobody">Nobody called it</span> : <span className="cry-called-title">Called it</span>}
            {right.map(([pid, c]) => (
              <span key={pid} className={`trv-pay${h.playerStatuses?.[pid] === 'ghost' || c.revived ? ' ghost' : ''}`}>
                {faceOf(state.players[pid])} +{money(c.cash)}
                {c.revived ? <em>alive again!</em> : h.playerStatuses?.[pid] === 'ghost' && <Candles lit={h.ghostStreaks?.[pid] ?? 0} />}
              </span>
            ))}
          </Reveal>
        )}
        {beats.last !== null && (
          <Reveal step={step} at={beats.last} effect="slam" className="cry-last">
            {h.lastBreathing
              ? <><span className="trv-face" style={{ '--soul': state.players[h.lastBreathing]?.avatarColor } as CSSProperties}>{faceOf(state.players[h.lastBreathing])}</span><span><b>{nameOf(state, h.lastBreathing)}</b> is the last one breathing</span></>
              : <span>Nobody is breathing. The ghosts have the place to themselves.</span>}
          </Reveal>
        )}
      </div>
    </div>
  );
}

// ─── The Final Escape ──────────────────────────────────────────────────────────

/** Everyone's climb: a stair per step, and the door at the end with moonlight behind it. */
function EscapeStairs({ state, h }: { state: any; h: any }) {
  const racers: string[] = h.escapeRacers || [];
  const needed = h.escapeStepsNeeded ?? 5;
  const moves = state.phase === 'ESCAPE_RESULTS' ? h.escapeMoves || {} : {};
  return (
    <div className="esc-climb">
      <div className="esc-moon" aria-hidden><span>🚪</span></div>
      <div className="esc-lanes">
        {racers.map((pid) => {
          const p = state.players?.[pid];
          const progress = h.escapeProgress?.[pid] ?? 0;
          const status = h.playerStatuses?.[pid];
          const move = moves[pid];
          const winner = h.winnerId === pid;
          const said = !move ? null : move.delta > 0 ? `+${move.delta}` : move.delta < 0 ? `−${-move.delta}` : move.answered ? '✗' : '…';
          return (
            <div key={pid} className={`esc-lane${winner ? ' winner' : ''}`} style={{ '--soul': p?.avatarColor, '--at': progress / needed } as CSSProperties}>
              <div className="esc-name">{winner ? '👑 ' : ''}{p?.name}</div>
              <div className="esc-track">
                {Array.from({ length: needed }, (_, i) => <i key={i} className={i < progress ? 'done' : ''} />)}
                <div className="esc-runner"><span className={`trv-face${status === 'ghost' ? ' ghost' : ''}`}>{faceOf(p)}</span></div>
              </div>
              <div className={`esc-move${move ? (move.delta > 0 ? ' up' : move.delta < 0 ? ' down' : '') : ''}`}>{said ?? `${needed - progress} to go`}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Escape({ state, h, secondsLeft, pct }: { state: any; h: any; secondsLeft: number | null; pct: number }) {
  const told = state.phase === 'ESCAPE_RESULTS';
  const choices: string[] = h.choices || [];
  return (
    <div className="trv-stage esc-stage phase-enter">
      <header className="cry-head">
        <div className="trv-head-side"><div className="cry-place">{h.winnerId ? 'The end' : `Question ${h.escapeNumber ?? 1}`}</div>{h.category && !told && <div className="trv-category">{h.category}</div>}</div>
        <div className="cry-title">
          <div className="host-phase-title">{h.winnerId ? `${h.winnerName} is out!` : 'The Final Escape'}</div>
          <div className="cry-how">{h.winnerId ? `First out of the Crypt wins, and ${money(h.winBonus ?? 1000)} with it` : 'Every right answer is a step closer. First out of the door wins.'}</div>
        </div>
        <div className="trv-head-side right">{!told && <TimerDisc secondsLeft={secondsLeft} pct={pct} />}</div>
      </header>
      <div className="esc-body">
        <div className="esc-q">
          {h.question && <div className={`trv-q ${qSize(h.question)}`}>{h.question}</div>}
          <div className={`trv-choices one ${choiceSize(choices)}`}>
            {choices.map((c, i) => (
              <div key={i} className={`trv-choice ${told ? (i === h.correctAnswer ? 'correct' : 'incorrect') : ''}`}><b>{LETTERS[i]}</b><span>{c}</span></div>
            ))}
          </div>
        </div>
        <EscapeStairs state={state} h={h} />
      </div>
    </div>
  );
}

export function TriviaDeathHost({ state, secondsLeft, pct }: { state: any; secondsLeft: number | null; pct: number }) {
  const h = state.hostData || {};
  const down = state.phase === 'KILLING_FLOOR' || state.phase === 'KILLING_FLOOR_RESULTS';
  const escaping = state.phase === 'FINAL_ESCAPE' || state.phase === 'ESCAPE_RESULTS';
  const playing = down || escaping || state.phase === 'QUESTION' || state.phase === 'QUESTION_RESULTS';
  // A mini-game's clock starts after the title card: until then it reads more than its length.
  const left = secondsLeft === null ? null : Math.min(secondsLeft, h.timerDuration ?? secondsLeft);
  const timed = state.phase === 'QUESTION' || state.phase === 'KILLING_FLOOR' || state.phase === 'FINAL_ESCAPE';
  if (!playing) return null;

  return (
    <>
      {(down || escaping) && <CryptRoom calm={escaping} />}
      {timed && <FinalEdge secondsLeft={left} />}
      {state.phase === 'QUESTION' && <Question key={h.question} h={h} secondsLeft={left} pct={pct} />}
      {state.phase === 'QUESTION_RESULTS' && <QuestionReveal state={state} h={h} />}
      {state.phase === 'KILLING_FLOOR' && <Crypt state={state} h={h} secondsLeft={left} pct={pct} />}
      {state.phase === 'KILLING_FLOOR_RESULTS' && <CryptReveal state={state} h={h} />}
      {escaping && <Escape state={state} h={h} secondsLeft={left} pct={pct} />}
      {h.playerStatuses && <SoulStrip state={state} h={h} />}
    </>
  );
}
