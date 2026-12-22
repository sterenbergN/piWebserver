'use client';

// Dice Derby's screens (game id ready-set-bet): the race on the TV with everyone's chips on the
// lanes, the staged payout, and on the phone the betting board, your bets and what they're worth.
// The game itself is lib/party/games/ready-set-bet.ts; its horses and rules are lib/party/derby.ts.

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { PhoneRevealGate } from '@/components/party/show/PhoneRevealGate';
import { useHoldScores, useRevealStep } from '@/components/party/show/reveal';
import { useBeatSfx } from '@/components/party/show/useBeatSfx';
import { partyAudio } from '@/components/party/audio';
import {
  BET_TYPES, HORSES, MAX_BETS, STABLE, STAKE, TRACK_LENGTH, RED_LINE,
  betWins, horseName, laneGroups, netFor, runningOrder, type BetType, type Horse, type LaneBet,
} from '@/lib/party/derby';
import { DerbyHorse } from './DerbyHorse';

const TYPE_LABEL = { win: 'WIN', place: 'PLACE', show: 'SHOW' } as const;
const TYPE_MEANS = { win: '1st', place: 'top 2', show: 'top 3' } as const;
const MEDALS = ['🥇', '🥈', '🥉'];

type Bet = { horse: string; type: BetType; pays: number; won?: boolean; stake?: number; roll?: number };
type Odds = { horses: Record<string, [number, number, number]>; prop: [number, number]; step: number };

/** A payout as a multiple of the $100 stake: "×19.9", "×0.7". */
export const multiplier = (pays: number) => `×${(pays / 100).toFixed(pays >= 1000 ? 0 : 1)}`;
const money = (n: number) => (n < 0 ? `-$${Math.abs(n).toLocaleString('en-US')}` : `$${n.toLocaleString('en-US')}`);
const gain = (n: number) => (n > 0 ? `+${money(n)}` : money(n));
const laneColor = (horse: string) => ({ '--lane': STABLE[horse as Horse]?.color } as CSSProperties);

/** "Odds drop when a horse reaches 4", or that betting's closed. */
function StepLine({ hd, short }: { hd: any; short?: boolean }) {
  if (!hd.stepName || hd.bettingClosed) return null;
  return (
    <div className={`derby-step step${hd.priceStep ?? 0}`}>
      💰 {hd.stepName}{hd.nextStepAt != null ? (short ? ` · they drop at space ${hd.nextStepAt}` : ` · odds drop when a horse reaches ${hd.nextStepAt}`) : ' · betting closes at the red line'}
    </div>
  );
}

// ── TV ───────────────────────────────────────────────────────────────────────

/** Which of a die's nine spots are dots. */
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Die({ n }: { n: number }) {
  return <span className="derby-die">{Array.from({ length: 9 }, (_, i) => <i key={i} className={PIPS[n]?.includes(i) ? 'on' : undefined} />)}</span>;
}

/** Where a space on the course is: the horse's nose, not its tail. */
const spot = (space: number) => ({ '--spot': space / TRACK_LENGTH } as CSSProperties);

/** Hooves, chips and the race caller. Only what's new since this screen opened makes a sound. */
function useDerbySound(phase: string, hd: any) {
  const race = hd.raceNumber ?? 0;
  const roll = hd.rollId ?? 0;
  const chips = (hd.laneBets || []).length;
  const home = (hd.finishers || []).length;
  const callId = phase === 'RACING' && hd.call ? `${race}:${hd.call.id}` : null;
  const last = useRef<{ race: number; roll: number; chips: number; home: number; photo: boolean; call: string | null } | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = { race, roll, chips, home, photo: !!hd.photo, call: callId ?? was?.call ?? null };
    if (!was || was.race !== race) return;
    if (roll > was.roll) partyAudio.hoof(Math.max(0, ...Object.values((hd.positions || {}) as Record<string, number>)) / TRACK_LENGTH, hd.bonus > 0);
    else if (chips > was.chips) partyAudio.chip();
    if (hd.photo && !was.photo) partyAudio.sfx('drumroll');
    if (was.home === 0 && home > 0) partyAudio.sfx('cheer');
    if (callId && callId !== was.call) partyAudio.say(hd.call.text);
  }, [race, roll, chips, home, callId]);
}

function Chip({ bet, player, state }: { bet: LaneBet; player: any; state?: string }) {
  if (!player) return null;
  return (
    <span className={`derby-chip ${bet.t}${state ? ` ${state}` : ''}`} style={{ background: player.avatarColor }} title={`${player.name}: ${TYPE_LABEL[bet.t]}`}>
      {player.avatar || player.name.charAt(0)}
    </span>
  );
}

