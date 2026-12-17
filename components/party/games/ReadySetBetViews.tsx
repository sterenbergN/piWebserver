'use client';

// Ready Set Bet's screens: the race track, live odds and payouts on the TV, and the
// betting board, your bets and balance on the phone.
// The game itself is lib/party/games/ready-set-bet.ts.

import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';

const HORSES = ['2/3', '4', '5', '6', '7', '8', '9', '10', '11/12'] as const;
const BET_TYPES = ['win', 'place', 'show'] as const;
const TYPE_LABEL = { win: 'WIN', place: 'PLACE', show: 'SHOW' } as const;
const HORSE_NAMES: Record<string, string> = {
  '2/3': 'Glue Factory', '4': 'Slow Poke', '5': 'Pony Soprano', '6': 'Seabiscuit',
  '7': 'Lucky Sleven', '8': 'Al Capony', '9': 'Mane Attraction', '10': 'Neigh Sayer', '11/12': 'Longshot',
};

type BetType = typeof BET_TYPES[number];
type Bet = { horse: string; type: BetType; pays: number; won?: boolean };
type Odds = { horses: Record<string, [number, number, number]>; prop: [number, number]; step: number };

/** A payout as a multiple of the $100 stake: "×19.9", "×0.7". */
export const multiplier = (pays: number) => `×${(pays / 100).toFixed(pays >= 1000 ? 0 : 1)}`;
const money = (n: number) => (n < 0 ? `-$${Math.abs(n)}` : `$${n}`);

/** "Odds drop when a horse reaches 4", or that betting's closed. */
function StepLine({ hd, compact }: { hd: any; compact?: boolean }) {
  if (!hd.stepName) return null;
  if (hd.bettingClosed) return null;
  const tone = ['var(--party-green)', 'var(--party-yellow)', '#fb923c', 'var(--party-red)'][hd.priceStep ?? 0];
  return (
    <div className="rsb-step" style={{ color: tone, borderColor: tone, fontSize: compact ? '0.85rem' : undefined }}>
      💰 {hd.stepName}{hd.nextStepAt != null ? ` · odds drop when a horse reaches ${hd.nextStepAt}` : ' · betting closes at the red line'}
    </div>
  );
}

function BetList({ bets, settled }: { bets: Bet[]; settled?: boolean }) {
  if (!bets.length) return <div className="rsb-bets-empty">No bets this race.</div>;
  return (
    <ul className="rsb-bets">
      {bets.map((b) => (
        <li key={`${b.horse}-${b.type}`} className={settled ? (b.won ? 'won' : 'lost') : ''}>
          <span><strong>#{b.horse}</strong> {TYPE_LABEL[b.type]}</span>
          <span>{settled ? (b.won ? `+$${b.pays}` : '-$100') : `pays $${b.pays}`}</span>
        </li>
      ))}
    </ul>
  );
}

// ── TV ───────────────────────────────────────────────────────────────────────

