'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Candles, faceOf, LETTERS, money, nameOf, useGate, useNow, usePassed } from './triviaShared';

// Trivia Death's phone screens: the answers, the Crypt's eight mini-games for whoever is down
// there, the calls for everyone who isn't, and the Final Escape. The TV's are in
// TriviaDeathViews.tsx, the game in lib/party/games/trivia-death.ts.

type Send = (action: any) => Promise<boolean>;
type Screen = { state: any; pd: any; hd: any; paused: boolean; sendAction: Send };

const DOOM_CASH = 300;
const LIVES_CASH = 150;
const pctText = (risk: number) => `${Math.round((risk ?? 0) * 100)}%`;

/** Send once: the screen locks straight away, and unlocks if it didn't go through. */
function useSendOnce(sendAction: Send, already: boolean) {
  const [sent, setSent] = useState(false);
  const send = async (action: any) => {
    setSent(true);
    if (!(await sendAction(action))) setSent(false);
  };
  return { sent: sent || already, send };
}

/** A new question, stage or mini-game starts its screen from scratch. */
const screenKey = (state: any, pd: any) => [state?.phase, pd?.phase, pd?.question, pd?.miniGame, pd?.seanceStage, state?.publicData?.round].join('|');

export function TriviaDeathPhone({ state, pd, hd, paused, sendAction }: Screen) {
  const p = { state, pd, hd: hd || {}, paused, sendAction };
  const key = screenKey(state, pd);
  const locked = { inert: paused, className: `trp${paused ? ' party-locked' : ''}${pd?.status === 'ghost' ? ' ghostly' : ''}` };
  switch (pd?.phase) {
    case 'QUESTION':
    case 'FINAL_ESCAPE':
      return <div {...locked}><Answering key={key} {...p} /></div>;
    case 'QUESTION_RESULTS':
      return <Answered {...p} />;
    case 'KILLING_FLOOR':
      return <div {...locked} className={`${locked.className} down`}>{pd.isOnFloor ? <DownThere key={key} {...p} /> : <CallFates key={`calls-${hd?.round}`} {...p} />}</div>;
    case 'KILLING_FLOOR_RESULTS':
      return <CryptResults {...p} />;
    case 'ESCAPE_RESULTS':
      return <EscapeResults pd={pd} />;
    case 'ESCAPED':
      return (
        <div className="player-waiting">
          <div className="trp-big">🚪👑</div>
          <div className="player-waiting-title trp-gold">You escaped!</div>
          <div className="player-waiting-sub">First out of the Crypt. You win{pd.bonus ? ` (+${money(pd.bonus)})` : ''}!</div>
        </div>
      );
    default:
      return null;
  }
}

/** Steps to the door. */
const Steps = ({ pd }: { pd: any }) => (
  <div className="trp-steps" aria-label={`${pd.escapeProgress || 0} of ${pd.escapeStepsNeeded} steps`}>
    {Array.from({ length: pd.escapeStepsNeeded || 5 }, (_, i) => <i key={i} className={i < (pd.escapeProgress || 0) ? 'done' : ''} />)}
    <span>🚪</span>
  </div>
);

/** A study question can be a whole paragraph: smaller type keeps its answers on the screen with it. */
const WORDY = 170;