/** Double stakes make "+$1,380" and "$1,120", too long side by side at full size: both shrink to fit. */
const PAY_ROOM = 11.5;
export function PayoutCard({ p, r, balance, shown, big }: { p: any; r: { net: number }; balance?: number; shown: boolean; big: boolean }) {
  const net = r.net === 0 ? 'Even' : gain(r.net);
  const total = typeof balance === 'number' ? money(balance) : '';
  const fit = Math.min(1, PAY_ROOM / (net.length + total.length));
  return (
    <div className={`derby-pay ${r.net > 0 ? 'up' : r.net < 0 ? 'down' : ''} ${shown ? (big ? 'reveal-slam big' : 'reveal-land') : 'reveal-wait'}`} style={{ '--fit': fit.toFixed(2) } as CSSProperties} aria-hidden={shown ? undefined : true}>
      <div className="derby-pay-who"><span>{p.avatar || p.name.charAt(0)}</span> <b>{p.name}</b></div>
      <div className="derby-pay-net">{net}</div>
      {total && <div className="derby-pay-total">{total}</div>}
    </div>
  );
}

export function ReadySetBetHost({ state, secondsLeft }: { state: any; secondsLeft?: number | null }) {
  const racing = state.phase === 'RACING';
  const results = state.phase === 'RACE_RESULTS';
  const hd = state.hostData || {};
  const timeline: number[] = results ? hd.revealTimeline || [] : [];
  const revealKey = results ? `derby-${hd.raceNumber}` : null;
  const step = useRevealStep(revealKey, timeline);
  const lastBeat = timeline.length - 1;
  useHoldScores(revealKey, timeline[lastBeat] ?? 0);
  useDerbySound(state.phase, hd);
  const paidOrder: string[] = hd.payoutOrder || [];
  useBeatSfx(revealKey, step, { 1: 'whoosh', ...Object.fromEntries(paidOrder.map((_, i) => [i + 2, i === paidOrder.length - 1 ? 'fanfare' : 'ding'])) });
  if (!racing && !results) return null;

  const odds: Odds | undefined = hd.odds;
  const showOdds = racing && !hd.bettingClosed && odds;
  const started = Array.isArray(hd.dice);
  const finishers: string[] = hd.finishers || [];
  const order = runningOrder(hd.positions || {}, finishers);
  const chips: LaneBet[] = (hd.laneBets || []).filter((b: LaneBet) => state.players[b.p] && !state.players[b.p].left);
  /** With this many the score strip under the stage takes two rows. */
  const seated = (state.playerOrder || []).filter((pid: string) => state.players[pid] && !state.players[pid].left).length;
  const photo: string[] | null = racing ? hd.photo : null;
  /** The beat a player's chips settle on: their own if they made money, with the losing chips if not. */
  const beatOf = (pid: string) => (paidOrder.includes(pid) ? 2 + paidOrder.indexOf(pid) : 1);
  const chipState = (b: LaneBet) => {
    if (!results) return undefined;
    if (!betWins({ horse: b.h, type: b.t }, finishers)) return step >= 1 ? 'dropped' : undefined;
    return step >= beatOf(b.p) ? 'paid' : undefined;
  };
  const cards = results && hd.results
    ? Object.keys(hd.results).filter((pid) => state.players[pid] && !state.players[pid].left)
      .sort((a, b) => beatOf(a) - beatOf(b) || hd.results[a].net - hd.results[b].net)
    : [];

  return (
    <div className={`derby phase-enter${results ? ' results' : ''}${cards.length > 8 ? ' many' : ''}${seated > 9 ? ' crowded' : ''}${photo ? ' photo' : ''}${hd.slow ? ' slow' : ''}`}>
      <div className="derby-head">
        <div className="derby-title">
          <div className="derby-race">{results ? 'It’s official!' : hd.message}</div>
          {hd.stakes > 1
            ? <div className="derby-double">⚡ Double stakes: ${hd.stake} a bet, double the payout</div>
            : <div className="derby-sub">{results ? `Race ${hd.raceNumber} of ${hd.totalRaces}` : `$${hd.stake ?? STAKE} a bet · up to ${MAX_BETS} each`}</div>}
        </div>
        {results ? (
          <div className="derby-podium">
            {finishers.slice(0, 3).map((h, i) => (
              <div key={h} className={`derby-podium-place p${i}`} style={laneColor(h)}>
                <span className="derby-medal">{MEDALS[i]}</span><DerbyHorse horse={h} /><b>{horseName(h)}</b>
              </div>
            ))}
          </div>
        ) : started ? (
          <div key={`roll-${hd.rollId}`} className="derby-dice" role="status" aria-label={`Rolled ${hd.lastRoll}`}>
            <Die n={hd.dice[0]} /><Die n={hd.dice[1]} />
            <span className="derby-sum">{hd.lastRoll}</span>
            {hd.bonus > 0 && <span className="derby-bonus">🔥 Again! +{hd.bonus}</span>}
          </div>
        ) : (
          <div className="derby-gates">Gates open in <strong>{typeof secondsLeft === 'number' ? Math.max(1, Math.ceil(secondsLeft)) : '…'}</strong></div>
        )}
        <div className="derby-call">
          {results ? (
            hd.propBet && <div className="derby-prop">🎲 {hd.propBet.desc} <strong className={hd.propResult ? 'yes' : 'no'}>{hd.propResult ? 'YES' : 'NO'}</strong></div>
          ) : photo ? (
            <div className="derby-photo" role="status">📸 Photo finish!</div>
          ) : (
            <>
              <div key={`say-${hd.rollId}`} className={`derby-say${hd.leadChange ? ' lead' : ''}`}>{started ? <>📣 {hd.commentary}</> : 'Place your bets on your phone!'}</div>
              {hd.bettingClosed ? <div className="derby-closed">🚫 Betting closed</div> : <StepLine hd={hd} />}
            </>
          )}
        </div>
      </div>

      <div className="derby-track">
        {HORSES.map((horse) => {
          const pos = hd.positions?.[horse] || 0;
          const moved = started && hd.lastRollHorse === horse;
          const place = order.indexOf(horse);
          const inPhoto = photo?.includes(horse);
          return (
            <div key={horse} style={laneColor(horse)}
              className={`derby-lane${racing && hd.leader === horse && !finishers.length ? ' leader' : ''}${moved && racing ? ' moved' : ''}${inPhoto ? ' in-photo' : ''}${results && place > 2 ? ' beaten' : ''}`}>
              <div className="derby-name"><span className="derby-num">{horse}</span><b>{horseName(horse)}</b></div>
              <div className="derby-chips">
                {laneGroups(chips, horse).map((g) => (
                  <span key={g.type} className={`derby-group ${g.type}`}>
                    <span className="derby-type">{TYPE_LABEL[g.type].charAt(0)}</span>
                    {g.shown.map((b) => <Chip key={b.p} bet={b} player={state.players[b.p]} state={chipState(b)} />)}
                    {g.more > 0 && <span key={`more-${g.more}`} className={`derby-more${results && step >= 1 ? (betWins({ horse, type: g.type }, finishers) ? ' paid' : ' dropped') : ''}`}>+{g.more}</span>}
                  </span>
                ))}
              </div>
              <div className="derby-course">
                {[4, 8, 11].map((s) => <span key={s} className="derby-mark" style={spot(s)} />)}
                <span className="derby-mark red" style={spot(RED_LINE)} />
                <span className="derby-mark finish" />
                <div className="derby-runner" style={{ transform: `translateX(${Math.min(pos / TRACK_LENGTH, 1) * 100}%)` }}>
                  {moved && racing && <span key={`dust-${hd.rollId}`} className="derby-dust"><i /><i /><i /></span>}
                  <DerbyHorse horse={horse} />
                </div>
              </div>
              <div className="derby-odds" aria-label={showOdds ? `${horseName(horse)} odds` : undefined}>
                {showOdds
                  ? BET_TYPES.map((t, k) => <span key={t} className={t}>{TYPE_LABEL[t].charAt(0)} {multiplier(odds!.horses[horse][k])}</span>)
                  : started && place < 3 && <span className="derby-place">{finishers.includes(horse) ? MEDALS[place] : ['1st', '2nd', '3rd'][place]}</span>}
              </div>
            </div>
          );
        })}
      </div>

      {results && (
        <div className="derby-payouts">
          {cards.map((pid) => (
            <PayoutCard key={pid} p={state.players[pid]} r={hd.results[pid]} balance={hd.balances?.[pid]} shown={step >= beatOf(pid)} big={paidOrder.length > 0 && pid === paidOrder[paidOrder.length - 1]} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────────

/** Your bets as receipts, newest first while the race is on, with Undo until the next roll. */
function BetList({ bets, settled, rollId, onUndo }: { bets: Bet[]; settled?: boolean; rollId?: number; onUndo?: (b: Bet) => void }) {
  if (!bets.length) return <div className="derby-none">No bets this race.</div>;
  return (
    <ul className="derby-receipts">
      {(settled ? bets : [...bets].reverse()).map((b) => {
        const fresh = !!onUndo && b.roll !== undefined && b.roll === rollId;
        return (
          <li key={`${b.horse}-${b.type}`} className={settled ? (b.won ? 'won' : 'lost') : ''}>
            <span className="derby-receipt-bet"><strong>#{b.horse}</strong> {TYPE_LABEL[b.type]} <small>{horseName(b.horse)}</small></span>
            <span className="derby-receipt-pays">{settled ? (b.won ? `+${money(b.pays)}` : `-${money(b.stake ?? STAKE)}`) : <>🔒 locked at {money(b.pays)}</>}</span>
            {fresh && <button type="button" className="derby-undo" onClick={() => onUndo!(b)} aria-label={`Undo ${TYPE_LABEL[b.type]} on ${horseName(b.horse)}`}>↩ Undo</button>}
          </li>
        );
      })}
    </ul>
  );
}

export function ReadySetBetPhone({ pd, hd, sendAction, players, meId }: {
  pd: any; hd: any; sendAction: (action: any) => Promise<boolean>;
  /** For the waiting screen's mini scoreboard (optional: the page may not pass them). */
  players?: Record<string, any>; meId?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);

  if (pd?.phase === 'RACING') {
    const bets: Bet[] = pd.bets || [];
    const odds: Odds | undefined = hd.odds;
    const stakes: number = hd.stakes ?? 1;
    const stake: number = hd.stake ?? STAKE;
    const full = bets.length >= MAX_BETS;
    const open = !pd.bettingClosed && !full;
    const finishers: string[] = hd.finishers || [];
    const running = (hd.rollId ?? 0) > 0;
    const order = runningOrder(hd.positions || {}, finishers);
    const prop = pd.propBetAnswered && pd.propBet ? { id: pd.propBet.id, choice: pd.propBetChoice, pays: pd.propPays, stake } : null;
    const now = netFor(bets, order, prop);
    const atStake = bets.length + (prop ? 1 : 0);
    const placed = (h: string, t: BetType) => bets.some((b) => b.horse === h && b.type === t);
    const propPays = (choice: boolean) => (pd.propBetAnswered ? (pd.propBetChoice === choice ? pd.propPays : null) : odds ? odds.prop[choice ? 0 : 1] * stakes : undefined);
    const undoBet = (b: Bet) => void sendAction({ type: 'SUBMIT_UNDO_BET', horse: b.horse, betType: b.type });
    return (
      <div className="derby-phone">
        <div className="derby-phone-top">
          <div style={{ color: (pd.money ?? 0) < 0 ? 'var(--party-red)' : 'var(--party-green)' }}>🏆 {money(pd.money ?? 0)}</div>
          {typeof hd.lastRoll === 'number' && <div>🎲 Rolled: {hd.lastRoll}</div>}
          <div>🪙 {MAX_BETS - bets.length} left</div>
        </div>
        {stakes > 1 && <div className="derby-double">⚡ Last race: ${stake} a bet, double payouts</div>}
        <div className={`derby-now ${!running || !atStake ? '' : now > 0 ? 'up' : now < 0 ? 'down' : ''}`} role="status">
          {!atStake ? (pd.bettingClosed ? 'No money on this one' : 'Tap a horse to bet')
            : running ? <>If it finished now: <strong>{now === 0 ? 'even' : gain(now)}</strong></> : <>Riding on this race: <strong>{money(atStake * stake)}</strong></>}
        </div>

        <div className="derby-tiles">
          {HORSES.map((h) => {
            const pos = hd.positions?.[h] || 0;
            const place = order.indexOf(h);
            const mine = BET_TYPES.filter((t) => placed(h, t));
            return (
              <button key={h} type="button" disabled={!open} aria-pressed={picked === h} onClick={() => setPicked(h)} style={laneColor(h)}
                className={`derby-tile${picked === h && open ? ' picked' : ''}${mine.length ? ' mine' : ''}${running && hd.lastRollHorse === h ? ' moved' : ''}`}>
                <span className="derby-tile-top">
                  <span className="derby-num">{h}</span>
                  <span className="derby-tile-place">{finishers.includes(h) && place < 3 ? MEDALS[place] : running && place < 3 ? ['1st', '2nd', '3rd'][place] : ''}</span>
                  {mine.map((t) => <span key={t} className={`derby-type ${t}`}>{TYPE_LABEL[t].charAt(0)}</span>)}
                </span>
                <span className="derby-tile-name">{horseName(h)}</span>
                {open && odds && <span className="derby-tile-pays">WIN {multiplier(odds.horses[h][0])}</span>}
                <span className="derby-tile-bar"><i style={{ transform: `scaleX(${Math.min(pos / TRACK_LENGTH, 1)})` }} /></span>
              </button>
            );
          })}
        </div>

        {open && (
          <div className="derby-bar">
            <div className="derby-bar-title">{picked ? <><strong>#{picked} {horseName(picked)}</strong> to finish…</> : `Pick a horse, then how it finishes · $${stake} a bet`}</div>
            <div className="derby-bar-btns">
              {BET_TYPES.map((t, k) => {
                const done = !!picked && placed(picked, t);
                return (
                  <button key={t} type="button" className={`derby-bet ${t}`} disabled={!picked || done} onClick={() => void sendAction({ type: 'PLACE_BET', horse: picked, betType: t })}>
                    <b>{TYPE_LABEL[t]}</b><small>{TYPE_MEANS[t]}</small>
                    <span>{done ? '✓' : picked && odds ? money(odds.horses[picked][k] * stakes) : '–'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <StepLine hd={hd} short />

        {bets.length > 0 && (
          <div className="derby-card">
            <div className="derby-card-title">Your bets</div>
            <BetList bets={bets} rollId={hd.rollId} onUndo={pd.bettingClosed ? undefined : undoBet} />
          </div>
        )}

        {pd.propBet && (
          <div className="derby-card prop">
            <div className="derby-card-title">🎲 Side bet · ${stake}</div>
            <div className="derby-prop-q">{pd.propBet.desc}</div>
            <div className="derby-prop-btns">
              {[true, false].map((choice) => {
                const pays = propPays(choice);
                return (
                  <button key={String(choice)} type="button" className={`${choice ? 'yes' : 'no'}${pd.propBetAnswered && pd.propBetChoice === choice ? ' picked' : ''}`}
                    onClick={() => void sendAction({ type: 'SUBMIT_PROP_BET', choice })} disabled={pd.propBetAnswered || pd.bettingClosed}>
                    {choice ? 'YES' : 'NO'}{typeof pays === 'number' ? ` · ${money(pays)}` : ''}
                  </button>
                );
              })}
              {pd.propBetAnswered && !pd.bettingClosed && typeof pd.propRoll === 'number' && pd.propRoll === hd.rollId && (
                <button type="button" className="derby-undo" onClick={() => void sendAction({ type: 'SUBMIT_UNDO_BET', prop: true })} aria-label="Undo the side bet">↩ Undo</button>
              )}
            </div>
          </div>
        )}

        {pd.bettingClosed ? (
          <PhoneWaiting
            title="🚫 Betting closed"
            detail={bets.length ? `${bets.length} bet${bets.length === 1 ? '' : 's'} riding` : 'No bets this race'}
            players={players}
            meId={meId}
            tip="Watch the horses sprint to the finish!"
          />
        ) : full && (
          <PhoneWaiting
            title="All tokens placed ✓"
            detail={`${bets.length} bet${bets.length === 1 ? '' : 's'} riding`}
            players={players}
            meId={meId}
            tip="Cheer your horses home! Bets placed early pay the most."
          />
        )}
      </div>
    );
  }

  if (pd?.phase === 'RACE_RESULTS') {
    const results: Bet[] = pd.betResults || [];
    return (
      <PhoneRevealGate revealKey={`derby-${hd.raceNumber}`} revealMs={pd.revealMs} tip="Your chips pay out on the TV, smallest win first.">
        <div className="derby-phone results">
          <div className={`derby-result ${pd.net > 0 ? 'up' : pd.net < 0 ? 'down' : ''}`}>{pd.net === 0 ? 'EVEN' : gain(pd.net)}</div>
          {hd.finishers && (
            <div className="derby-phone-podium">
              {hd.finishers.map((f: string, i: number) => (
                <span key={f} style={laneColor(f)}>{MEDALS[i] || `#${i + 1}`} Horse {f} <small>{horseName(f)}</small></span>
              ))}
            </div>
          )}
          <div className="derby-card">
            <div className="derby-card-title">Your bets</div>
            <BetList bets={results} settled />
            {pd.prop && (
              <ul className="derby-receipts">
                <li className={pd.prop.won ? 'won' : 'lost'}>
                  <span>Side bet: {pd.prop.choice ? 'YES' : 'NO'}</span>
                  <span>{pd.prop.won ? `+${money(pd.prop.pays)}` : `-${money(pd.prop.stake ?? STAKE)}`}</span>
                </li>
              </ul>
            )}
          </div>
          <div className="derby-balance">Balance: {money(pd.money ?? 0)}</div>
        </div>
      </PhoneRevealGate>
    );
  }

  return null;
}
