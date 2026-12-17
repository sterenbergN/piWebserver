'use client';
import { useState, useEffect, use, useRef, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { shareResultsCard } from '@/components/party/resultsCard';
import { GAME_TITLES, ReactionLayer, ScoreTicker, SoundBar, TitleCard, useImmersive, useShowDirector } from '@/components/party/HostShow';
import { HowToPlayModal } from '@/components/party/PhoneExtras';
import TvLobby, { ControllerQrButton } from '@/components/party/TvLobby';
import KartClashHostView from '@/components/party/KartClashHostView';
import { DebateDuelHost } from '@/components/party/DebateDuelViews';
import { ClueCrewHost } from '@/components/party/ClueCrewViews';
import { EmojiText } from '@/components/party/games/shared';
import { QuipClashHost } from '@/components/party/games/QuipClashViews';
import { FakerHost } from '@/components/party/games/FakerViews';
import { TriviaDeathHost } from '@/components/party/games/TriviaDeathViews';
import { BracketBattlesHost } from '@/components/party/games/BracketBattlesViews';
import { ReadySetBetHost } from '@/components/party/games/ReadySetBetViews';
import { SpyfallHost } from '@/components/party/games/SpyfallViews';
import { HerdMentalityHost } from '@/components/party/games/HerdMentalityViews';
import { WavelengthHost } from '@/components/party/games/WavelengthViews';
import { BluffClashHost } from '@/components/party/games/BluffClashViews';
import { EmojiTelephoneHost } from '@/components/party/games/EmojiTelephoneViews';
import { GameSwitcher } from '@/components/party/GamePicker';
import { GAME_CATALOG, gameLabel } from '@/lib/party/catalog';
import { gameStandings, ordinal } from '@/lib/party/awards';
import { useAutoAdvanceFallback, usePartyStream } from '@/components/party/usePartyStream';

function useCountdown(timerStart?: number, timerDuration?: number, pausedAt?: number) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!timerStart || !timerDuration) { setSecondsLeft(null); return; }
    if (pausedAt) { setSecondsLeft(Math.max(0, timerDuration - (pausedAt - timerStart) / 1000)); return; }
    const tick = () => {
      const elapsed = (Date.now() - timerStart) / 1000;
      // A timer can start in the future (a title card first): never read more than its length.
      setSecondsLeft(Math.min(timerDuration, Math.max(0, timerDuration - elapsed)));
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [timerStart, timerDuration, pausedAt]);
  const pct = (timerStart && timerDuration && secondsLeft !== null)
    ? (secondsLeft / timerDuration) * 100 : 100;
  return { secondsLeft, pct };
}

