'use client';
import { useState, useEffect, use, useRef, useCallback } from 'react';
import { localToday } from '@/lib/habits/dates';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { shareResultsCard } from '@/components/party/resultsCard';
import { useImmersive } from '@/components/party/HostShow';
import { ReactionBar, PhoneSessionControls, HowToPlayModal, ShareInviteButton, useTurnBuzz } from '@/components/party/PhoneExtras';
import { DebateDuelPhone } from '@/components/party/DebateDuelViews';
import { ClueCrewPhone } from '@/components/party/ClueCrewViews';
import { QuipClashPhone } from '@/components/party/games/QuipClashViews';
import { FakerPhone } from '@/components/party/games/FakerViews';
import { TriviaDeathPhone } from '@/components/party/games/TriviaDeathViews';
import { BracketBattlesPhone } from '@/components/party/games/BracketBattlesViews';
import { ReadySetBetPhone } from '@/components/party/games/ReadySetBetViews';
import { SpyfallPhone } from '@/components/party/games/SpyfallViews';
import { HerdMentalityPhone } from '@/components/party/games/HerdMentalityViews';
import { WavelengthPhone } from '@/components/party/games/WavelengthViews';
import { BluffClashPhone } from '@/components/party/games/BluffClashViews';
import { EmojiTelephonePhone } from '@/components/party/games/EmojiTelephoneViews';
import KartClashPhoneController from '@/components/party/KartClashPhoneController';
import { KART_STAT_BARS, KART_STYLES, speedClassLabel } from '@/lib/party/kart-shared';
import { GameSwitcher } from '@/components/party/GamePicker';
import { GAME_CATALOG, GAME_INFO, ROUND_PICKER, gameLabel } from '@/lib/party/catalog';
import { GAME_GUIDES } from '@/lib/party/guides';
import { GameType } from '@/lib/party/types';
import { gameStandings, ordinal } from '@/lib/party/awards';
import { formatClock } from '@/lib/party/pause';
import { useAutoAdvanceFallback, usePartyStream } from '@/components/party/usePartyStream';

const GAME_NAMES = Object.fromEntries(GAME_CATALOG.map((g) => [g.id, g.name])) as Record<string, string>;

const ALL_GAMES = GAME_CATALOG.map((g) => ({ id: g.id as string, label: gameLabel(g), minPlayers: g.minPlayers }));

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
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [timerStart, timerDuration, pausedAt]);
  const pct = (timerStart && timerDuration && secondsLeft !== null)
    ? (secondsLeft / timerDuration) * 100 : 100;
  return { secondsLeft, pct };
}

function JoinQrCode({ roomCode }: { roomCode: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = `${window.location.origin}/party?code=${roomCode}`;
    QRCode.toDataURL(url, { margin: 1, width: 180, color: { dark: '#0b0b12', light: '#ffffff' } })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [roomCode]);
  if (!src) return null;
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', background: '#fff', padding: '0.6rem', borderRadius: '14px' }}>
      <img src={src} alt={`Scan to join room ${roomCode}`} width={150} height={150} />
      <span style={{ color: '#0b0b12', fontWeight: 800, fontSize: '0.75rem' }}>Scan to join {roomCode}</span>
    </div>
  );
}

