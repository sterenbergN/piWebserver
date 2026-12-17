'use client';
import { useState, useEffect, use, useRef, useCallback } from 'react';
import { localToday } from '@/lib/habits/dates';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { shareResultsCard } from '@/components/party/resultsCard';
import { useImmersive } from '@/components/party/HostShow';
import { ReactionBar, PhoneSessionControls, HowToPlayModal, useTurnBuzz } from '@/components/party/PhoneExtras';
import { PhoneControlBar, PhoneLobby } from '@/components/party/PhoneController';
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
import { GameSwitcher } from '@/components/party/GamePicker';
import { GAME_CATALOG, GAME_INFO } from '@/lib/party/catalog';
import { gameStandings, ordinal } from '@/lib/party/awards';
import { useAutoAdvanceFallback, usePartyStream } from '@/components/party/usePartyStream';

const GAME_NAMES = Object.fromEntries(GAME_CATALOG.map((g) => [g.id, g.name])) as Record<string, string>;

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

export default function PlayerPage({ params }: { params: Promise<{ roomCode: string; playerId: string }> }) {
  const { roomCode, playerId } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();

  const [showRulesModal, setShowRulesModal] = useState(false);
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

  const isVipPlayer = Boolean(
    state?.me && ((state?.vipId && state.me.id === state.vipId) || state.me.isVip === true),
  );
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

  const paused = !!state.paused;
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

      {/* Countdown strip, with the controller's Pause / Skip / Lobby (components/party/PhoneController.tsx) */}
      <PhoneControlBar state={state} roomCode={roomCode} secondsLeft={secondsLeft} pct={pct} sendAction={sendAction} sendHostAction={sendHostAction} onCloseRoom={handleCloseRoomAsVip} onShowRules={() => setShowRulesModal(true)} />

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
          {shownNotice.reason === 'claimed'
            ? `🎮 ${shownNotice.id === me.id ? 'You have the controls now.' : `${shownNotice.name} has the controls now.`}`
            : `👑 ${shownNotice.id === me.id
              ? (shownNotice.reason === 'back' ? 'You’re the VIP again.' : 'You’re the VIP now: you start games and move things on.')
              : `${shownNotice.name} ${shownNotice.reason === 'back' ? 'is back as VIP.' : 'is the VIP now.'}`}`}
        </div>
      )}
      {sendError && (
        <div role="alert" onClick={() => setSendError('')} style={{ background: 'var(--party-red)', color: '#fff', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem', padding: '0.35rem', cursor: 'pointer' }}>
          {sendError}
        </div>
      )}

      <div className="player-body party-content">
        {/* ===== LOBBY ===== */}
        <PhoneLobby state={state} roomCode={roomCode} secondsLeft={secondsLeft} pct={pct} sendAction={sendAction} sendHostAction={sendHostAction} onCloseRoom={handleCloseRoomAsVip} onShowRules={() => setShowRulesModal(true)} />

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