function Answering({ state, pd, sendAction }: Screen) {
  const escaping = pd.phase === 'FINAL_ESCAPE';
  const ghost = pd.status === 'ghost';
  const { sent, send } = useSendOnce(sendAction, pd.voted === true);
  const [picked, setPicked] = useState<number | null>(null);
  const [double, setDouble] = useState(false);
  const mine = picked ?? pd.myPick ?? null;
  const wordy = (pd.question?.length ?? 0) > WORDY ? ' wordy' : '';

  return (
    <>
      {escaping ? <Steps pd={pd} />
        : ghost ? <div className="trp-status">👻 Your candles <Candles lit={pd.ghostStreak || 0} /></div>
        : <div className="trp-status alive">Alive · {money(pd.stake)} question</div>}
      {pd.category && <div className="trp-category">{pd.category}</div>}
      <div className={`player-prompt-text trp-question${wordy}`}>{pd.question}</div>
      {sent ? (
        <PhoneWaiting
          title="Answer locked ✓"
          detail={mine !== null && pd.choices?.[mine] !== undefined ? <>{LETTERS[mine]}. {pd.choices[mine]}{double ? ' · double down!' : ''}</> : undefined}
          waitingOn={state.waitingOn}
          players={state.players}
          meId={state.me?.id}
          tip={escaping ? 'Right answers move you a step closer to the door.' : ghost ? 'Three candles bring you back to life.' : 'Wrong answers go down to the Crypt…'}
        />
      ) : (
        <>
          {escaping && pd.allowDoubleDown && (
            <button type="button" className="trp-double" aria-pressed={double} onClick={() => setDouble(!double)}>
              <b>{double ? '🔥 Doubling down' : 'Double down?'}</b> Right: 2 steps on. Wrong: 2 back.
            </button>
          )}
          <div className={`trp-choices${wordy}`}>
            {pd.choices?.map((c: string, idx: number) => (
              <button key={idx} type="button" className="trp-choice" onClick={() => {
                setPicked(idx);
                send({ type: escaping ? 'SUBMIT_ESCAPE_ANSWER' : 'SUBMIT_TRIVIA_ANSWER', answer: idx, doubleDown: double });
              }}>
                <b>{LETTERS[idx]}</b> <span>{c}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {pd.flavor && !sent && <div className="player-flavor-msg">{pd.flavor}</div>}
    </>
  );
}

function Answered({ state, pd, hd }: Screen) {
  const ghost = pd.status === 'ghost';
  return (
    <PhoneRevealGate revealKey={`trivia-q-${hd.round}`} revealMs={hd.revealMs} tip="Watch who picked what…">
      <div className="trp">
        <div className={`trp-outcome ${pd.correct ? 'good' : 'bad'}`}>
          {pd.message}
          {ghost && !pd.revived && <Candles lit={pd.candles ?? 0} />}
        </div>
        {hd.question && <div className="player-prompt-text trp-question small">{hd.question}</div>}
        <div className="trp-told">
          {hd.choices?.map((c: string, idx: number) => (
            <div key={idx} className={idx === hd.correctAnswer ? 'right' : idx === pd.yourAnswer ? 'mine' : ''}>{LETTERS[idx]}. {c} {idx === hd.correctAnswer ? '✓' : idx === pd.yourAnswer ? '✗' : ''}</div>
          ))}
        </div>
        {pd.explanation && <div className="trp-explain">{pd.explanation}</div>}
        {hd.killingFloorPlayers?.length > 0 && (
          <div className="trp-floor">💀 Down to the Crypt: {hd.killingFloorPlayers.map((pid: string) => nameOf(state, pid)).join(', ')}</div>
        )}
      </div>
    </PhoneRevealGate>
  );
}

// ─── Not down there: call who makes it out ─────────────────────────────────────

function CallFates({ state, pd, hd, sendAction }: Screen) {
  const me = state.me?.id;
  const ghost = pd.status === 'ghost';
  const floor: string[] = hd.killingFloorPlayers || [];
  const call = hd.calls?.[me] as { target: string; lives: boolean } | undefined;
  // What was just tapped shows straight away; the server's copy takes over when it arrives.
  const [tapped, setTapped] = useState<{ target: string; lives: boolean } | null>(null);
  useEffect(() => { setTapped(null); }, [call?.target, call?.lives]);
  const chosen = tapped ?? call;
  const closed = usePassed(hd.callsCloseAt, state.paused?.at);
  const make = async (target: string, lives: boolean) => {
    if (chosen?.target === target && chosen.lives === lives) return;
    setTapped({ target, lives });
    if (!(await sendAction({ type: 'SUBMIT_FATE_CALL', target, lives }))) setTapped(null);
  };

  if (closed) {
    return (
      <PhoneWaiting
        title={call ? 'Your call is in' : ghost ? 'Watch from the walls 👻' : 'You’re safe 😌'}
        detail={call
          ? <>{call.lives ? '🕯️' : '⚰️'} {nameOf(state, call.target)} {call.lives ? 'makes it out' : 'doesn’t make it'} · {money(call.lives ? LIVES_CASH : DOOM_CASH)}{ghost ? ' and a candle' : ''} if you’re right</>
          : <>{hd.miniGameName}: {floor.map((pid) => nameOf(state, pid)).join(', ')}</>}
        tip={call ? 'Cheer. Or don’t.' : 'Too late to call this one. Be quicker next time.'}
      />
    );
  }
  return (
    <>
      <div className="trp-title">{ghost ? 'Who will you haunt?' : 'You’re safe. Are they?'}</div>
      <div className="trp-how">
        <b>{hd.miniGameName}:</b> call one fate, quickly.{' '}
        {ghost ? <>A right call lights a candle. <Candles lit={pd.candles || 0} /></> : 'A right call pays.'}
      </div>
      <div className="trp-fates">
        {floor.map((pid) => {
          const p = state.players[pid];
          const shut = (hd.settled || []).some((x: string) => x === pid || x === call?.target);
          const is = (lives: boolean) => chosen?.target === pid && chosen.lives === lives;
          return (
            <div key={pid} className={`trp-fate${chosen?.target === pid ? ' on' : ''}`} style={{ '--soul': p?.avatarColor } as CSSProperties}>
              <span className="trp-fate-who"><span className="trv-face">{faceOf(p)}</span>{p?.name}</span>
              <button type="button" className="dies" disabled={shut} aria-pressed={is(false)} aria-label={`${p?.name} doesn’t make it`} onClick={() => make(pid, false)}>⚰️ Doomed<small>+{money(DOOM_CASH)}</small></button>
              <button type="button" className="lives" disabled={shut} aria-pressed={is(true)} aria-label={`${p?.name} makes it out`} onClick={() => make(pid, true)}>🕯️ Makes it<small>+{money(LIVES_CASH)}</small></button>
            </div>
          );
        })}
      </div>
      {chosen && <div className="trp-called" role="status">Called ✓ You can still change your mind.</div>}
    </>
  );
}

// ─── Down there ────────────────────────────────────────────────────────────────

/** Who's betting on you, and against you. */
function Whispers({ state, hd }: { state: any; hd: any }) {
  const me = state.me?.id;
  const about = Object.entries((hd.calls || {}) as Record<string, { target: string; lives: boolean }>).filter(([, c]) => c.target === me);
  const list = (lives: boolean) => about.filter(([, c]) => c.lives === lives).map(([pid]) => nameOf(state, pid)).join(', ');
  const [against, behind] = [list(false), list(true)];
  if (!against && !behind) return null;
  return (
    <div className="trp-whispers">
      {against && <div className="dies">👻 Haunting you: {against}</div>}
      {behind && <div className="lives">🕯️ Rooting for you: {behind}</div>}
    </div>
  );
}

function DownThere(props: Screen) {
  const { state, pd, hd, paused } = props;
  const now = useNow(true);
  const clock = paused && state?.paused?.at ? state.paused.at : now;
  const startsAt = pd.timerStart ?? 0;
  const ready = pd.miniGame === 'reaction' || (clock !== 0 && clock >= startsAt);
  const Game = GAMES[pd.miniGame];
  return (
    <>
      <div className="trp-title">{pd.miniGameName}</div>
      <div className="trp-how">{pd.how}</div>
      <Whispers state={state} hd={hd} />
      {ready
        ? Game && <Game {...props} />
        : <div className="trp-ready">{clock > 0 ? Math.max(1, Math.ceil((startsAt - clock) / 1000)) : '…'}</div>}
    </>
  );
}

const Done = ({ state, title, detail, tip }: { state: any; title: string; detail?: ReactNode; tip?: string }) => (
  <PhoneWaiting title={title} detail={detail} waitingOn={state.waitingOn} meId={undefined} tip={tip} />
);

const ANSWER = 'SUBMIT_KILLING_FLOOR_ANSWER';

function Grave({ state, hd, sendAction }: Screen) {
  const g = hd.grave || {};
  const mine = g.out?.[state.me?.id];
  const { sent, send } = useSendOnce(sendAction, mine !== undefined);
  if (mine !== undefined) return <Done state={state} title={`Out with ${money(mine)} 💰`} tip="Now hope the others wake something up." />;
  return (
    <div className="trp-grave">
      <div className="trp-gold-pile" key={g.scoop}>{money(g.gold)}</div>
      <div className="trp-risk"><b>{pctText(g.risk)}</b> chance the next scoop wakes the dead. If not, {money(g.nextGold)}.</div>
      <button type="button" className="trp-main" disabled={!g.canLeave || sent} onClick={() => send({ type: ANSWER })}>
        {g.canLeave ? <>CLIMB OUT<small>with {money(g.gold)}</small></> : <>Keep digging…<small>the way out opens next scoop</small></>}
      </button>
    </div>
  );
}

function Coffin({ state, pd, hd, sendAction }: Screen) {
  const c = hd.coffin || {};
  const holder = hd.hotPotatoHolder ?? pd.hotPotatoHolder;
  const me = state.me?.id;
  const others = (hd.killingFloorPlayers || []).filter((pid: string) => pid !== me);
  // One shove per time you hold it.
  const [shoving, setShoving] = useState<string | null>(null);
  useEffect(() => { setShoving(null); }, [holder, c.knock]);
  if (holder !== me) {
    return (
      <div className="trp-coffin away">
        <div className="trp-big">😰</div>
        <div className="player-waiting-title">{nameOf(state, holder)} has it</div>
        <div className="player-waiting-sub">Look friendly. They choose who gets it next.</div>
      </div>
    );
  }
  return (
    <div className="trp-coffin">
      <div className="trp-coffin-lid" key={c.knock}>⚰️</div>
      <div className="trp-risk"><b>{pctText(c.risk)}</b> {c.risk >= 1 ? 'It WILL open at this knock.' : <>chance it opens at the next knock. Hold on and stay alive: +{money(c.cash)}.</>}</div>
      {c.shoved ? (
        <div className="trp-stuck">It’s stuck with you until the knock. Hold your breath.</div>
      ) : (
        <>
          <div className="trp-shove-at">Keep it, or shove it at…</div>
          <div className="trp-shoves">
            {others.map((pid: string) => (
              <button key={pid} type="button" disabled={shoving !== null} style={{ '--soul': state.players[pid]?.avatarColor } as CSSProperties}
                onClick={async () => { setShoving(pid); if (!(await sendAction({ type: ANSWER, answer: pid }))) setShoving(null); }}>
                <span className="trv-face">{faceOf(state.players[pid])}</span>{nameOf(state, pid)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function SkullLock({ state, pd, hd, sendAction }: Screen) {
  const numbers: number[] = hd.lock?.numbers || [];
  const target: number = hd.lock?.target ?? 0;
  const [on, setOn] = useState<number[]>([]);
  const { sent, send } = useSendOnce(sendAction, pd.answered === true);
  const sum = on.reduce((n, i) => n + numbers[i], 0);
  if (sent) return <Done state={state} title="Click! It’s open 🔓" tip="You’re getting out of here." />;
  const tap = (i: number) => {
    const next = on.includes(i) ? on.filter((x) => x !== i) : [...on, i];
    setOn(next);
    // The right skulls open it by themselves: no button to hunt for.
    if (next.reduce((n, x) => n + numbers[x], 0) === target) send({ type: ANSWER, answer: next });
  };
  return (
    <>
      <div className="trp-lock-sum"><b className={sum > target ? 'over' : ''}>{sum}</b> of {target}</div>
      <div className="trp-skulls">
        {numbers.map((n, i) => (
          <button key={i} type="button" aria-pressed={on.includes(i)} aria-label={`Skull ${n}`} onClick={() => tap(i)}><span aria-hidden>💀</span>{n}</button>
        ))}
      </div>
    </>
  );
}

function FiveDoors({ state, pd, hd, sendAction }: Screen) {
  const { sent, send } = useSendOnce(sendAction, pd.answered === true);
  const [door, setDoor] = useState<number | null>(null);
  if (sent) return <Done state={state} title={door ? `Door ${door}. No going back 🚪` : 'Door chosen 🚪'} tip="Four of them are bricked up. Fingers crossed." />;
  return (
    <>
      <ul className="trp-clues">{(hd.clues || []).map((c: string) => <li key={c}>{c}</li>)}</ul>
      <div className="trp-doors">
        {(hd.doorRow || []).map((d: { n: number; sign: string; torch: boolean }) => (
          <button key={d.n} type="button" aria-label={`Door ${d.n}, ${d.sign}, ${d.torch ? 'with a torch' : 'no torch'}`} onClick={() => { setDoor(d.n); send({ type: ANSWER, answer: d.n }); }}>
            <i>{d.torch ? '🔥' : ''}</i><b>{d.n}</b><span>{d.sign}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Seance({ state, pd, hd, sendAction }: Screen) {
  const { sent, send } = useSendOnce(sendAction, pd.answered === true);
  if (pd.seanceStage !== 'ask') {
    return <div className="trp-tiles">{(hd.grid || pd.grid || []).map((sym: string, i: number) => <div key={i} className="trp-tile">{sym}</div>)}</div>;
  }
  if (sent) return <Done state={state} title="Locked in ✓" tip="The spirits will tell…" />;
  return (
    <>
      <div className="trp-ask">Where was {pd.seanceTarget}?</div>
      <div className="trp-tiles">
        {Array.from({ length: pd.tiles || 6 }, (_, i) => (
          <button key={i} type="button" className="trp-tile" onClick={() => send({ type: ANSWER, answer: i })} aria-label={`Tile ${i + 1}`}>?</button>
        ))}
      </div>
    </>
  );
}

function Epitaph({ state, pd, hd, sendAction }: Screen) {
  const letters: string[] = [...(hd.scrambled || '')];
  const [order, setOrder] = useState<number[]>([]);
  const [wrong, setWrong] = useState(false);
  // Not the word: the letters fall back off the stone.
  useEffect(() => {
    if (!pd.misses) return;
    setOrder([]);
    setWrong(true);
    const t = setTimeout(() => setWrong(false), 900);
    return () => clearTimeout(t);
  }, [pd.misses]);
  if (pd.answered) return <Done state={state} title="Carved in stone 🪦" tip="Not your name on it. Not today." />;
  const place = async (i: number) => {
    const next = [...order, i];
    setOrder(next);
    if (next.length === letters.length && !(await sendAction({ type: ANSWER, answer: next.map((x) => letters[x]).join('') }))) setOrder([]);
  };
  return (
    <>
      <div className={`trp-slots${wrong ? ' wrong' : ''}`} aria-live="polite">
        {letters.map((_, i) => (
          <button key={i} type="button" disabled={order[i] === undefined} aria-label={order[i] === undefined ? 'empty' : `Take back ${letters[order[i]]}`} onClick={() => setOrder(order.filter((__, x) => x !== i))}>
            {order[i] === undefined ? '' : letters[order[i]]}
          </button>
        ))}
      </div>
      <div className="trp-letters">
        {letters.map((l, i) => <button key={i} type="button" disabled={order.includes(i)} onClick={() => place(i)}>{l}</button>)}
      </div>
      <div className="player-waiting-sub">{wrong ? 'That’s not it. Try again.' : 'Tap the letters in order. Tap one on the stone to take it back.'}</div>
    </>
  );
}

function Gate({ state, pd, hd, sendAction }: Screen) {
  const gate = useGate(hd, state.paused?.at);
  const shownAt = useRef(0);
  useEffect(() => { shownAt.current = gate === 'drop' ? performance.now() : 0; }, [gate]);
  const { sent, send } = useSendOnce(sendAction, pd.answered === true);
  const [mine, setMine] = useState<number | null>(null);
  if (sent) {
    return <Done state={state} title={mine === null ? 'You jumped… early? 😬' : `Jumped in ${(mine / 1000).toFixed(2)} s`} tip={pd.solo ? 'Under a second and you live.' : 'Too early or slowest gets flattened.'} />;
  }
  return (
    <button type="button" className={`trp-gate ${gate}`} onPointerDown={() => {
      // Timed here, from when this screen showed the drop, so slow Wi-Fi can't kill anyone.
      const ms = gate === 'drop' && shownAt.current ? Math.round(performance.now() - shownAt.current) : null;
      setMine(ms);
      send(ms === null ? { type: ANSWER } : { type: ANSWER, ms });
    }}>
      {gate === 'drop' ? 'TAP!' : gate === 'bat' ? '🦇' : 'Wait…'}
    </button>
  );
}

function Ferry({ state, pd, sendAction }: Screen) {
  const max: number = pd.maxBid || 0;
  const step = (n: number) => Math.min(max, Math.round((max * n) / 10) * 10);
  const [fare, setFare] = useState(() => step(0.5));
  const { sent, send } = useSendOnce(sendAction, pd.answered === true);
  if (sent) return <Done state={state} title="Fare paid 🪙" tip={pd.solo ? 'Now see what he thinks your life is worth.' : 'The smallest fare is left on the bank.'} />;
  return (
    <div className="trp-ferry">
      <div className="trp-fare">{money(fare)}</div>
      <input type="range" min={0} max={max} step={10} value={fare} onChange={(e) => setFare(Number(e.target.value))} aria-label="Your fare" />
      <div className="trp-chips">
        {([['Nothing', 0], ['¼', 0.25], ['½', 0.5], ['¾', 0.75], ['All', 1]] as const).map(([label, n]) => (
          <button key={label} type="button" aria-pressed={fare === step(n)} onClick={() => setFare(n === 1 ? max : step(n))}>{label}</button>
        ))}
      </div>
      <button type="button" className="trp-main" onClick={() => send({ type: ANSWER, answer: fare })}>PAY {money(fare)}<small>of your {money(pd.money)}</small></button>
      {pd.money < max && <div className="player-waiting-sub">Short of cash? The ferryman lends you the rest.</div>}
    </div>
  );
}

const GAMES: Record<string, (p: Screen) => ReactNode> = {
  spin: Grave, math: SkullLock, password: FiveDoors, memory: Seance, hotpotato: Coffin, scramble: Epitaph, reaction: Gate, auction: Ferry,
};

// ─── What happened down there ──────────────────────────────────────────────────

function CryptResults({ state, pd, hd }: Screen) {
  const me = state.me?.id;
  const reaction = hd.miniGame === 'reaction' && me ? hd.answer?.[me] : undefined;
  const call = pd.call as { target: string; lives: boolean; right: boolean; cash: number; revived: boolean } | null;
  return (
    <PhoneRevealGate revealKey={`trivia-kf-${hd.round ?? ''}-${(hd.killingFloorPlayers || []).join(',')}`} revealMs={hd.revealMs} tip="Who lives? Who dies?">
      <div className="player-waiting trp">
        {pd.isOnFloor ? (
          <>
            <div className="trp-big">{pd.isDead ? '👻' : '🎉'}</div>
            <div className={`player-waiting-title ${pd.isDead ? 'trp-red' : 'trp-green'}`}>{pd.isDead ? 'You’re a ghost now' : 'You got out!'}</div>
            {hd.miniGame === 'reaction' && (
              <div className="player-waiting-sub">{reaction === 'early' ? 'You jumped too early.' : typeof reaction === 'number' ? `You took ${(reaction / 1000).toFixed(2)} s.` : 'You never moved.'}</div>
            )}
            {hd.miniGame === 'auction' && hd.reserve !== undefined && <div className="player-waiting-sub">The ferryman wanted {money(hd.reserve)}.</div>}
            {pd.isDead && <div className="phone-wait-detail">Light three candles to live again: one for each right answer, and each right call in the Crypt.</div>}
          </>
        ) : call ? (
          <>
            <div className="trp-big">{call.revived ? '🕯️' : call.right ? '🔮' : '🙈'}</div>
            <div className={`player-waiting-title ${call.right ? 'trp-green' : 'trp-red'}`}>{call.revived ? 'You’re alive again!' : call.right ? 'You called it!' : 'Wrong call'}</div>
            <div className="player-waiting-sub">{nameOf(state, call.target)} {hd.dead?.includes(call.target) ? 'didn’t make it' : 'made it out'}.{call.right ? ` +${money(call.cash)}` : ''}</div>
            {pd.newStatus === 'ghost' && <Candles lit={pd.candles || 0} className="big" />}
          </>
        ) : (
          <div className="player-waiting-title">No call, no cash</div>
        )}
        {pd.lastBreathing && <div className="trp-last">🕯️ You’re the last one breathing. +$250</div>}
        <div className="trp-roll">
          {(hd.killingFloorPlayers || []).map((pid: string) => {
            const dead = hd.dead?.includes(pid);
            return <span key={pid} className={dead ? 'dead' : 'safe'}>{dead ? '👻' : '✓'} {nameOf(state, pid)}</span>;
          })}
        </div>
      </div>
    </PhoneRevealGate>
  );
}

function EscapeResults({ pd }: { pd: any }) {
  return (
    <div className="player-waiting trp">
      {pd.winnerName ? (
        <>
          <div className="trp-big">👑</div>
          <div className="player-waiting-title">{pd.winnerName} escaped and wins!</div>
        </>
      ) : (
        <div className={`player-waiting-title ${pd.correct ? 'trp-green' : 'trp-red'}`}>
          {pd.correct ? `Right! +${pd.delta} step${pd.delta === 1 ? '' : 's'}` : !pd.answered ? 'No answer' : pd.delta < 0 ? `Wrong! ${-pd.delta} step${pd.delta === -1 ? '' : 's'} back` : 'Wrong!'}
        </div>
      )}
      {pd.choices && pd.correctAnswer !== null && pd.correctAnswer !== undefined && (
        <div className="player-waiting-sub">Answer: {LETTERS[pd.correctAnswer]}. {pd.choices[pd.correctAnswer]}</div>
      )}
      <Steps pd={pd} />
    </div>
  );
}