export default function PlayerPage({ params }: { params: Promise<{ roomCode: string; playerId: string }> }) {
  const { roomCode, playerId } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();

  const [showQr, setShowQr] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showLobbySteps, setShowLobbySteps] = useState(false);
  const [state, setState] = useState<any>(null);
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');

  useImmersive('party-phone');

  // A host's own study questions: send each answer to this phone's account. It's
  // only saved if the question is theirs, so everyone else's phone changes nothing.
  const studySent = useRef('');
  const studyAnswer = state?.data?.study as { questionId: string; answer: number[]; round: number } | undefined;
  useEffect(() => {
    if (!studyAnswer) return;
    const key = `${studyAnswer.round}:${studyAnswer.questionId}`;
    if (studySent.current === key) return;
    studySent.current = key;
    fetch('/api/study/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'answer', questionId: studyAnswer.questionId, answer: studyAnswer.answer, today: localToday() }),
    }).catch(() => { /* the game goes on either way */ });
  }, [studyAnswer]);

  // Keep the host token this phone created the room with: rejoining with it takes VIP back.
  useEffect(() => {
    const qHost = searchParams.get('hostId');
    if (qHost) try { localStorage.setItem('host_' + roomCode, qHost); } catch { /* ignore */ }
  }, [roomCode, searchParams]);

  // Prompt packs for VIP lobby controls
  const isVipPlayer = Boolean(
    state?.me && ((state?.vipId && state.me.id === state.vipId) || state.me.isVip === true),
  );
  const [packs, setPacks] = useState<{ id: string; name: string; emoji: string; counts: Record<string, number> }[]>([]);
  useEffect(() => {
    if (!isVipPlayer) return;
    fetch('/api/party/packs').then(r => r.json()).then(d => { if (d.success) setPacks(d.packs); }).catch(() => {});
  }, [isVipPlayer]);

  const { secondsLeft, pct } = useCountdown(
    state?.timerStart ?? state?.publicData?.timerStart ?? state?.hostData?.timerStart,
    state?.timerDuration ?? state?.publicData?.timerDuration ?? state?.hostData?.timerDuration,
    state?.paused?.at,
  );

  // Vibrate when a new screen asks for input.
  const inputPhases = [
    'PROMPTING', 'VOTING', 'QUESTION', 'FINAL_ESCAPE', 'PREDICTION', 'MATCHUP',
    'TIEBREAKER', 'RACING', 'TASK_DELIVERY', 'DISCUSSION', 'CLUE_GIVING',
    'DIALING', 'BLUFFING', 'TRANSLATE', 'GUESS', 'TRACK_VOTE', 'HEAT_SETUP', 'TOPIC', 'SWITCH', 'VERDICT',
    'CLUE', 'GUESSING', 'SWITCH_VOTE', 'ACCUSATION', 'ACCUSE_TURN', 'SPY_LAST_CHANCE',
  ];
  useTurnBuzz(
    state ? `${state.phase}|${state.data?.phase}|${state.data?.prompt || state.data?.question || state.data?.clue || ''}|${state.data?.isOnFloor ? 'floor' : ''}` : null,
    !!state && (inputPhases.includes(state.data?.phase) || (state.data?.phase === 'KILLING_FLOOR' && state.data?.isOnFloor))
  );

  const { reconnecting, epoch } = usePartyStream(`/api/party/stream/player?roomCode=${roomCode}&playerId=${playerId}`, {
    onData: (data) => {
      if (data.error) {
        try { localStorage.removeItem('partyLastPlayed'); } catch { /* ignore */ }
        setError(data.error);
      } else {
        setState(data);
      }
    },
  });

  const sendAction = async (action: any): Promise<boolean> => {
    try {
      const res = await fetch('/api/party/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, playerId, action }),
      });
      if (res.ok) { setSendError(''); return true; }
      const data = await res.json().catch(() => ({}));
      setSendError(data.error || 'That didn\'t go through — try again');
    } catch {
      setSendError('Connection problem — try again');
    }
    return false;
  };

  const sendHostAction = useCallback(async (action: any): Promise<boolean> => {
    if (!isVipPlayer) return false;
    // The VIP acts with their own player key (the server lets the VIP's key do host actions). The
    // host token is only kept to claim VIP back on rejoining, never used to act or to watch the
    // TV's stream, so a VIP who has handed the role on can't keep acting as host.
    try {
      const res = await fetch('/api/party/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, playerId, action }),
      });
      if (res.ok) { setSendError(''); return true; }
      const data = await res.json().catch(() => ({}));
      setSendError(data.error || 'Host action failed');
    } catch {
      setSendError('Connection problem — try again');
    }
    return false;
  }, [roomCode, playerId, isVipPlayer]);

  // Fallback client auto-advance timer for VIP hosts (retried, and re-armed when the stream reconnects).
  const autoAdvanceAt = state?.autoAdvanceAt ?? null;
  const autoAdvanceAction = state?.autoAdvanceAction ?? null;
  useAutoAdvanceFallback(autoAdvanceAt, autoAdvanceAction, sendHostAction, { enabled: isVipPlayer, epoch });

  // A short note when the VIP controls change hands (phones-only rooms).
  const vipNotice = state?.vipNotice as { id: string; name: string; reason: string; at: number } | null | undefined;
  const [shownNotice, setShownNotice] = useState<typeof vipNotice>(null);
  useEffect(() => {
    if (!vipNotice || Date.now() - vipNotice.at > 15_000) return;
    setShownNotice(vipNotice);
    const t = setTimeout(() => setShownNotice((n) => (n?.at === vipNotice.at ? null : n)), 7000);
    return () => clearTimeout(t);
  }, [vipNotice?.at]);

  const handleCloseRoomAsVip = async () => {
    await sendHostAction({ type: 'CLOSE_ROOM' });
    try {
      localStorage.removeItem('partyLastHosted');
      localStorage.removeItem('partyLastPlayed');
      localStorage.removeItem(`host_${roomCode}`);
    } catch { /* ignore */ }
    router.push('/party');
  };

  if (error) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', background: 'var(--party-bg)', padding: '1rem', textAlign: 'center' }}>
      <div style={{ fontSize: '3rem' }}>🚪</div>
      <p style={{ color: 'var(--party-red)', fontWeight: 700 }}>{error}</p>
      <Link href="/party" className="party-btn party-btn-primary">Back to Party</Link>
    </div>
  );

  if (!state) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--party-bg)', color: 'var(--party-text-muted)' }}>
      Connecting to {roomCode}…
    </div>
  );

  const me = state.me;
  const isVip = Boolean(me && ((state?.vipId && me.id === state.vipId) || me.isVip === true));
  const vipHostToken = isVip ? playerId : null;
  const pd = state.data;
  const hd = state.publicData || state.hostData || {};
  const myScore = pd?.money !== undefined ? pd.money : (state.players?.[me.id]?.score ?? 0);
  const activePlayers = (Object.values(state.players || {}) as any[]).filter((p) => !p.left);
  const others = activePlayers.filter((p) => p.id !== me.id);
  const takenAvatars = others.map((p) => p.avatar).filter(Boolean) as string[];
  const standings = [...activePlayers].sort((a, b) => b.score - a.score);
  const waitingOthers = (state.waitingOn || []).filter((n: string) => n !== me.name);

  const isPlaying = state.phase !== 'LOBBY' && state.phase !== 'FINAL_RESULTS';
  const skipAction = state.gameType === 'kart-clash' && state.phase === 'RACING'
    ? 'FINISH_KART_RACE'
    : (state.autoAdvanceAction ?? hd?.autoAdvanceAction);
  const canSkip = isVip && isPlaying && skipAction && skipAction !== 'RACE_TICK';
  const paused = !!state.paused;
  const canPause = isVip && isPlaying && (paused || state.pausable);
  const currentGameInfo = ALL_GAMES.find((g) => g.id === state.gameType) || ALL_GAMES[0];
  const PACK_LIST_KEY: Record<string, string> = {
    'quip-clash': 'quipClash',
    'the-faker': 'theFaker',
    'bracket-battles': 'bracketBattles',
    'trivia-death': 'triviaQuestions',
    'spyfall': 'spyfallLocations',
    'herd-mentality': 'herdMentality',
    'wavelength': 'wavelengthSpectrums',
    'bluff-clash': 'bluffFacts',
    'emoji-telephone': 'emojiTelephone',
    'clue-crew': 'clueCrewWords',
  };
  const activePacks: string[] = state?.settings?.packs?.length ? state.settings.packs : ['classic'];
  const togglePack = (id: string) => {
    const next = activePacks.includes(id) ? activePacks.filter(p => p !== id) : [...activePacks, id];
    if (next.length) sendHostAction({ type: 'SET_PACKS', packs: next });
  };
  const isKartRacing = state.gameType === 'kart-clash' && state.phase === 'RACING' && Boolean(pd?.isRacing);

  return (
    <div
      style={{
        minHeight: isKartRacing ? undefined : '100vh',
        height: isKartRacing ? '100dvh' : undefined,
        maxHeight: isKartRacing ? '100dvh' : undefined,
        overflow: isKartRacing ? 'hidden' : undefined,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--party-bg)',
      }}
    >
      {/* Top Player Header (hidden during active Kart Clash racing to maximize landscape viewport on iOS Safari) */}
      {!isKartRacing && (
      <div className="player-header party-content" style={{ borderBottomColor: me.avatarColor, gap: '0.5rem', flexWrap: 'nowrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flex: '1 1 0', minWidth: 0, overflow: 'hidden' }}>
          {me.avatar && <span style={{ fontSize: '1.65rem', flexShrink: 0 }}>{me.avatar}</span>}
          <div className="player-header-name" style={{ color: me.avatarColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {me.name} {pd?.status === 'ghost' ? '👻' : ''}
          </div>
          {isVip && (
            <span style={{ background: 'rgba(6, 182, 212, 0.2)', border: '1px solid var(--party-cyan)', color: 'var(--party-cyan)', borderRadius: '999px', padding: '0.15rem 0.45rem', fontSize: '0.68rem', fontWeight: 900, whiteSpace: 'nowrap', flexShrink: 0 }}>
              👑 VIP
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginLeft: 'auto', flexShrink: 0 }}>
          <PhoneSessionControls
            roomCode={roomCode}
            actorKey={playerId}
            currentName={me.name}
            currentAvatar={me.avatar}
            takenAvatars={takenAvatars}
            gameType={state.gameType}
            phonesOnly={Boolean(state.settings?.phonesOnly)}
          />
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div className="player-header-score-label">{pd?.money !== undefined ? 'Money' : 'Score'}</div>
            <div className="player-header-score">{pd?.money !== undefined ? '$' + myScore : myScore}</div>
          </div>
        </div>
      </div>
      )}

      {/* Live Countdown & VIP Action Strip during Gameplay */}
      {!isKartRacing && isPlaying && (secondsLeft !== null || isVip || waitingOthers.length > 0) && (
        <div style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid var(--party-border)', padding: '0.45rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', zIndex: 5 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--party-text-muted)' }}>
            {currentGameInfo.label}
            {hd?.round && hd?.totalRounds ? ` · R${hd.round}/${hd.totalRounds}` : ''}
          </div>
          {secondsLeft !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: '110px' }}>
              <div style={{ flex: 1, height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '999px', overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, height: '100%', background: pct < 25 ? 'var(--party-red)' : 'var(--party-cyan)', transition: 'width 0.25s linear' }} />
              </div>
              <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '0.9rem', color: pct < 25 ? 'var(--party-red)' : 'var(--party-text)' }}>
                {formatClock(secondsLeft)}
              </span>
            </div>
          )}
          {waitingOthers.length > 0 && (
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--party-yellow)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '220px' }}>
              ⏳ Waiting on: {waitingOthers.join(', ')}
            </div>
          )}
          {isVip && (
            <div style={{ display: 'flex', gap: '0.4rem', marginLeft: 'auto' }}>
              {canPause && (
                <button
                  type="button"
                  onClick={() => sendHostAction({ type: paused ? 'RESUME_GAME' : 'PAUSE_GAME' })}
                  style={{ background: paused ? 'var(--party-yellow)' : 'rgba(255,255,255,0.1)', border: `1px solid ${paused ? 'var(--party-yellow)' : 'var(--party-border)'}`, borderRadius: '8px', color: paused ? '#000' : 'var(--party-text)', fontSize: '0.75rem', fontWeight: 800, padding: '0.25rem 0.6rem', cursor: 'pointer' }}
                >
                  {paused ? '▶️ Resume' : '⏸️ Pause'}
                </button>
              )}
              {canSkip && (
                <button
                  type="button"
                  onClick={() => sendHostAction({ type: skipAction })}
                  style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid var(--party-border)', borderRadius: '8px', color: 'var(--party-text)', fontSize: '0.75rem', fontWeight: 800, padding: '0.25rem 0.6rem', cursor: 'pointer' }}
                >
                  ⏭️ Skip
                </button>
              )}
              <button
                type="button"
                onClick={() => { if (window.confirm('End this game and send everyone back to the lobby?')) sendHostAction({ type: 'QUIT_GAME' }); }}
                style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', color: 'var(--party-red)', fontSize: '0.75rem', fontWeight: 800, padding: '0.25rem 0.6rem', cursor: 'pointer' }}
              >
                ↩ Lobby
              </button>
            </div>
          )}
        </div>
      )}

      {paused && (
        <div className="party-paused party-content" role="status">
          <strong>⏸️ Paused</strong>
          <span>{isVip ? 'Tap Resume when you’re ready. The clock picks up where it stopped.' : 'Answers are locked until the host starts the clock again.'}</span>
        </div>
      )}
      {reconnecting && (
        <div role="status" style={{ background: 'var(--party-yellow)', color: '#000', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem', padding: '0.35rem' }}>
          Reconnecting…
        </div>
      )}
      {shownNotice && (
        <div role="status" style={{ background: 'rgba(6, 182, 212, 0.18)', borderBottom: '1px solid var(--party-cyan)', color: 'var(--party-cyan)', textAlign: 'center', fontWeight: 800, fontSize: '0.85rem', padding: '0.4rem' }}>
          👑 {shownNotice.id === me.id
            ? (shownNotice.reason === 'back' ? 'You’re the VIP again.' : 'You’re the VIP now: you start games and move things on.')
            : `${shownNotice.name} ${shownNotice.reason === 'back' ? 'is back as VIP.' : 'is the VIP now.'}`}
        </div>
      )}
      {sendError && (
        <div role="alert" onClick={() => setSendError('')} style={{ background: 'var(--party-red)', color: '#fff', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem', padding: '0.35rem', cursor: 'pointer' }}>
          {sendError}
        </div>
      )}

      <div className="player-body party-content">
        {/* ===== LOBBY ===== */}
        {state.phase === 'LOBBY' && (
          <div className="player-waiting" style={{ justifyContent: 'flex-start', paddingTop: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--party-border)', borderRadius: '16px', padding: '0.75rem 1.1rem', width: '100%', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--party-text-muted)', fontWeight: 800 }}>Room Code</div>
                <div style={{ fontFamily: 'var(--party-font-display)', fontSize: '1.75rem', fontWeight: 900, letterSpacing: '0.15em', color: 'var(--party-yellow)' }}>{roomCode}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 900, color: 'var(--party-cyan)' }}>{currentGameInfo.label}</div>
                <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                  <ShareInviteButton roomCode={roomCode} compact />
                  <button
                    type="button"
                    onClick={() => setShowQr(!showQr)}
                    style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid var(--party-border)', borderRadius: '8px', color: 'var(--party-text)', fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.55rem', cursor: 'pointer' }}
                  >
                    {showQr ? 'Hide QR' : '📱 QR'}
                  </button>
                </div>
              </div>
            </div>

            {showQr && (
              <div style={{ margin: '0.75rem 0' }}>
                <JoinQrCode roomCode={roomCode} />
              </div>
            )}

            {/* Kart Clash Garage Customization Card */}
            {state.gameType === 'kart-clash' && (() => {
              const myCustom = state.kartConfig?.myCustomization || { kartStyle: 'classic', sparksColor: me.avatarColor || '#38bdf8' };
              const currentStyle = (myCustom.kartStyle || 'classic') as keyof typeof KART_STYLES;
              const currentSpark = myCustom.sparksColor || me.avatarColor || '#38bdf8';
              return (
                <div style={{ width: '100%', marginTop: '0.85rem', background: 'rgba(15,23,42,0.92)', border: '1.5px solid rgba(6,182,212,0.4)', borderRadius: '16px', padding: '0.85rem 1rem', textAlign: 'left' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--party-cyan)' }}>
                      🏎️ Pick your kart
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--party-text-muted)' }}>{KART_STYLES[currentStyle]?.blurb}</span>
                  </div>

                  {/* Chassis Styles */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.4rem', marginBottom: '0.65rem' }}>
                    {(Object.entries(KART_STYLES) as [keyof typeof KART_STYLES, (typeof KART_STYLES)[keyof typeof KART_STYLES]][]).map(([id, st]) => ({ id, ...st })).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => sendAction({ type: 'SET_KART_CUSTOMIZATION', kartStyle: st.id, sparksColor: currentSpark })}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '0.2rem',
                          padding: '0.45rem 0.2rem',
                          borderRadius: '10px',
                          border: currentStyle === st.id ? '2px solid var(--party-cyan)' : '1px solid rgba(255,255,255,0.12)',
                          background: currentStyle === st.id ? 'rgba(6,182,212,0.22)' : 'rgba(255,255,255,0.04)',
                          color: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ fontSize: '1.3rem' }}>{st.emoji}</span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 800 }}>{st.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Chassis Stat Bars */}
                  {(() => {
                    const stats = KART_STAT_BARS[currentStyle] || KART_STAT_BARS.classic;
                    const statRows = [
                      { label: 'Speed', value: stats.speed, color: '#38bdf8' },
                      { label: 'Accel', value: stats.accel, color: '#22c55e' },
                      { label: 'Handling', value: stats.turn, color: '#facc15' },
                      { label: 'Drift', value: stats.drift, color: '#d946ef' },
                      { label: 'Weight', value: stats.weight, color: '#f97316' },
                    ];
                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.28rem 0.65rem', marginBottom: '0.65rem', padding: '0.45rem 0.55rem', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                        {statRows.map((row) => (
                          <div key={row.label} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <span style={{ width: '48px', fontSize: '0.66rem', fontWeight: 700, color: 'var(--party-text-muted)', flexShrink: 0 }}>
                              {row.label}
                            </span>
                            <div style={{ display: 'flex', gap: '2px', flex: 1 }}>
                              {[1, 2, 3, 4, 5].map((seg) => (
                                <div
                                  key={seg}
                                  style={{
                                    flex: 1,
                                    height: '5px',
                                    borderRadius: '2px',
                                    background: seg <= row.value ? row.color : 'rgba(255,255,255,0.1)',
                                  }}
                                />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* Drift Sparks / Underglow Palette */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--party-text-muted)' }}>Sparks:</span>
                    {['#38bdf8', '#f97316', '#d946ef', '#22c55e', '#ef4444', '#facc15'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => sendAction({ type: 'SET_KART_CUSTOMIZATION', kartStyle: currentStyle, sparksColor: hex })}
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          background: hex,
                          border: currentSpark === hex ? '2.5px solid #fff' : '1px solid rgba(0,0,0,0.5)',
                          boxShadow: currentSpark === hex ? `0 0 10px ${hex}` : 'none',
                          cursor: 'pointer',
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Quick 3-Step How to Play Card in Lobby */}
            {(() => {
              const guide = GAME_GUIDES[state.gameType as GameType];
              if (!guide) return null;
              return (
                <div style={{ width: '100%', marginTop: '0.85rem', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--party-border)', borderRadius: '16px', padding: '0.85rem 1rem', textAlign: 'left' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.45rem' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--party-cyan)' }}>
                      🕹️ How to Play {guide.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRulesModal(true)}
                      style={{ background: 'rgba(6, 182, 212, 0.15)', border: '1px solid rgba(6, 182, 212, 0.45)', borderRadius: '999px', color: 'var(--party-cyan)', fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.65rem', cursor: 'pointer' }}
                    >
                      ❓ Scoring &amp; All Games
                    </button>
                  </div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#fff', marginBottom: '0.4rem' }}>
                    🎯 {guide.goal}
                  </div>
                  {showLobbySteps ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>
                      {guide.steps.map((s, idx) => (
                        <div key={idx}><strong>{idx + 1}.</strong> {s}</div>
                      ))}
                    </div>
                  ) : (
                    <button type="button" onClick={() => setShowLobbySteps(true)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--party-cyan)', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}>
                      Show the steps ▾
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Players in Room */}
            <div style={{ width: '100%', marginTop: '1rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--party-text-muted)', marginBottom: '0.5rem', textAlign: 'center' }}>
                Players in Room ({activePlayers.length}/16)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', justifyContent: 'center' }}>
                {activePlayers.map((p) => (
                  <span
                    key={p.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      border: `2px solid ${p.avatarColor}`,
                      background: p.id === me.id ? 'rgba(255,255,255,0.08)' : 'transparent',
                      color: p.avatarColor,
                      borderRadius: '999px',
                      padding: '0.25rem 0.75rem',
                      fontWeight: 800,
                      fontSize: '0.85rem',
                      opacity: p.connected ? 1 : 0.45,
                    }}
                  >
                    <span>
                      {p.avatar} {p.name}{p.id === me.id ? ' (You)' : ''}
                      {p.score > 0 ? ` · 🏆 ${p.score.toLocaleString()}` : ''}
                    </span>
                    {isVip && p.id !== me.id && (
                      <button
                        type="button"
                        onClick={() => sendHostAction({ type: 'KICK_PLAYER', targetId: p.id })}
                        title={`Remove ${p.name}`}
                        style={{ background: 'transparent', border: 'none', color: 'var(--party-text-muted)', cursor: 'pointer', fontWeight: 900, fontSize: '0.8rem', padding: '0 0.15rem' }}
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>

            {/* Session Leaderboard in Lobby */}
            {standings.some((p) => p.score > 0) && (
              <div style={{ width: '100%', marginTop: '0.85rem', background: 'rgba(250, 204, 21, 0.06)', border: '1px solid rgba(250, 204, 21, 0.3)', borderRadius: '14px', padding: '0.65rem 0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ textAlign: 'left', fontSize: '0.8rem' }}>
                  <div style={{ fontWeight: 900, color: 'var(--party-yellow)', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.06em' }}>🏆 Session Leaderboard</div>
                  <div style={{ fontWeight: 800, marginTop: '0.15rem' }}>
                    {standings.slice(0, 3).map((p, i) => `${['🥇', '🥈', '🥉'][i]} ${p.name} (${p.score.toLocaleString()})`).join(' · ')}
                  </div>
                </div>
                {isVip && (
                  <button
                    type="button"
                    onClick={() => sendHostAction({ type: 'RESET_SCORES' })}
                    style={{ background: 'rgba(250, 204, 21, 0.14)', border: '1px solid rgba(250, 204, 21, 0.45)', borderRadius: '8px', color: 'var(--party-yellow)', fontSize: '0.72rem', fontWeight: 800, padding: '0.25rem 0.6rem', cursor: 'pointer' }}
                  >
                    🔄 Reset Scores
                  </button>
                )}
              </div>
            )}

            {/* VIP Host Lobby Controls */}
            {isVip ? (
              <div style={{ width: '100%', marginTop: '1.25rem', background: 'rgba(6, 182, 212, 0.07)', border: '2px solid rgba(6, 182, 212, 0.35)', borderRadius: '18px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 900, fontSize: '0.9rem', color: 'var(--party-cyan)' }}>👑 VIP Host Controls</span>
                  <button
                    type="button"
                    onClick={handleCloseRoomAsVip}
                    style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', color: 'var(--party-red)', fontSize: '0.75rem', fontWeight: 800, padding: '0.25rem 0.6rem', cursor: 'pointer' }}
                  >
                    🚪 Close Room
                  </button>
                </div>

                {ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER] && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>Rounds:</span>
                    {ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER]!.options.map((r) => {
                      const activeRounds = state.settings?.rounds ?? state.targetRounds ?? ROUND_PICKER[state.gameType as keyof typeof ROUND_PICKER]!.fallback;
                      return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => sendHostAction({ type: 'SET_QUIP_ROUNDS', rounds: r })}
                        style={{
                          background: activeRounds === r ? 'var(--party-yellow)' : 'transparent',
                          color: activeRounds === r ? '#000' : '#fff',
                          border: '2px solid var(--party-yellow)',
                          padding: '0.25rem 0.75rem',
                          borderRadius: '8px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {r}
                      </button>
                      );
                    })}
                  </div>
                )}

                {state.gameType === 'kart-clash' && (() => {
                  const kc = state.kartConfig || { format: activePlayers.length > 8 ? 'tournament' : 'grand-prix', totalRaces: 3, heatSize: 4, aiBots: true };
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        {[
                          { id: 'grand-prix', label: '🏆 Grand Prix' },
                          { id: 'tournament', label: '🔥 Heats' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', format: opt.id })}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              background: kc.format === opt.id ? 'var(--party-cyan)' : 'transparent',
                              color: kc.format === opt.id ? '#0b0b12' : '#fff',
                              border: '2px solid var(--party-cyan)',
                              padding: '0.45rem',
                              borderRadius: '10px',
                              fontWeight: 900,
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
                        {kc.format === 'grand-prix' ? (
                          <>
                            <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>Races:</span>
                            {[1, 2, 3, 4, 6].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', totalRaces: r })}
                                style={{
                                  background: kc.totalRaces === r ? 'var(--party-yellow)' : 'transparent',
                                  color: kc.totalRaces === r ? '#000' : '#fff',
                                  border: '1.5px solid var(--party-yellow)',
                                  padding: '0.22rem 0.6rem',
                                  borderRadius: '8px',
                                  fontWeight: 800,
                                  fontSize: '0.78rem',
                                  cursor: 'pointer',
                                }}
                              >
                                {r}
                              </button>
                            ))}
                          </>
                        ) : (
                          <>
                            <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>Racers/Heat:</span>
                            {[2, 4, 8].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', heatSize: sz })}
                                style={{
                                  background: kc.heatSize === sz ? 'var(--party-yellow)' : 'transparent',
                                  color: kc.heatSize === sz ? '#000' : '#fff',
                                  border: '1.5px solid var(--party-yellow)',
                                  padding: '0.22rem 0.6rem',
                                  borderRadius: '8px',
                                  fontWeight: 800,
                                  fontSize: '0.78rem',
                                  cursor: 'pointer',
                                }}
                              >
                                {sz}
                              </button>
                            ))}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', aiBots: !kc.aiBots })}
                          style={{
                            background: kc.aiBots ? 'rgba(34,197,94,0.2)' : 'transparent',
                            color: kc.aiBots ? '#4ade80' : 'var(--party-text-muted)',
                            border: `1.5px solid ${kc.aiBots ? '#22c55e' : 'var(--party-border)'}`,
                            padding: '0.22rem 0.65rem',
                            borderRadius: '8px',
                            fontWeight: 800,
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                          }}
                        >
                          🤖 Bots: {kc.aiBots ? 'ON' : 'OFF'}
                        </button>
                      </div>

                      {/* Speed Class & Items Mode on mobile host controls */}
                      <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--party-yellow)' }}>Speed:</span>
                        {['50cc', '100cc', '150cc', '200cc'].map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', speedClass: sc })}
                            style={{
                              background: (kc.speedClass || '150cc') === sc ? 'var(--party-yellow)' : 'transparent',
                              color: (kc.speedClass || '150cc') === sc ? '#000' : '#fff',
                              border: '1px solid var(--party-yellow)',
                              padding: '0.18rem 0.5rem',
                              borderRadius: '6px',
                              fontWeight: 800,
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            {speedClassLabel(sc)}
                          </button>
                        ))}

                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--party-pink)', marginLeft: '0.3rem' }}>Items:</span>
                        {[
                          { id: 'normal', label: 'Normal' },
                          { id: 'frantic', label: 'Frantic' },
                          { id: 'shells-only', label: 'Combat' },
                          { id: 'pure', label: 'Pure' },
                        ].map((im) => (
                          <button
                            key={im.id}
                            type="button"
                            onClick={() => sendHostAction({ type: 'SET_KART_CONFIG', itemsMode: im.id })}
                            style={{
                              background: (kc.itemsMode || 'normal') === im.id ? 'var(--party-pink)' : 'transparent',
                              color: (kc.itemsMode || 'normal') === im.id ? '#fff' : 'var(--party-text-muted)',
                              border: '1px solid var(--party-pink)',
                              padding: '0.18rem 0.5rem',
                              borderRadius: '6px',
                              fontWeight: 800,
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            {im.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {packs.length > 1 && PACK_LIST_KEY[state.gameType] && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', justifyContent: 'center', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, width: '100%', textAlign: 'center', color: 'var(--party-text-muted)' }}>Prompt Packs:</span>
                    {packs.map((p) => {
                      const on = activePacks.includes(p.id);
                      const size = p.counts[PACK_LIST_KEY[state.gameType]] || 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePack(p.id)}
                          disabled={size === 0 && !on}
                          style={{
                            background: on ? 'var(--party-purple, #7c3aed)' : 'transparent',
                            color: '#fff',
                            border: '1.5px solid var(--party-purple-lt)',
                            padding: '0.25rem 0.65rem',
                            borderRadius: '999px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            opacity: size === 0 && !on ? 0.4 : 1,
                          }}
                        >
                          {on ? '✓ ' : ''}{p.emoji} {p.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {state.startBlocked ? (
                  <div role="status" style={{ textAlign: 'center', color: 'var(--party-yellow)', fontWeight: 800, fontSize: '0.9rem', padding: '0.5rem' }}>
                    ⚠️ {state.startBlocked}
                  </div>
                ) : activePlayers.length >= currentGameInfo.minPlayers ? (
                  <button
                    type="button"
                    onClick={() => sendHostAction({ type: 'START_GAME' })}
                    className="party-btn party-btn-primary"
                    style={{ fontSize: '1.2rem', padding: '1rem' }}
                  >
                    Start {currentGameInfo.label}! 🎮
                  </button>
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--party-yellow)', fontWeight: 800, fontSize: '0.9rem', padding: '0.5rem' }}>
                    Waiting for at least {currentGameInfo.minPlayers} players ({activePlayers.length}/{currentGameInfo.minPlayers})…
                  </div>
                )}

                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--party-text-muted)', fontWeight: 800, textAlign: 'center', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    Switch Game
                  </div>
                  <GameSwitcher
                    current={state.gameType}
                    playerCount={activePlayers.length}
                    phonesOnly={Boolean(state.settings?.phonesOnly)}
                    onPick={(g) => sendHostAction({ type: 'SWITCH_GAME', gameType: g })}
                  />
                </div>
              </div>
            ) : (
              <p className="player-waiting-sub" style={{ marginTop: '1.25rem', textAlign: 'center' }}>
                Waiting for the host to start {currentGameInfo.label}…
              </p>
            )}
          </div>
        )}

        {/* ===== QUIP CLASH ===== */}
        {state.gameType === 'quip-clash' && <QuipClashPhone state={state} pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== DEBATE DUEL ===== */}
        {state.gameType === 'debate-duel' && (
          <DebateDuelPhone
            key={`${state.phase}-${hd?.round ?? ''}-${hd?.matchNumber ?? ''}-${hd?.speakerSide ?? ''}`}
            phase={state.phase}
            pd={pd}
            hd={hd}
            players={state.players}
            meId={me.id}
            secondsLeft={secondsLeft}
            sendAction={sendAction}
          />
        )}

        {/* ===== CLUE CREW ===== */}
        {state.gameType === 'clue-crew' && ['TEAMS', 'CLUE', 'GUESSING', 'TURN_RESULT', 'GAME_OVER'].includes(state.phase) && (
          <ClueCrewPhone
            key={`${state.phase}-${hd?.turn ?? ''}`}
            phase={state.phase}
            pd={pd}
            hd={hd}
            players={state.players}
            meId={me.id}
            isVip={isVip}
            sendAction={sendAction}
            sendHostAction={sendHostAction}
          />
        )}

        {/* ===== FAKER ===== */}
        {state.gameType === 'the-faker' && <FakerPhone state={state} pd={pd} hd={hd} me={me} sendAction={sendAction} />}

        {/* ===== TRIVIA DEATH — MURDER HOTEL ===== */}
        {state.gameType === 'trivia-death' && <TriviaDeathPhone state={state} pd={pd} hd={hd} paused={paused} sendAction={sendAction} />}

        {/* ===== BRACKET BATTLES ===== */}
        {state.gameType === 'bracket-battles' && <BracketBattlesPhone state={state} pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== READY SET BET ===== */}
        {state.gameType === 'ready-set-bet' && <ReadySetBetPhone pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== SPYFALL ===== */}
        {state.gameType === 'spyfall' && <SpyfallPhone state={state} pd={pd} hd={hd} me={me} sendAction={sendAction} />}

        {/* ===== HERD MENTALITY ===== */}
        {state.gameType === 'herd-mentality' && <HerdMentalityPhone state={state} pd={pd} hd={hd} me={me} sendAction={sendAction} />}

        {/* ===== WAVELENGTH ===== */}
        {state.gameType === 'wavelength' && <WavelengthPhone state={state} pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== BLUFF CLASH ===== */}
        {state.gameType === 'bluff-clash' && <BluffClashPhone state={state} pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== EMOJI TELEPHONE ===== */}
        {state.gameType === 'emoji-telephone' && <EmojiTelephonePhone state={state} pd={pd} hd={hd} sendAction={sendAction} />}

        {/* ===== KART CLASH ===== */}
        {state.gameType === 'kart-clash' && (state.phase === 'HEAT_SETUP' || state.phase === 'TRACK_VOTE' || state.phase === 'RACING' || state.phase === 'RACE_RESULTS') && (
          <KartClashPhoneController
            state={state}
            roomCode={roomCode}
            playerKey={playerId}
            hostId={vipHostToken}
            isVip={isVip}
            sendAction={sendAction}
            sendHostAction={sendHostAction}
          />
        )}

        {/* ===== FINAL RESULTS ===== */}
        {state.phase === 'FINAL_RESULTS' && (() => {
          // This game's points decide the order; the session total is the second number.
          const results = gameStandings(state.players, state.playerOrder, state.baseScores);
          const mine = results.find((r) => r.id === me.id);
          const tiedWithMe = mine ? results.filter((r) => r.place === mine.place).length > 1 : false;
          const hasSession = results.some((r) => r.total !== r.points);
          return (
          <div className="player-result-screen" style={{ gap: '0.75rem' }}>
            <div style={{ fontSize: '3.5rem' }}>🏆</div>
            <div className="player-waiting-title">{GAME_NAMES[state.gameType] || 'Game'} results</div>
            {mine ? (
              <p style={{ fontSize: '1.15rem', fontWeight: 800 }}>
                {mine.place === 1 ? (tiedWithMe ? 'You tied for the win! 🥇' : 'You won! 🥇') : `You came ${tiedWithMe ? 'joint ' : ''}${ordinal(mine.place)} of ${results.length}`}
              </p>
            ) : (
              <p className="player-waiting-sub">You’re in for the next game.</p>
            )}

            {/* Compact results for all phones */}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.4rem', margin: '0.5rem 0' }}>
              {results.map((r) => {
                const p = state.players[r.id];
                return (
                  <div
                    key={r.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.55rem 0.9rem',
                      borderRadius: '12px',
                      background: r.id === me.id ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.04)',
                      border: `1.5px solid ${r.place === 1 ? 'var(--party-yellow)' : 'var(--party-border)'}`,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: p.avatarColor }}>
                      {['🥇', '🥈', '🥉'][r.place - 1] || `#${r.place}`} {p.avatar} {p.name}
                    </span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '1rem', textAlign: 'right' }}>
                      {r.points.toLocaleString()}
                      {hasSession && (
                        <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--party-text-muted)', fontWeight: 700 }}>
                          {r.total.toLocaleString()} total
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {(state.awards || []).filter((a: any) => a.playerIds.includes(me.id)).map((a: any) => (
              <div key={a.title} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--party-border)', borderRadius: '12px', padding: '0.6rem 1rem', width: '100%', textAlign: 'center' }}>
                <div style={{ fontWeight: 900 }}>{a.emoji} {a.title}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>{a.detail}</div>
              </div>
            ))}

            <button className="party-btn party-btn-outline" style={{ width: '100%' }} onClick={() => shareResultsCard({
              gameName: GAME_NAMES[state.gameType] || 'Party',
              roomCode: state.roomCode,
              standings: results.map((r) => ({ name: state.players[r.id].name, score: r.points, total: hasSession ? r.total : undefined, place: r.place, color: state.players[r.id].avatarColor })),
              awards: (state.awards || []).map((a: any) => ({ emoji: a.emoji, title: a.title, detail: a.detail, names: a.playerIds.map((id: string) => state.players[id]?.name || '?') })),
            })}>📸 Share results</button>

            {isVip && (
              <div style={{ width: '100%', marginTop: '0.75rem', background: 'rgba(6, 182, 212, 0.08)', border: '2px solid rgba(6, 182, 212, 0.35)', borderRadius: '18px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ fontWeight: 900, fontSize: '0.9rem', color: 'var(--party-cyan)' }}>👑 VIP Next Match</div>
                <button
                  type="button"
                  onClick={() => sendHostAction({ type: 'PLAY_AGAIN' })}
                  className="party-btn party-btn-primary"
                  style={{ width: '100%' }}
                >
                  🔁 Play Again
                </button>
                <GameSwitcher
                  current={state.gameType}
                  playerCount={activePlayers.length}
                  phonesOnly={Boolean(state.settings?.phonesOnly)}
                  onPick={(g) => sendHostAction({ type: 'SWITCH_GAME', gameType: g })}
                />
                {standings.some((p) => p.score > 0) && (
                  <button
                    type="button"
                    onClick={() => sendHostAction({ type: 'RESET_SCORES' })}
                    className="party-btn party-btn-outline"
                    style={{ width: '100%', borderColor: 'rgba(250, 204, 21, 0.45)', color: 'var(--party-yellow)', fontSize: '0.9rem' }}
                  >
                    🔄 Reset Session Scores
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCloseRoomAsVip}
                  className="party-btn party-btn-outline"
                  style={{ width: '100%', borderColor: 'rgba(239,68,68,0.45)', color: 'var(--party-red)' }}
                >
                  🚪 Close Room &amp; Exit
                </button>
              </div>
            )}
          </div>
          );
        })()}
      </div>
      {!isKartRacing && (
        <ReactionBar onReact={(emoji) => { sendAction({ type: 'SUBMIT_REACTION', emoji }); }} />
      )}
      {showRulesModal && (
        <HowToPlayModal
          initialGameType={state.gameType}
          onClose={() => setShowRulesModal(false)}
          onAction={isVip ? (g) => { if (g !== state.gameType && !(state.settings?.phonesOnly && GAME_INFO[g].tvOnly)) sendHostAction({ type: 'SWITCH_GAME', gameType: g }); } : undefined}
          phonesOnly={Boolean(state.settings?.phonesOnly)}
          actionLabel={isVip ? 'Switch to This Game 🎮' : undefined}
        />
      )}
    </div>
  );
}
