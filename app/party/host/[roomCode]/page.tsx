'use client';
import { useState, useEffect, use, useRef, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { shareResultsCard } from '@/components/party/resultsCard';
import { GAME_TITLES, ReactionLayer, ScoreTicker, SoundBar, TitleCard, useImmersive, useShowDirector } from '@/components/party/HostShow';
import { HowToPlayModal, ShareInviteButton } from '@/components/party/PhoneExtras';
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
import { GAME_CATALOG, ROUND_PICKER, gameLabel } from '@/lib/party/catalog';
import { BOT_LEVELS, SPEED_CLASS_META, defaultKartLaps, speedClassLabel } from '@/lib/party/kart-shared';
import { GAME_GUIDES } from '@/lib/party/guides';
import { GameType } from '@/lib/party/types';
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

/** QR code that opens the join page with this room's code filled in. */
function JoinQrCode({ roomCode }: { roomCode: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = `${window.location.origin}/party?code=${roomCode}`;
    QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: '#0b0b12', light: '#ffffff' } })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [roomCode]);
  if (!src) return null;
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', background: '#fff', padding: '0.6rem', borderRadius: '14px' }}>
      <img src={src} alt={`Scan to join room ${roomCode}`} width={140} height={140} />
      <span style={{ color: '#0b0b12', fontWeight: 800, fontSize: '0.8rem' }}>Scan to join</span>
    </div>
  );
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
  const handleSetQuipRounds = (rs: number) => sendAction({ type: 'SET_QUIP_ROUNDS', rounds: rs });

  // Themed prompt packs (Ready Set Bet has no prompts, so it doesn't show them).
  const [packs, setPacks] = useState<{ id: string; name: string; emoji: string; counts: Record<string, number> }[]>([]);
  useEffect(() => {
    fetch('/api/party/packs').then(r => r.json()).then(d => { if (d.success) setPacks(d.packs); }).catch(() => {});
  }, []);
  const activePacks: string[] = state?.settings?.packs?.length ? state.settings.packs : ['classic'];
  const togglePack = (id: string) => {
    const next = activePacks.includes(id) ? activePacks.filter(p => p !== id) : [...activePacks, id];
    if (next.length) sendAction({ type: 'SET_PACKS', packs: next });
  };
  const PACK_LIST_KEY: Record<string, string> = {
    'quip-clash': 'quipClash', 'the-faker': 'theFaker', 'bracket-battles': 'bracketBattles', 'trivia-death': 'triviaQuestions',
    'spyfall': 'spyfallLocations', 'herd-mentality': 'herdMentality', 'wavelength': 'wavelengthSpectrums', 'bluff-clash': 'bluffFacts', 'emoji-telephone': 'emojiTelephone', 'clue-crew': 'clueCrewWords',
  };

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
      {!kartRacing && <div className="host-topbar party-content">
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
        {state.phase === 'LOBBY' && (
          <div className="host-lobby phase-enter">
            <div className="host-lobby-title">Waiting for players...</div>
            <p className="host-lobby-subtitle">
              {state.playerOrder.length}/16 players{state.playerOrder.length >= 16 ? ' (full — others can join the audience)' : ''} · join at <strong>{typeof window !== 'undefined' ? window.location.host : ''}/party</strong> with code <strong>{state.roomCode}</strong>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', margin: '0 0 0.75rem' }}>
              <JoinQrCode roomCode={state.roomCode} />
              <ShareInviteButton roomCode={state.roomCode} />
            </div>

            {(() => {
              const guide = GAME_GUIDES[state.gameType as GameType];
              if (!guide) return null;
              return (
                <div className="party-card" style={{ maxWidth: '720px', margin: '0 auto 0.9rem', padding: '0.75rem 1.1rem', textAlign: 'left' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--party-cyan)' }}>
                      🕹️ How to Play {guide.name} ({guide.players} · {guide.rounds})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRulesModal(true)}
                      style={{ background: 'rgba(6, 182, 212, 0.15)', border: '1px solid rgba(6, 182, 212, 0.45)', borderRadius: '999px', color: 'var(--party-cyan)', fontSize: '0.78rem', fontWeight: 800, padding: '0.25rem 0.75rem', cursor: 'pointer' }}
                    >
                      ❓ Scoring &amp; All Games
                    </button>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '1rem', marginBottom: '0.4rem' }}>🎯 {guide.goal}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.5rem', fontSize: '0.88rem', color: 'var(--party-text-muted)' }}>
                    {guide.steps.map((s, idx) => (
                      <div key={idx} style={{ background: 'rgba(255,255,255,0.03)', borderRadius: '8px', padding: '0.45rem 0.65rem' }}>
                        <strong style={{ color: 'var(--party-cyan)' }}>{idx + 1}.</strong> {s}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
            <div className="host-players-grid">
              {state.playerOrder.map((pid: string) => state.players[pid]).filter(Boolean).map((p: any) => (
                <div key={p.id} className="host-player-card" style={{ opacity: p.connected ? 1 : 0.45 }} title={p.connected ? 'Connected' : 'Disconnected'}>
                  <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '4px', background: p.avatarColor }} />
                  <button
                    onClick={() => sendAction({ type: 'KICK_PLAYER', targetId: p.id })}
                    aria-label={`Remove ${p.name}`}
                    title={`Remove ${p.name}`}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'transparent', border: 'none', color: 'var(--party-text-muted)', cursor: 'pointer', fontSize: '0.9rem' }}
                  >✕</button>
                  <div className="host-player-avatar" style={{ border: `3px solid ${p.avatarColor}`, color: p.avatarColor, fontSize: p.avatar ? '2.2rem' : undefined }}>{p.avatar || p.name.charAt(0)}</div>
                  <div className="host-player-name">{p.name}</div>
                  {p.score > 0 && (
                    <div style={{ fontSize: '0.85rem', fontWeight: 900, color: 'var(--party-yellow)', marginTop: '0.25rem' }}>
                      🏆 {p.score.toLocaleString()} pts
                    </div>
                  )}
                  {!p.connected && <div style={{ fontSize: '0.7rem', color: 'var(--party-text-muted)' }}>reconnecting…</div>}
                </div>
              ))}
            </div>

            {Object.values(state.players).some((p: any) => p.score > 0) && (
              <div className="party-card" style={{ maxWidth: '640px', margin: '1.5rem auto 0', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--party-yellow)' }}>🏆 Session Leaderboard</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, marginTop: '0.2rem' }}>
                    {seated
                      .sort((a: any, b: any) => b.score - a.score)
                      .slice(0, 4)
                      .map((p: any, i: number) => `${['🥇', '🥈', '🥉', '4.'][i]} ${p.name} (${p.score.toLocaleString()})`)
                      .join('  ·  ')}
                  </div>
                </div>
                <button
                  onClick={() => sendAction({ type: 'RESET_SCORES' })}
                  className="party-btn party-btn-outline party-btn-inline"
                  style={{ fontSize: '0.85rem', padding: '0.45rem 0.9rem', borderColor: 'rgba(250,204,21,0.45)', color: 'var(--party-yellow)' }}
                >
                  🔄 Reset Scores
                </button>
              </div>
            )}
            
            {ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER] && (
              <div style={{ marginTop: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
                <span style={{ fontWeight: 'bold' }}>Rounds to play:</span>
                {ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER]!.options.map(r => {
                  const activeRounds = state.settings?.rounds ?? state.gameData?.targetRounds ?? ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER]!.fallback;
                  return (
                    <button key={r} onClick={() => handleSetQuipRounds(r)}
                      style={{ background: activeRounds === r ? 'var(--party-yellow)' : 'transparent', color: activeRounds === r ? '#000' : '#fff', border: '2px solid var(--party-yellow)', padding: '0.4rem 1rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            )}

            {state.gameType === 'kart-clash' && (() => {
              const format = state.gameData?.format || (state.playerOrder.length > 8 ? 'tournament' : 'grand-prix');
              const totalRaces = state.gameData?.totalRaces || 3;
              const heatSize = state.gameData?.heatSize || 4;
              const aiBots = state.gameData?.aiBots !== false;
              const speedClass = state.gameData?.speedClass || '150cc';
              const itemsMode = state.gameData?.itemsMode || 'normal';
              const laps = state.gameData?.laps ?? defaultKartLaps(speedClass);
              const botLevel = state.gameData?.botLevel || 'normal';

              return (
                <div className="party-card" style={{ maxWidth: 'min(820px, 100%)', boxSizing: 'border-box', margin: '1.5rem auto 0', padding: '1.1rem clamp(0.7rem, 3vw, 1.4rem)', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                  {/* Format Selector */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontWeight: 800, color: 'var(--party-cyan)' }}>🏁 Race Format:</span>
                    {[
                      { id: 'grand-prix', label: '🏆 Grand Prix' },
                      { id: 'tournament', label: '🔥 Tournament Heats' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => sendAction({ type: 'SET_KART_CONFIG', format: opt.id })}
                        style={{
                          background: format === opt.id ? 'var(--party-cyan)' : 'transparent',
                          color: format === opt.id ? '#0b0b12' : '#fff',
                          border: '2px solid var(--party-cyan)',
                          padding: '0.45rem 1rem',
                          borderRadius: '10px',
                          fontWeight: 900,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Speed Class & Item Mode */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center', justifyContent: 'center' }}>
                    {/* Speed Class */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.85rem', color: 'var(--party-yellow)' }}>⚡ Engine:</span>
                      {[
                        { id: '50cc', label: `${SPEED_CLASS_META['50cc'].emoji} ${speedClassLabel('50cc')}` },
                        { id: '100cc', label: `${SPEED_CLASS_META['100cc'].emoji} ${speedClassLabel('100cc')}` },
                        { id: '150cc', label: `${SPEED_CLASS_META['150cc'].emoji} ${speedClassLabel('150cc')}` },
                        { id: '200cc', label: `${SPEED_CLASS_META['200cc'].emoji} ${speedClassLabel('200cc')}` },
                      ].map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => sendAction({ type: 'SET_KART_CONFIG', speedClass: sc.id })}
                          style={{
                            background: speedClass === sc.id ? 'var(--party-yellow)' : 'transparent',
                            color: speedClass === sc.id ? '#000' : '#fff',
                            border: '1.5px solid var(--party-yellow)',
                            padding: '0.25rem 0.6rem',
                            borderRadius: '8px',
                            fontWeight: 900,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>

                    {/* Item Mode */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.85rem', color: 'var(--party-pink)' }}>🎁 Items:</span>
                      {[
                        { id: 'normal', label: 'Normal' },
                        { id: 'frantic', label: 'Frantic 💥' },
                        { id: 'shells-only', label: 'Combat 🎯' },
                        { id: 'pure', label: 'Pure 🏎️' },
                      ].map((im) => (
                        <button
                          key={im.id}
                          type="button"
                          onClick={() => sendAction({ type: 'SET_KART_CONFIG', itemsMode: im.id })}
                          style={{
                            background: itemsMode === im.id ? 'var(--party-pink)' : 'transparent',
                            color: itemsMode === im.id ? '#fff' : '#cbd5e1',
                            border: '1.5px solid var(--party-pink)',
                            padding: '0.25rem 0.6rem',
                            borderRadius: '8px',
                            fontWeight: 900,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          {im.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cup Races / Heat Size & AI Bots */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center', justifyContent: 'center' }}>
                    {format === 'grand-prix' ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Cup Races:</span>
                        {[1, 2, 3, 4, 6].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => sendAction({ type: 'SET_KART_CONFIG', totalRaces: r })}
                            style={{
                              background: totalRaces === r ? 'var(--party-yellow)' : 'transparent',
                              color: totalRaces === r ? '#000' : '#fff',
                              border: '2px solid var(--party-yellow)',
                              padding: '0.35rem 0.8rem',
                              borderRadius: '8px',
                              fontWeight: 900,
                              cursor: 'pointer',
                            }}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Racers per Heat:</span>
                        {[2, 4, 8].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => sendAction({ type: 'SET_KART_CONFIG', heatSize: sz })}
                            style={{
                              background: heatSize === sz ? 'var(--party-yellow)' : 'transparent',
                              color: heatSize === sz ? '#000' : '#fff',
                              border: '2px solid var(--party-yellow)',
                              padding: '0.35rem 0.8rem',
                              borderRadius: '8px',
                              fontWeight: 900,
                              cursor: 'pointer',
                            }}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => sendAction({ type: 'SET_KART_CONFIG', aiBots: !aiBots })}
                      style={{
                        background: aiBots ? 'rgba(34,197,94,0.2)' : 'transparent',
                        color: aiBots ? '#4ade80' : 'var(--party-text-muted)',
                        border: `2px solid ${aiBots ? '#22c55e' : 'var(--party-border)'}`,
                        padding: '0.35rem 0.9rem',
                        borderRadius: '8px',
                        fontWeight: 900,
                        cursor: 'pointer',
                      }}
                    >
                      🤖 AI Bots Fill: {aiBots ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>🏁 Laps:</span>
                      {[2, 3, 5].map((n) => (
                        <button key={n} type="button" className="party-chip" aria-pressed={laps === n} onClick={() => sendAction({ type: 'SET_KART_CONFIG', laps: n })}>{n}</button>
                      ))}
                    </div>
                    {aiBots && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>🤖 Bots:</span>
                        {Object.entries(BOT_LEVELS).map(([id, lvl]) => (
                          <button key={id} type="button" className="party-chip" aria-pressed={botLevel === id} onClick={() => sendAction({ type: 'SET_KART_CONFIG', botLevel: id })}>{lvl.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {state.settings?.study && state.gameType === 'trivia-death' && (
              <div style={{ textAlign: 'center', margin: '1rem auto', padding: '0.75rem 1rem', maxWidth: '560px', border: '2px solid var(--party-green)', borderRadius: '14px' }}>
                <div style={{ fontWeight: 900 }}>🩺 Study edition: {state.settings.study.count} of your own questions, {state.settings.study.seconds} seconds each</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--party-text-muted)', marginTop: '0.25rem' }}>If you’re signed in on your phone when you play, your answers go in your miss bank.</div>
                <button onClick={() => sendAction({ type: 'CLEAR_STUDY_DECK' })} style={{ marginTop: '0.5rem', background: 'transparent', color: 'var(--party-text-muted)', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}>Use the regular questions instead</button>
              </div>
            )}

            {!(state.settings?.study && state.gameType === 'trivia-death') && packs.length > 1 && PACK_LIST_KEY[state.gameType] && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center', alignItems: 'center', margin: '1rem 0' }}>
                <span style={{ fontWeight: 'bold' }}>Prompt packs:</span>
                {packs.map(p => {
                  const on = activePacks.includes(p.id);
                  const size = p.counts[PACK_LIST_KEY[state.gameType]] || 0;
                  return (
                    <button key={p.id} onClick={() => togglePack(p.id)} aria-pressed={on} disabled={size === 0 && !on}
                      title={`${size} prompts for this game`}
                      style={{ background: on ? 'var(--party-purple, #7c3aed)' : 'transparent', color: '#fff', border: '2px solid var(--party-purple-lt)', padding: '0.4rem 0.9rem', borderRadius: '999px', fontWeight: 'bold', cursor: 'pointer', opacity: size === 0 && !on ? 0.4 : 1 }}>
                      {on ? '✓ ' : ''}{p.emoji} {p.name} <span style={{ opacity: 0.6, fontWeight: 500 }}>({size})</span>
                    </button>
                  );
                })}
              </div>
            )}

            {state.startBlocked ? (
              <p className="text-center mt-4" role="status" style={{ color: 'var(--party-yellow)', fontWeight: 800, maxWidth: 640, margin: '1rem auto 0' }}>⚠️ {state.startBlocked}</p>
            ) : state.playerOrder.length >= currentMeta.minPlayers ? (
              <div className="center-stack mt-4"><button onClick={() => sendAction({ type: 'START_GAME' })} className="party-btn party-btn-primary party-btn-huge">Start Game! 🎮</button></div>
            ) : (
              <p className="text-muted text-center mt-4">Need at least {currentMeta.minPlayers} players to start</p>
            )}

            <div style={{ marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1.1rem' }}>
              <div style={{ fontSize: '0.9rem', color: 'var(--party-text-muted)', marginBottom: '1rem' }}>Change Game:</div>
              <GameSwitcher current={state.gameType} playerCount={seated.length} onPick={handleSwitch} />
            </div>
          </div>
        )}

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