export function ReadySetBetHost({ state }: { state: any }) {
  if (state.phase !== 'RACING' && state.phase !== 'RACE_RESULTS') return null;
  const hd = state.hostData || {};
  const trackLength = hd.trackLength || 15;
  const odds: Odds | undefined = hd.odds;
  const showOdds = state.phase === 'RACING' && !hd.bettingClosed && odds;
  return (
    <div className="phase-enter" style={{ width: '100%' }}>
      <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
        <div className="host-phase-title" style={{ fontSize: 'clamp(2rem, 5vw, 4rem)', color: 'var(--party-green)', textShadow: '0 0 20px var(--party-green)' }}>
          {hd.message}
        </div>
        {state.phase === 'RACING' && typeof hd.lastRoll === 'number' && (
          <div style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: '1rem', fontSize: 'clamp(2.2rem, 7vh, 4.5rem)', lineHeight: 1, fontWeight: 900, color: 'var(--party-yellow)', textShadow: '0 0 40px var(--party-yellow)' }}>
            🎲 {hd.lastRoll}
          </div>
        )}
        {state.phase === 'RACING' && hd.commentary && (
          <div style={{ background: 'rgba(0,0,0,0.6)', border: '2px solid var(--party-green)', padding: '0.5rem 1rem', borderRadius: '12px', fontSize: '1.25rem', color: '#fff', fontStyle: 'italic', maxWidth: '600px', margin: '0 auto 0.25rem', display: 'inline-block', verticalAlign: 'middle' }}>
            🎤 {hd.commentary}
          </div>
        )}
        {state.phase === 'RACING' && typeof hd.lastRoll !== 'number' && (
          <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#fff' }}>Place your bets! The first roll is coming…</div>
        )}
        {state.phase === 'RACING' && hd.bettingClosed && (
          <div className="text-red font-black" style={{ fontSize: '2rem', animation: 'pulseRed 1s infinite' }}>BETTING CLOSED!</div>
        )}
        {state.phase === 'RACING' && <StepLine hd={hd} />}
      </div>

      <div className={`host-track${showOdds ? ' rsb-with-odds' : ''}`}>
        {hd.finishers && hd.finishers.length > 0 && (
          <div style={{ position: 'absolute', top: '-60px', right: '0', display: 'flex', gap: '1rem' }}>
            {hd.finishers.map((f: string, i: number) => (
              <div key={f} style={{ background: '#000', border: '2px solid var(--party-yellow)', color: 'var(--party-yellow)', padding: '0.5rem 1rem', borderRadius: '8px', fontWeight: 900 }}>
                #{i + 1} - {f}
              </div>
            ))}
          </div>
        )}
        <div className="host-track-finish" />
        {HORSES.map((horse) => {
          const pos = hd.positions?.[horse] || 0;
          const pct = Math.min((pos / trackLength) * 100, 100);
          const justRolled = hd.lastRollHorse === horse;
          const hClass = `horse-${horse.replace('/', '-')}`;
          return (
            <div key={horse} className="host-track-lane">
              <span style={{ position: 'absolute', left: '-138px', color: 'rgba(255,255,255,0.75)', width: '110px', textAlign: 'right', fontSize: '1rem', fontWeight: 900, top: '50%', transform: 'translateY(-50%)', whiteSpace: 'nowrap' }}>{HORSE_NAMES[horse]}</span>
              <div className={`host-track-horse ${hClass}`} style={{
                left: `calc(4px + (100% - 88px) * ${pct / 100})`,
                boxShadow: justRolled ? '0 0 20px #fff' : 'none',
                transform: justRolled ? 'scale(1.2)' : 'none',
                zIndex: justRolled ? 20 : 10,
              }}>
                {horse}
              </div>
              {showOdds && (
                <span className="rsb-lane-odds" aria-label={`Horse ${horse} odds`}>
                  {BET_TYPES.map((t, k) => <span key={t}>{TYPE_LABEL[t].charAt(0)} {multiplier(odds!.horses[horse][k])}</span>)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {state.phase === 'RACE_RESULTS' && hd.results && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', marginTop: '2rem' }}>
          {Object.keys(hd.results).map((pid) => {
            const r = hd.results[pid];
            const p = state.players[pid];
            if (!p) return null;
            return (
              <div key={pid} style={{ background: 'rgba(0,0,0,0.5)', padding: '1rem', borderRadius: '12px', textAlign: 'center', border: `2px solid ${r.net > 0 ? 'var(--party-green)' : r.net < 0 ? 'var(--party-red)' : 'var(--party-border)'}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <div className="host-player-avatar" style={{ width: '30px', height: '30px', background: p.avatar ? 'transparent' : p.avatarColor, fontSize: '1rem', border: 'none' }}>{p.avatar || p.name[0]}</div>
                  <div style={{ fontWeight: 800 }}>{p.name}</div>
                </div>
                <div style={{ fontSize: '1.5rem', fontWeight: 900, color: r.net > 0 ? 'var(--party-green)' : r.net < 0 ? 'var(--party-red)' : '#fff' }}>
                  {r.net > 0 ? '+' : ''}{r.net}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────────

export function ReadySetBetPhone({ pd, hd, sendAction, players, meId }: {
  pd: any; hd: any; sendAction: (action: any) => Promise<boolean>;
  /** For the waiting screen's mini scoreboard (optional: the page may not pass them). */
  players?: Record<string, any>; meId?: string;
}) {
  if (pd?.phase === 'RACING') {
    const bets: Bet[] = pd.bets || [];
    const odds: Odds | undefined = hd.odds;
    const full = bets.length >= 5;
    const propPays = (choice: boolean) => (pd.propBetAnswered ? (pd.propBetChoice === choice ? pd.propPays : null) : odds?.prop[choice ? 0 : 1]);
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', background: 'rgba(0,0,0,0.3)', borderRadius: 'var(--party-radius)', padding: '0.6rem 0.9rem' }}>
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.1rem', color: (pd.money ?? 0) < 0 ? 'var(--party-red)' : 'var(--party-green)' }}>🏆 {money(pd.money ?? 0)}</div>
          {typeof hd.lastRoll === 'number' && (
            <div style={{ fontWeight: 900, fontSize: '1rem', color: 'var(--party-yellow)' }}>🎲 Rolled: {hd.lastRoll}</div>
          )}
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1rem', color: 'var(--party-yellow)' }}>🪙 {5 - bets.length} left</div>
        </div>

        {hd.positions && (
          <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--party-border)', borderRadius: '12px', padding: '0.5rem 0.65rem', marginBottom: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
            {hd.commentary && (
              <div style={{ fontSize: '0.8rem', color: 'var(--party-green)', fontStyle: 'italic', textAlign: 'center', marginBottom: '0.2rem' }}>🎤 {hd.commentary}</div>
            )}
            {HORSES.map((horse) => {
              const pos = hd.positions?.[horse] || 0;
              const trackLen = hd.trackLength || 15;
              const mine = bets.some((b) => b.horse === horse);
              return (
                <div key={horse} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem' }}>
                  <span style={{ width: '36px', fontWeight: 900, textAlign: 'right', color: mine ? 'var(--party-green)' : 'var(--party-yellow)' }}>{mine ? '🪙' : ''}{horse}</span>
                  <div style={{ flex: 1, height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min((pos / trackLen) * 100, 100)}%`, height: '100%', background: hd.lastRollHorse === horse ? '#fff' : 'var(--party-green)', transition: 'width 0.3s ease' }} />
                  </div>
                  <span style={{ width: '30px', fontFamily: 'monospace', color: 'var(--party-text-muted)' }}>{pos}/{trackLen}</span>
                </div>
              );
            })}
          </div>
        )}

        <StepLine hd={hd} compact />

        {pd.propBet && (
          <div className="player-prop-bet-card">
            <div className="player-prop-bet-label">💰 Prop Bet · $100 stake</div>
            <div className="player-prop-bet-desc">{pd.propBet.desc}</div>
            <div className="player-prop-btns">
              {[true, false].map((choice) => {
                const pays = propPays(choice);
                return (
                  <button key={String(choice)} className={`player-prop-btn rsb-tap ${pd.propBetChoice === choice ? (choice ? 'selected-yes' : 'selected-no') : ''}`}
                    onClick={() => sendAction({ type: 'SUBMIT_PROP_BET', choice })} disabled={pd.propBetAnswered || pd.bettingClosed}>
                    {choice ? 'YES' : 'NO'}{typeof pays === 'number' ? ` ${multiplier(pays)}` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {bets.length > 0 && (
          <div className="rsb-your-bets">
            <div className="rsb-your-bets-title">Your bets</div>
            <BetList bets={bets} />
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
        ) : full ? (
          <PhoneWaiting
            title="All tokens placed ✓"
            detail={`${bets.length} bet${bets.length === 1 ? '' : 's'} riding`}
            players={players}
            meId={meId}
            tip="Cheer your horses home! Bets placed early pay the most."
          />
        ) : (
          <div style={{ flex: 1, overflowY: 'auto', paddingBottom: '1rem' }}>
            <div className="player-bet-grid">
              {HORSES.map((horse) => {
                const placed = (t: BetType) => bets.some((b) => b.horse === horse && b.type === t);
                return (
                  <div key={horse} className={`player-bet-cell ${BET_TYPES.some(placed) ? 'placed' : ''}`}>
                    <div className="player-bet-cell-label">{horse}</div>
                    {BET_TYPES.map((t, k) => (
                      <button key={t} onClick={() => sendAction({ type: 'PLACE_BET', horse, betType: t })} disabled={placed(t)}
                        className={`player-bet-btn rsb-tap bet-${t} ${placed(t) ? 'bet-placed' : ''}`}>
                        {TYPE_LABEL[t]}{odds ? ` ${multiplier(odds.horses[horse][k])}` : ''}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (pd?.phase === 'RACE_RESULTS') {
    const results: Bet[] = pd.betResults || [];
    return (
      <div className="player-waiting" style={{ gap: '0.75rem' }}>
        <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '2.5rem', color: pd.net > 0 ? 'var(--party-green)' : pd.net < 0 ? 'var(--party-red)' : '#fff' }}>
          {pd.net > 0 ? `+$${pd.net}` : pd.net < 0 ? `-$${Math.abs(pd.net)}` : 'EVEN'}
        </div>
        {hd.finishers && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
            {hd.finishers.map((f: string, i: number) => (
              <span key={f} style={{ background: 'rgba(250,204,21,0.12)', border: '2px solid var(--party-yellow)', color: 'var(--party-yellow)', borderRadius: '10px', padding: '0.35rem 0.75rem', fontWeight: 900 }}>
                {['🥇 #1', '🥈 #2', '🥉 #3'][i] || `#${i + 1}`} Horse {f}
              </span>
            ))}
          </div>
        )}
        <div className="rsb-your-bets" style={{ width: '100%' }}>
          <div className="rsb-your-bets-title">Your bets</div>
          <BetList bets={results} settled />
          {pd.prop && (
            <ul className="rsb-bets">
              <li className={pd.prop.won ? 'won' : 'lost'}>
                <span>Prop: {pd.prop.choice ? 'YES' : 'NO'}</span>
                <span>{pd.prop.won ? `+$${pd.prop.pays}` : '-$100'}</span>
              </li>
            </ul>
          )}
        </div>
        <div style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.4rem' }}>Balance: {money(pd.money ?? 0)}</div>
      </div>
    );
  }

  return null;
}
