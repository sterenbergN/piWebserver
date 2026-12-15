'use client';


// Ready Set Bet's screens: the race track and payouts on the TV, and the betting
// board and balance on the phone.
// The game itself is lib/party/games/ready-set-bet.ts.

export function ReadySetBetHost({ state }: { state: any }) {
  return (
    <>
      {(state.phase === 'RACING' || state.phase === 'RACE_RESULTS') && (
         <div className="phase-enter" style={{ width: '100%' }}>
           <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
             <div className="host-phase-title" style={{ fontSize: 'clamp(2rem, 5vw, 4rem)', color: 'var(--party-green)', textShadow: '0 0 20px var(--party-green)' }}>
               {state.hostData.message}
             </div>
             {state.phase === 'RACING' && state.hostData.lastRoll !== undefined && (
               <div style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: '1rem', fontSize: 'clamp(2.2rem, 7vh, 4.5rem)', lineHeight: 1, fontWeight: 900, color: 'var(--party-yellow)', textShadow: '0 0 40px var(--party-yellow)' }}>
                 🎲 {state.hostData.lastRoll}
               </div>
             )}
             {state.phase === 'RACING' && state.hostData.commentary && (
               <div style={{ background: 'rgba(0,0,0,0.6)', border: '2px solid var(--party-green)', padding: '0.5rem 1rem', borderRadius: '12px', fontSize: '1.25rem', color: '#fff', fontStyle: 'italic', maxWidth: '600px', margin: '0 auto 0.25rem', display: 'inline-block', verticalAlign: 'middle' }}>
                 🎤 {state.hostData.commentary}
               </div>
             )}
             {state.phase === 'RACING' && state.hostData.bettingClosed && (
               <div className="text-red font-black" style={{ fontSize: '2rem', animation: 'pulseRed 1s infinite' }}>BETTING CLOSED!</div>
             )}
           </div>

           <div className="host-track">
              {state.hostData.finishers && state.hostData.finishers.length > 0 && (
                 <div style={{ position: 'absolute', top: '-60px', right: '0', display: 'flex', gap: '1rem' }}>
                   {state.hostData.finishers.map((f: string, i: number) => (
                     <div key={f} style={{ background: '#000', border: '2px solid var(--party-yellow)', color: 'var(--party-yellow)', padding: '0.5rem 1rem', borderRadius: '8px', fontWeight: 900 }}>
                       #{i+1} - {f}
                     </div>
                   ))}
                 </div>
              )}
              <div className="host-track-finish" />
              {['2/3', '4', '5', '6', '7', '8', '9', '10', '11/12'].map(horse => {
                const pos = state.hostData.positions?.[horse] || 0;
                const trackLength = state.hostData.trackLength || 15;
                const pct = Math.min((pos / trackLength) * 100, 100);
                const justRolled = state.hostData.lastRollHorse === horse || (horse === '2/3' && (state.hostData.lastRoll === 2 || state.hostData.lastRoll === 3)) || (horse === '11/12' && (state.hostData.lastRoll === 11 || state.hostData.lastRoll === 12));
                const hClass = `horse-${horse.replace('/', '-')}`;

                const HORSE_NAMES: Record<string, string> = {
                  '2/3': 'Glue Factory', '4': 'Slow Poke', '5': 'Pony Soprano', '6': 'Seabiscuit',
                  '7': 'Lucky Sleven', '8': 'Al Capony', '9': 'Mane Attraction', '10': 'Neigh Sayer', '11/12': 'Longshot'
                };

                return (
                  <div key={horse} className="host-track-lane">
                     <span style={{position:'absolute', left: '-138px', color: 'rgba(255,255,255,0.75)', width: '110px', textAlign: 'right', fontSize: '1rem', fontWeight: 900, top: '50%', transform: 'translateY(-50%)', whiteSpace: 'nowrap'}}>{HORSE_NAMES[horse]}</span>
                     <div className={`host-track-horse ${hClass}`} style={{ 
                       left: `calc(4px + (100% - 88px) * ${pct / 100})`, 
                       boxShadow: justRolled ? '0 0 20px #fff' : 'none',
                       transform: justRolled ? 'scale(1.2)' : 'none',
                       zIndex: justRolled ? 20 : 10
                     }}>
                       {horse}
                     </div>
                  </div>
                );
              })}
           </div>

           {state.phase === 'RACE_RESULTS' && state.hostData.results && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', marginTop: '2rem' }}>
                {Object.keys(state.hostData.results).map(pid => {
                   const r = state.hostData.results[pid];
                   const p = state.players[pid];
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
      )}
    </>
  );
}

export function ReadySetBetPhone({ pd, hd, sendAction }: { pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  return (
    <>
      {pd?.phase === 'RACING' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', background: 'rgba(0,0,0,0.3)', borderRadius: 'var(--party-radius)', padding: '0.6rem 0.9rem' }}>
            <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1.1rem', color: 'var(--party-green)' }}>🏆 ${pd.money}</div>
            {hd.lastRoll !== undefined && (
              <div style={{ fontWeight: 900, fontSize: '1rem', color: 'var(--party-yellow)' }}>🎲 Rolled: {hd.lastRoll}</div>
            )}
            <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '1rem', color: 'var(--party-yellow)' }}>🪙 {5 - (pd.bets?.length || 0)} left</div>
          </div>

          {/* Compact Live Horse Track on Phone */}
          {hd.positions && (
            <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--party-border)', borderRadius: '12px', padding: '0.5rem 0.65rem', marginBottom: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
              {hd.commentary && (
                <div style={{ fontSize: '0.72rem', color: 'var(--party-green)', fontStyle: 'italic', textAlign: 'center', marginBottom: '0.2rem' }}>
                  🎤 {hd.commentary}
                </div>
              )}
              {['2/3','4','5','6','7','8','9','10','11/12'].map((horse) => {
                const pos = hd.positions?.[horse] || 0;
                const trackLen = hd.trackLength || 15;
                const pctHorse = Math.min((pos / trackLen) * 100, 100);
                return (
                  <div key={horse} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.7rem' }}>
                    <span style={{ width: '32px', fontWeight: 900, textAlign: 'right', color: 'var(--party-yellow)' }}>{horse}</span>
                    <div style={{ flex: 1, height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${pctHorse}%`, height: '100%', background: 'var(--party-green)', transition: 'width 0.3s ease' }} />
                    </div>
                    <span style={{ width: '28px', fontFamily: 'monospace', color: 'var(--party-text-muted)' }}>{pos}/{trackLen}</span>
                  </div>
                );
              })}
            </div>
          )}

          {pd.propBet && (
            <div className="player-prop-bet-card">
              <div className="player-prop-bet-label">💰 Prop Bet</div>
              <div className="player-prop-bet-desc">{pd.propBet.desc}</div>
              <div className="player-prop-btns">
                <button className={`player-prop-btn ${pd.propBetChoice === true ? 'selected-yes' : ''}`} onClick={() => sendAction({ type: 'SUBMIT_PROP_BET', choice: true })} disabled={pd.propBetAnswered || pd.bettingClosed}>YES</button>
                <button className={`player-prop-btn ${pd.propBetChoice === false ? 'selected-no' : ''}`} onClick={() => sendAction({ type: 'SUBMIT_PROP_BET', choice: false })} disabled={pd.propBetAnswered || pd.bettingClosed}>NO</button>
              </div>
            </div>
          )}
          {pd.bettingClosed ? (
            <div className="player-waiting">
              <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, color: 'var(--party-red)', fontSize: '1.4rem' }}>BETTING CLOSED</div>
              <div style={{ marginTop: '0.35rem', color: 'var(--party-text-muted)' }}>Watch the horses sprint to the finish above!</div>
            </div>
          ) : (pd.bets?.length || 0) >= 5 ? (
            <div className="player-waiting">
              <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '1.25rem' }}>All Tokens Placed!</div>
              <div style={{ color: 'var(--party-text-muted)', marginTop: '0.35rem' }}>Cheer your horses home!</div>
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', paddingBottom: '1rem' }}>
              <div className="player-bet-grid">
                {['2/3','4','5','6','7','8','9','10','11/12'].map(horse => {
                  const winPlaced   = pd.bets?.some((b: any) => b.horse === horse && b.type === 'win');
                  const placePlaced = pd.bets?.some((b: any) => b.horse === horse && b.type === 'place');
                  const showPlaced  = pd.bets?.some((b: any) => b.horse === horse && b.type === 'show');
                  return (
                    <div key={horse} className={`player-bet-cell ${winPlaced || placePlaced || showPlaced ? 'placed' : ''}`}>
                      <div className="player-bet-cell-label">{horse}</div>
                      <button onClick={() => sendAction({ type: 'PLACE_BET', horse, betType: 'win' })} disabled={!!winPlaced} className={`player-bet-btn bet-win ${winPlaced ? 'bet-placed' : ''}`}>WIN</button>
                      <button onClick={() => sendAction({ type: 'PLACE_BET', horse, betType: 'place' })} disabled={!!placePlaced} className={`player-bet-btn bet-place ${placePlaced ? 'bet-placed' : ''}`}>PLACE</button>
                      <button onClick={() => sendAction({ type: 'PLACE_BET', horse, betType: 'show' })} disabled={!!showPlaced} className={`player-bet-btn bet-show ${showPlaced ? 'bet-placed' : ''}`}>SHOW</button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      {pd?.phase === 'RACE_RESULTS' && (
        <div className="player-waiting" style={{ gap: '0.75rem' }}>
          {hd.finishers && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              {hd.finishers.map((f: string, i: number) => (
                <span key={f} style={{ background: 'rgba(250,204,21,0.12)', border: '2px solid var(--party-yellow)', color: 'var(--party-yellow)', borderRadius: '10px', padding: '0.35rem 0.75rem', fontWeight: 900 }}>
                  {['🥇 #1', '🥈 #2', '🥉 #3'][i] || `#${i + 1}`} Horse {f}
                </span>
              ))}
            </div>
          )}
          <div style={{ fontFamily: 'var(--party-font-display)', fontWeight: 900, fontSize: '2.5rem', color: pd.net > 0 ? 'var(--party-green)' : pd.net < 0 ? 'var(--party-red)' : '#fff' }}>
            {pd.net > 0 ? `+$${pd.net}` : pd.net < 0 ? `-$${Math.abs(pd.net)}` : 'EVEN'}
          </div>
          <div style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.4rem' }}>Balance: ${pd.money}</div>
        </div>
      )}
    </>
  );
}