function QuitDialog({
  isPlaying,
  onEndToLobby,
  onCloseRoom,
  onCancel,
}: {
  isPlaying: boolean;
  onEndToLobby: () => void;
  onCloseRoom: () => void;
  onCancel: () => void;
}) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', backdropFilter: 'blur(8px)' }}>
      <div style={{ background: 'var(--party-surface)', border: '2px solid rgba(239,68,68,0.5)', borderRadius: '24px', padding: '2.5rem', maxWidth: '440px', width: '100%', textAlign: 'center', boxShadow: '0 0 60px rgba(239,68,68,0.3)' }}>
        <div style={{ fontSize: '3rem', marginBottom: '0.75rem' }}>🚪</div>
        <h2 style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.75rem', marginBottom: '0.5rem' }}>
          {isPlaying ? 'Leave or End Game?' : 'Close Room?'}
        </h2>
        <p style={{ color: 'var(--party-text-muted)', fontFamily: 'var(--party-font-body)', marginBottom: '1.5rem' }}>
          {isPlaying
            ? 'Return everyone to the room lobby to pick another game, or close the room completely for all devices.'
            : 'Closing the room will disconnect all players and audience members.'}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {isPlaying && (
            <button onClick={onEndToLobby} className="party-btn party-btn-primary">
              ↩ Return to Room Lobby
            </button>
          )}
          <button onClick={onCloseRoom} className="party-btn" style={{ background: 'var(--party-red)', color: '#fff' }}>
            🚪 Close Room &amp; Exit
          </button>
          <button onClick={onCancel} className="party-btn party-btn-outline">
            {isPlaying ? 'Keep Playing' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PostGameOptions({ gameType, playerCount, onPlayAgain, onSwitch, onCloseRoom, onResetScores, hasScores }: {
  gameType: string; playerCount: number; onPlayAgain: () => void; onSwitch: (g: string) => void; onCloseRoom: () => void; onResetScores?: () => void; hasScores?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%', maxWidth: '480px', padding: '0.5rem 0' }}>
      <button onClick={onPlayAgain} className="party-btn party-btn-primary" style={{ fontSize: '1.3rem', padding: '1.2rem' }}>🔁 Play Again</button>
      <GameSwitcher current={gameType} playerCount={playerCount} onPick={onSwitch} />
      {hasScores && onResetScores && (
        <button onClick={onResetScores} className="party-btn party-btn-outline" style={{ fontSize: '0.95rem', borderColor: 'rgba(250,204,21,0.45)', color: 'var(--party-yellow)' }}>
          🔄 Reset Session Scores
        </button>
      )}
      <button onClick={onCloseRoom} className="party-btn party-btn-outline" style={{ fontSize: '1.1rem', borderColor: 'rgba(239,68,68,0.45)', color: 'var(--party-red)' }}>🚪 Close Room &amp; Exit</button>
    </div>
  );
}

const HOST_GAME_META = Object.fromEntries(
  GAME_CATALOG.map((g) => [g.id, { name: gameLabel(g), color: g.color, minPlayers: g.minPlayers }]),
) as Record<string, { name: string; color: string; minPlayers: number }>;

export default function HostPage({ params }: { params: Promise<{ roomCode: string }> }) {
  const { roomCode } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();
  const hostId = searchParams.get('hostId');

  const [state, setState] = useState<any>(null);
  const [error, setError] = useState('');
  const [showQuitDialog, setShowQuitDialog] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const closingRef = useRef(false);
  const phaseRef = useRef('');
  const [reactions, setReactions] = useState<any[] | undefined>(undefined);

  const { secondsLeft, pct } = useCountdown(state?.hostData?.timerStart, state?.hostData?.timerDuration, state?.paused?.at);
  useImmersive('party-tv');
  const show = useShowDirector(state, secondsLeft);

  const sendAction = useCallback(async (action: any): Promise<boolean> => {
    try {
      const res = await fetch('/api/party/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, playerId: hostId, action }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }, [roomCode, hostId]);

  useEffect(() => { if (!hostId) setError('Missing host token.'); }, [hostId]);
  const { reconnecting, epoch } = usePartyStream(hostId ? `/api/party/stream/host?roomCode=${roomCode}&hostId=${hostId}` : null, {
    onData: (data) => {
      if (data.error) {
        if (closingRef.current) return;
        try { localStorage.removeItem('partyLastHosted'); } catch { /* ignore */ }
        setError(data.error);
        return;
      }
      phaseRef.current = data.phase;
      setState(data);
      setReactions(data.reactions);
    },
    // Reactions come on their own, without a room save behind them.
    events: { reactions: (list) => setReactions(list) },
  });

  // The server fires timed phases itself; this is the fallback (retried, and re-armed on reconnect).
  useAutoAdvanceFallback(state?.hostData?.autoAdvanceAt, state?.hostData?.autoAdvanceAction, sendAction, { epoch });

  const handleEndToLobby = () => { setShowQuitDialog(false); sendAction({ type: 'QUIT_GAME' }); };
  const handleCloseRoom = async () => {
    closingRef.current = true;
    setShowQuitDialog(false);
    try {
      await sendAction({ type: 'CLOSE_ROOM' });
    } catch { /* navigate anyway */ }
    try {
      localStorage.removeItem('partyLastHosted');
      localStorage.removeItem(`host_${roomCode}`);
    } catch { /* ignore */ }
    router.push('/party');
  };
  const handleSwitch = (g: string) => sendAction({ type: 'SWITCH_GAME', gameType: g });
  const handlePlayAgain = () => sendAction({ type: 'PLAY_AGAIN' });
  const isPlaying = state && state.phase !== 'LOBBY' && state.phase !== 'FINAL_RESULTS';
  const skipAction = state?.gameType === 'kart-clash' && state?.phase === 'RACING'
    ? 'FINISH_KART_RACE'
    : state?.hostData?.autoAdvanceAction;
  const canSkip = isPlaying && skipAction && skipAction !== 'RACE_TICK';
  const canPause = isPlaying && (state?.paused || state?.pausable);
  // The race takes over the whole screen, so the usual top bar and score strip step aside
  const kartRacing = state?.gameType === 'kart-clash' && state?.phase === 'RACING';
  const currentMeta = HOST_GAME_META[state?.gameType] || HOST_GAME_META['quip-clash'];
  const gameColor = currentMeta.color;
  const gameName = currentMeta.name;

  // Players who left mid-game stay in state (for names in results) but drop out of status grids.
  const seated = state ? (Object.values(state.players) as any[]).filter((p) => !p.left) : [];

  if (error) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--party-bg)', padding: '2rem' }}>
      <div style={{ background: 'rgba(239,68,68,0.15)', border: '2px solid var(--party-red)', borderRadius: '20px', padding: '3rem', textAlign: 'center', maxWidth: '480px' }}>
        <h2 style={{ color: 'var(--party-red)', fontSize: '1.75rem', marginBottom: '0.75rem' }}>Connection Lost</h2>
        <p>{error}</p>
        <button onClick={() => router.push('/party')} className="party-btn party-btn-outline party-btn-inline">← Back to Lobby</button>
      </div>
    </div>
  );

  if (!state) return <div style={{ minHeight: '100vh', background: 'var(--party-bg)' }}></div>;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--party-bg)', position: 'relative' }}>
      <div className="party-bg"><div className="party-bg-orb party-bg-orb-1" /><div className="party-bg-orb party-bg-orb-2" /></div>

      {showQuitDialog && (
        <QuitDialog
          isPlaying={!!isPlaying}
          onEndToLobby={handleEndToLobby}
          onCloseRoom={handleCloseRoom}
          onCancel={() => setShowQuitDialog(false)}
        />
      )}
      {showRulesModal && (
        <HowToPlayModal
          initialGameType={state.gameType}
          onClose={() => setShowRulesModal(false)}
          onAction={!isPlaying ? (g) => { if (g !== state.gameType) handleSwitch(g); } : undefined}
          actionLabel={!isPlaying ? 'Switch to This Game 🎮' : undefined}
        />
      )}
      {show.card && <TitleCard card={show.card} color={GAME_TITLES[state.gameType]?.color} />}
      <ReactionLayer reactions={reactions} players={state.players} />
      {isPlaying && !kartRacing && <ScoreTicker players={state.players} order={state.playerOrder} />}

      {/* Top bar */}
      {!kartRacing && state.phase !== 'LOBBY' && <div className="host-topbar party-content">
        <div>
          <div className={`host-topbar-game text-${gameColor}`}>{gameName}</div>
          {state.hostData?.totalRounds && (
            <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)', marginTop: '0.2rem' }}>
              Round {state.hostData.round} of {state.hostData.totalRounds}
            </div>
          )}
        </div>

        <div style={{ textAlign: 'center' }}>
          <div className="host-room-code-label">Room Code</div>
          <div className="host-room-code-badge">{state.roomCode}</div>
          <div className="host-room-code-label" style={{ marginTop: '0.3rem' }}>
            {typeof window !== 'undefined' ? window.location.host : ''}/party
          </div>
          {state.audienceSize > 0 && (
            <div style={{ fontSize: '0.8rem', color: 'var(--party-cyan)', fontWeight: 800, marginTop: '0.3rem' }}>👀 {state.audienceSize} in the audience</div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button
              onClick={() => setShowRulesModal(true)}
              title="How to Play & Scoring"
              style={{ background: 'rgba(6, 182, 212, 0.15)', border: '2px solid rgba(6, 182, 212, 0.45)', borderRadius: '12px', color: 'var(--party-cyan)', fontWeight: 800, padding: '0.6rem 1rem', cursor: 'pointer' }}
            >
              ❓ How to Play
            </button>
            <ControllerQrButton state={state} />
            {canPause && (
              <button
                onClick={() => sendAction({ type: state.paused ? 'RESUME_GAME' : 'PAUSE_GAME' })}
                title={state.paused ? 'Start the clock again' : 'Stop the clock to talk something through'}
                style={{ background: state.paused ? 'var(--party-yellow)' : 'rgba(255,255,255,0.1)', border: `2px solid ${state.paused ? 'var(--party-yellow)' : 'var(--party-border)'}`, borderRadius: '12px', color: state.paused ? '#000' : 'var(--party-text)', fontWeight: 800, padding: '0.6rem 1rem', cursor: 'pointer' }}
              >
                {state.paused ? '▶️ Resume' : '⏸️ Pause'}
              </button>
            )}
            {canSkip && (
              <button
                onClick={() => sendAction({ type: skipAction })}
                title="Skip current timer or advance to next step"
                style={{ background: 'rgba(255,255,255,0.1)', border: '2px solid var(--party-border)', borderRadius: '12px', color: 'var(--party-text)', fontWeight: 800, padding: '0.6rem 1rem', cursor: 'pointer' }}
              >
                ⏭️ Skip
              </button>
            )}
            <button
              onClick={() => setShowQuitDialog(true)}
              style={{ background: 'rgba(239,68,68,0.15)', border: '2px solid rgba(239,68,68,0.4)', borderRadius: '12px', color: 'var(--party-red)', fontWeight: 800, padding: '0.6rem 1.25rem', cursor: 'pointer' }}
            >
              {isPlaying ? '🚪 End / Leave' : '🚪 Close Room'}
            </button>
          </div>
          <SoundBar prefs={show.prefs} setPrefs={show.setPrefs} soundOn={show.soundOn} enableSound={show.enableSound} />
        </div>
      </div>}

      {reconnecting && (
        <div role="status" className="party-content" style={{ position: 'fixed', top: '0.75rem', left: '50%', transform: 'translateX(-50%)', zIndex: 60, background: 'var(--party-yellow)', color: '#000', fontWeight: 800, borderRadius: '999px', padding: '0.35rem 1.1rem', boxShadow: '0 4px 18px rgba(0,0,0,0.4)' }}>
          📡 Reconnecting to the room…
        </div>
      )}
      {state.paused && (
        <div className="party-paused party-content" role="status">
          <strong>⏸️ Paused</strong>
          <span>Take your time. The clock picks up where it stopped.</span>
        </div>
      )}

      <div className="host-stage party-content">
        {/* ===== LOBBY ===== */}
        {state.phase === 'LOBBY' && <TvLobby state={state} sendAction={sendAction} show={show} onRequestQuit={() => setShowQuitDialog(true)} onShowRules={() => setShowRulesModal(true)} />}

        {/* ===== QUIP CLASH ===== */}
        {state.gameType === 'quip-clash' && <QuipClashHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />}

        {/* ===== DEBATE DUEL ===== */}
        {state.gameType === 'debate-duel' && (
          <DebateDuelHost state={state} secondsLeft={secondsLeft} pct={pct} />
        )}

        {/* ===== CLUE CREW ===== */}
        {state.gameType === 'clue-crew' && ['TEAMS', 'CLUE', 'GUESSING', 'TURN_RESULT', 'GAME_OVER'].includes(state.phase) && (
          <ClueCrewHost state={state} secondsLeft={secondsLeft} pct={pct} sendAction={sendAction} />
        )}

        {/* ===== FAKER ===== */}
        {state.gameType === 'the-faker' && <FakerHost state={state} pct={pct} />}

        {/* ===== TRIVIA DEATH — MURDER HOTEL ===== */}

        {state.gameType === 'trivia-death' && <TriviaDeathHost state={state} secondsLeft={secondsLeft} pct={pct} />}



        {/* ===== BRACKET BATTLES ===== */}
        {state.gameType === 'bracket-battles' && <BracketBattlesHost state={state} secondsLeft={secondsLeft} pct={pct} />}

        {/* ===== READY SET BET ===== */}
        {state.gameType === 'ready-set-bet' && <ReadySetBetHost state={state} />}

        {/* ===== SPYFALL ===== */}
        {state.gameType === 'spyfall' && <SpyfallHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />}

        {/* ===== HERD MENTALITY ===== */}
        {state.gameType === 'herd-mentality' && <HerdMentalityHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} sendAction={sendAction} />}

        {/* ===== WAVELENGTH ===== */}
        {state.gameType === 'wavelength' && <WavelengthHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />}

        {/* ===== BLUFF CLASH ===== */}
        {state.gameType === 'bluff-clash' && <BluffClashHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />}

        {/* ===== EMOJI TELEPHONE ===== */}
        {state.gameType === 'emoji-telephone' && <EmojiTelephoneHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />}

        {/* ===== KART CLASH ===== */}
        {state.gameType === 'kart-clash' && (state.phase === 'HEAT_SETUP' || state.phase === 'TRACK_VOTE' || state.phase === 'RACING' || state.phase === 'RACE_RESULTS') && (
          <KartClashHostView
            state={state}
            roomCode={roomCode}
            secondsLeft={secondsLeft}
            pct={pct}
            sendAction={sendAction}
            soundPrefs={show.prefs}
            setSoundPrefs={show.setPrefs}
            onEnableSound={show.unlockSoundQuietly}
            onRequestQuit={() => setShowQuitDialog(true)}
          />
        )}

        {state.audienceVote && !kartRacing && (
          <div style={{ position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 5, background: 'rgba(6,182,212,0.15)', border: '2px solid var(--party-cyan)', borderRadius: '999px', padding: '0.4rem 1rem', color: 'var(--party-cyan)', fontWeight: 800, fontSize: '0.9rem' }}>
            👀 Audience voting · {state.audienceVote.voteCount} vote{state.audienceVote.voteCount === 1 ? '' : 's'}
          </div>
        )}

        {/* ===== FINAL RESULTS ===== */}
        {state.phase === 'FINAL_RESULTS' && (
          <div className="center-stack phase-enter">
            {(() => {
              // This game's points decide the podium; the session's running total is the second line.
              const standings = gameStandings(state.players, state.playerOrder, state.gameData?.baseScores);
              const byId = (id: string) => state.players[id];
              const podium = [standings[1], standings[0], standings[2]];
              const nameOf = (pid: string) => state.players[pid]?.name || '?';
              const hasSession = standings.some((r) => r.total !== r.points);
              const medal = (place: number) => ['🥇', '🥈', '🥉'][place - 1] || ordinal(place);
              return (
                <>
                  <div className="host-leaderboard-title" style={{ marginBottom: '0.35rem' }}><EmojiText text={`🏆 ${gameName.replace(/^\S+\s/, '')} Results`} /></div>
                  {hasSession && (
                    <p className="text-muted" style={{ marginBottom: '1.25rem', fontSize: '0.95rem' }}>
                      Points from this game. Session totals carry over to the next one.
                    </p>
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
                    {podium.map((row, i) => {
                      if (!row) return null;
                      const p = byId(row.id);
                      const height = [180, 130, 100][Math.min(row.place, 3) - 1];
                      return (
                        <div key={row.id} style={{ textAlign: 'center', width: 175 }}>
                          <div style={{ fontSize: '2.5rem' }}>{medal(row.place)}</div>
                          <div style={{ fontWeight: 900, fontSize: '1.2rem', color: p.avatarColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.avatar ? `${p.avatar} ` : ''}{p.name}</div>
                          <div style={{ height, background: p.avatarColor, opacity: 0.85, borderRadius: '12px 12px 0 0', marginTop: '0.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', paddingTop: '0.75rem', color: '#0b0b12', fontWeight: 900, fontSize: '1.4rem' }} data-podium-slot={i}>
                            <div>{row.points.toLocaleString()}</div>
                            {hasSession && (
                              <div style={{ fontSize: '0.8rem', opacity: 0.8, marginTop: '0.15rem' }}>
                                {row.total.toLocaleString()} total
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {standings.length > 3 && (
                    <div style={{ color: 'var(--party-text-muted)', marginBottom: '1.5rem', textAlign: 'center' }}>
                      {standings.slice(3).map((r) => `${ordinal(r.place)} ${nameOf(r.id)} (${r.points.toLocaleString()}${hasSession ? ` · ${r.total.toLocaleString()} total` : ''})`).join('  ·  ')}
                    </div>
                  )}
                  {state.awards?.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', width: '100%', maxWidth: 900, marginBottom: '1.5rem' }}>
                      {state.awards.map((a: any) => (
                        <div key={a.title} className="host-player-card" style={{ textAlign: 'left', padding: '1rem' }}>
                          <div style={{ fontSize: '1.8rem' }}>{a.emoji}</div>
                          <div style={{ fontWeight: 900 }}>{a.title}</div>
                          <div style={{ color: 'var(--party-yellow)', fontWeight: 800 }}>{a.playerIds.map(nameOf).join(' & ')}</div>
                          <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)' }}>{a.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {state.audienceLeaders?.length > 0 && (
                    <div style={{ color: 'var(--party-cyan)', fontWeight: 800, marginBottom: '1.5rem' }}>
                      👀 Audience MVP: {state.audienceLeaders.map((a: any) => `${a.name} (${a.score})`).join(', ')}
                    </div>
                  )}
                  <button className="party-btn party-btn-outline party-btn-inline" style={{ marginBottom: '1.5rem' }} onClick={() => shareResultsCard({
                    gameName: gameName.replace(/^\S+\s/, ''),
                    roomCode: state.roomCode,
                    standings: standings.map((r) => ({ name: nameOf(r.id), score: r.points, total: hasSession ? r.total : undefined, place: r.place, color: byId(r.id).avatarColor })),
                    awards: (state.awards || []).map((a: any) => ({ emoji: a.emoji, title: a.title, detail: a.detail, names: a.playerIds.map(nameOf) })),
                  })}>📸 Save results image</button>
                </>
              );
            })()}
            <PostGameOptions
              playerCount={seated.length}
              gameType={state.gameType}
              onPlayAgain={handlePlayAgain}
              onSwitch={handleSwitch}
              onCloseRoom={handleCloseRoom}
              hasScores={Object.values(state.players).some((p: any) => p.score > 0)}
              onResetScores={() => sendAction({ type: 'RESET_SCORES' })}
            />
          </div>
        )}
      </div>
    </div>
  );
}
