'use client';

// The phone's lobby and its host controls. Whoever holds the VIP role (the creator of a
// phones-only room, or in a TV room whoever scanned the TV's "control from my phone"
// code) runs the show from here: a big Start, a settings sheet, and in a game a compact
// Pause / Skip / Lobby bar. Everyone else edits their character, reads how to play, and
// waits for the controller by name.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { useSitePopup } from '@/components/SitePopup';
import Modal from '@/components/ui/Modal';
import { ShareInviteButton, usePhoneAlerts } from './PhoneExtras';
import { GameSwitcher } from './GamePicker';
import { GAME_CATALOG, MODE_PICKER, ROUND_PICKER, gameLabel, gameMode } from '@/lib/party/catalog';
import { KART_STAT_BARS, KART_STYLES, speedClassLabel } from '@/lib/party/kart-shared';
import { GAME_GUIDES } from '@/lib/party/guides';
import type { GameType } from '@/lib/party/types';
import { formatClock } from '@/lib/party/pause';

type Send = (action: any) => Promise<boolean>;

type Props = {
  state: any;
  roomCode: string;
  secondsLeft: number | null;
  pct: number;
  sendAction: Send;
  sendHostAction: Send;
  onCloseRoom: () => void;
  onShowRules: () => void;
};

const ALL_GAMES = GAME_CATALOG.map((g) => ({ id: g.id as string, label: gameLabel(g), minPlayers: g.minPlayers }));

const PACK_LIST_KEY: Record<string, string> = {
  'quip-clash': 'quipClash', 'the-faker': 'theFaker', 'bracket-battles': 'bracketBattles', 'trivia-death': 'triviaQuestions',
  'spyfall': 'spyfallLocations', 'herd-mentality': 'herdMentality', 'wavelength': 'wavelengthSpectrums', 'bluff-clash': 'bluffFacts',
  'emoji-telephone': 'emojiTelephone', 'clue-crew': 'clueCrewWords',
};

/** sessionStorage key for a control code waiting for this phone to join (see app/party/control). */
export const pendingControlKey = (roomCode: string) => `partyControl_${roomCode.toUpperCase()}`;

const isVipOf = (state: any) => Boolean(state?.me && ((state.vipId && state.me.id === state.vipId) || state.me.isVip === true));

/**
 * The phone scanned the TV's "control from my phone" code before it had joined: the control
 * page left the code here and sent it to join first. Now it's in, take the controls.
 */
function usePendingControlClaim(roomCode: string, sendAction: Send) {
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    let token: string | null = null;
    try {
      token = sessionStorage.getItem(pendingControlKey(roomCode));
      if (token) sessionStorage.removeItem(pendingControlKey(roomCode));
    } catch { /* storage unavailable */ }
    if (token) sendAction({ type: 'CLAIM_CONTROLLER', token });
  }, [roomCode, sendAction]);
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
    <div className="pc-qr">
      <img src={src} alt={`Scan to join room ${roomCode}`} width={150} height={150} />
      <span>Scan to join {roomCode}</span>
    </div>
  );
}

// ─── In a game: the countdown strip, with the controller's Pause / Skip / Lobby ──

/** The strip under the phone's header during a game. Renders nothing in the lobby or mid-race. */
export function PhoneControlBar({ state, roomCode, secondsLeft, pct, sendAction, sendHostAction }: Props) {
  usePendingControlClaim(roomCode, sendAction);
  const { confirm, popup } = useSitePopup();
  const pd = state.data;
  const hd = state.publicData || {};
  const isVip = isVipOf(state);
  const isPlaying = state.phase !== 'LOBBY' && state.phase !== 'FINAL_RESULTS';
  const isKartRacing = state.gameType === 'kart-clash' && state.phase === 'RACING' && Boolean(pd?.isRacing);
  const waitingOthers: string[] = (state.waitingOn || []).filter((n: string) => n !== state.me?.name);
  if (!isPlaying || isKartRacing || (secondsLeft === null && !isVip && waitingOthers.length === 0)) return popup;

  const game = ALL_GAMES.find((g) => g.id === state.gameType) || ALL_GAMES[0];
  const skipAction = state.gameType === 'kart-clash' && state.phase === 'RACING' ? 'FINISH_KART_RACE' : (state.autoAdvanceAction ?? hd.autoAdvanceAction);
  const canSkip = isVip && skipAction && skipAction !== 'RACE_TICK';
  const paused = !!state.paused;
  const canPause = isVip && (paused || state.pausable);

  return (
    <div className="pc-strip">
      <div className="pc-strip-row">
        <span className="pc-strip-game">
          {isVip && <span title="You have the controls">🎮 </span>}
          {game.label}{hd.round && hd.totalRounds ? ` · R${hd.round}/${hd.totalRounds}` : ''}
        </span>
        {secondsLeft !== null && (
          <span className="pc-strip-clock">
            <span className="pc-strip-track"><span style={{ width: `${pct}%`, background: pct < 25 ? 'var(--party-red)' : 'var(--party-cyan)' }} /></span>
            <b style={{ color: pct < 25 ? 'var(--party-red)' : undefined }}>{formatClock(secondsLeft)}</b>
          </span>
        )}
      </div>
      {waitingOthers.length > 0 && <div className="pc-strip-waiting">⏳ Waiting on: {waitingOthers.join(', ')}</div>}
      {isVip && (
        <div className="pc-strip-controls" role="toolbar" aria-label="Show controls">
          {canPause && (
            <button type="button" className={paused ? 'on' : ''} onClick={() => sendHostAction({ type: paused ? 'RESUME_GAME' : 'PAUSE_GAME' })}>
              {paused ? '▶️ Resume' : '⏸️ Pause'}
            </button>
          )}
          {canSkip && <button type="button" onClick={() => sendHostAction({ type: skipAction })}>⏭️ Skip</button>}
          <button
            type="button"
            className="quit"
            onClick={async () => {
              if (await confirm({ title: 'End this game?', message: 'Everyone goes back to the lobby.', confirmLabel: 'End the game', cancelLabel: 'Keep playing', danger: true })) sendHostAction({ type: 'QUIT_GAME' });
            }}
          >
            ↩ Lobby
          </button>
        </div>
      )}
      {popup}
    </div>
  );
}

// ─── The controller's settings sheet ─────────────────────────────────────────────

function SettingsSheet({ state, sendHostAction, onClose, onCloseRoom }: { state: any; sendHostAction: Send; onClose: () => void; onCloseRoom: () => void }) {
  const [packs, setPacks] = useState<{ id: string; name: string; emoji: string; counts: Record<string, number> }[]>([]);
  useEffect(() => {
    fetch('/api/party/packs').then((r) => r.json()).then((d) => { if (d.success) setPacks(d.packs); }).catch(() => {});
  }, []);
  const gameType = state.gameType as GameType;
  const picker = ROUND_PICKER[gameType];
  const activeRounds = state.settings?.rounds ?? state.targetRounds ?? picker?.fallback;
  const activePacks: string[] = state.settings?.packs?.length ? state.settings.packs : ['classic'];
  const togglePack = (id: string) => {
    const next = activePacks.includes(id) ? activePacks.filter((p) => p !== id) : [...activePacks, id];
    if (next.length) sendHostAction({ type: 'SET_PACKS', packs: next });
  };
  const seated = (Object.values(state.players || {}) as any[]).filter((p) => !p.left);
  const mode = gameMode(gameType, state.settings?.mode, seated.length);
  const phonesOnly = Boolean(state.settings?.phonesOnly);
  const kc = state.kartConfig || { format: seated.length > 8 ? 'tournament' : 'grand-prix', totalRaces: 3, heatSize: 4, aiBots: true };
  const kart = (patch: Record<string, unknown>) => sendHostAction({ type: 'SET_KART_CONFIG', ...patch });
  const chip = (on: boolean, label: React.ReactNode, onClick: () => void, key?: React.Key, disabled = false) => (
    <button key={key} type="button" className="pc-chip" aria-pressed={on} onClick={onClick} disabled={disabled}>{label}</button>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(
    <Modal label="Game settings" onClose={onClose} backdrop={{ className: 'pc-sheet-shade' }} panel={{ className: 'pc-sheet' }}>
        <div className="pc-sheet-head">
          <strong>⚙️ Settings</strong>
          <button type="button" className="pc-sheet-close" onClick={onClose} aria-label="Close settings">✕</button>
        </div>

        {picker && (
          <section>
            <h4>🔁 Rounds</h4>
            <div className="pc-chips">{picker.options.map((r) => chip(activeRounds === r, r, () => sendHostAction({ type: 'SET_QUIP_ROUNDS', rounds: r }), r))}</div>
          </section>
        )}

        {MODE_PICKER[gameType] && (
          <section>
            <h4>🔀 How to play it</h4>
            <div className="pc-chips">{MODE_PICKER[gameType].map((m) => chip(mode === m.id, m.label, () => sendHostAction({ type: 'SET_GAME_MODE', mode: m.id }), m.id, seated.length < (m.minPlayers ?? 0)))}</div>
            <p className="text-muted">{MODE_PICKER[gameType].find((m) => m.id === mode)?.hint}</p>
          </section>
        )}

        {gameType === 'kart-clash' && (
          <section>
            <h4>🏎️ Race settings</h4>
            <div className="pc-chips">
              {chip(kc.format === 'grand-prix', '🏆 Grand Prix', () => kart({ format: 'grand-prix' }), 'gp')}
              {chip(kc.format === 'tournament', '🔥 Heats', () => kart({ format: 'tournament' }), 'heats')}
            </div>
            <div className="pc-chips">
              {kc.format === 'grand-prix'
                ? [1, 2, 3, 4, 6].map((r) => chip(kc.totalRaces === r, `${r} race${r === 1 ? '' : 's'}`, () => kart({ totalRaces: r }), r))
                : [2, 4, 8].map((n) => chip(kc.heatSize === n, `${n} per heat`, () => kart({ heatSize: n }), n))}
            </div>
            <div className="pc-chips">{['50cc', '100cc', '150cc', '200cc'].map((sc) => chip((kc.speedClass || '150cc') === sc, speedClassLabel(sc), () => kart({ speedClass: sc }), sc))}</div>
            <div className="pc-chips">
              {[{ id: 'normal', label: 'Normal' }, { id: 'frantic', label: 'Frantic' }, { id: 'shells-only', label: 'Combat' }, { id: 'pure', label: 'Pure' }]
                .map((im) => chip((kc.itemsMode || 'normal') === im.id, im.label, () => kart({ itemsMode: im.id }), im.id))}
            </div>
            <div className="pc-chips">{chip(!!kc.aiBots, `🤖 Bots fill in: ${kc.aiBots ? 'on' : 'off'}`, () => kart({ aiBots: !kc.aiBots }), 'bots')}</div>
          </section>
        )}

        {packs.length > 1 && PACK_LIST_KEY[gameType] && !(state.settings?.study && gameType === 'trivia-death') && (
          <section>
            <h4>🃏 Prompt packs</h4>
            <div className="pc-chips">
              {packs.map((p) => {
                const on = activePacks.includes(p.id);
                const size = p.counts[PACK_LIST_KEY[gameType]] || 0;
                return chip(on, <>{on ? '✓ ' : ''}{p.emoji} {p.name}</>, () => togglePack(p.id), p.id, size === 0 && !on);
              })}
            </div>
          </section>
        )}

        <section>
          <h4>🎮 Change game</h4>
          <GameSwitcher current={state.gameType} playerCount={seated.length} phonesOnly={phonesOnly} onPick={(g) => { sendHostAction({ type: 'SWITCH_GAME', gameType: g }); onClose(); }} />
        </section>

        <section>
          <h4>🏆 Scores</h4>
          <button type="button" className="pc-chip" disabled={!seated.some((p) => p.score > 0)} onClick={() => sendHostAction({ type: 'RESET_SCORES' })}>🔄 Reset session scores</button>
        </section>

        <section>
          {phonesOnly
            ? <button type="button" className="pc-danger" onClick={onCloseRoom}>🚪 Close room</button>
            : <p className="pc-note">📺 This room runs on the TV: only the TV can close it.</p>}
        </section>
    </Modal>,
    document.body,
  );
}

// ─── The lobby ───────────────────────────────────────────────────────────────────

function AlertsToggle() {
  const alerts = usePhoneAlerts();
  return (
    <button type="button" className="pc-alerts" aria-pressed={alerts.sound} onClick={() => alerts.setSound(!alerts.sound)}>
      {alerts.sound ? '🔔 Your-turn alerts: flash + sound' : '🔕 Your-turn alerts: flash only'}
    </button>
  );
}

/** The phone's lobby: room code, character, how to play, players, and the controller's Start. */
export function PhoneLobby({ state, roomCode, sendAction, sendHostAction, onCloseRoom, onShowRules }: Props) {
  const [showQr, setShowQr] = useState(false);
  const [sheet, setSheet] = useState(false);
  const me = state.me;
  const isVip = isVipOf(state);
  const [showSteps, setShowSteps] = useState(false);
  if (state.phase !== 'LOBBY' || !me) return null;

  const gameType = state.gameType as GameType;
  const game = ALL_GAMES.find((g) => g.id === gameType) || ALL_GAMES[0];
  const guide = GAME_GUIDES[gameType];
  const activePlayers = (Object.values(state.players || {}) as any[]).filter((p) => !p.left);
  const standings = [...activePlayers].sort((a, b) => b.score - a.score);
  const vip = state.vipId ? state.players?.[state.vipId] : undefined;
  const vipName: string | null = vip && !vip.left && vip.id !== me.id ? vip.name : null;
  const tooFew = activePlayers.length < game.minPlayers;
  const stepsOpen = showSteps || !isVip;

  return (
    <div className="player-waiting pc-lobby">
      <div className="pc-room">
        <div>
          <div className="pc-room-label">Room code</div>
          <div className="pc-room-code">{roomCode}</div>
        </div>
        <div className="pc-room-side">
          <div className="pc-room-game">{game.label}</div>
          <div className="pc-room-actions">
            <ShareInviteButton roomCode={roomCode} compact />
            <button type="button" className="pc-mini" onClick={() => setShowQr(!showQr)}>{showQr ? 'Hide QR' : '📱 QR'}</button>
          </div>
        </div>
      </div>
      {showQr && <JoinQrCode roomCode={roomCode} />}

      {isVip ? (
        <div className="pc-controller">
          <div className="pc-badge">🎮 You’re the controller</div>
          <p className="pc-controller-sub">
            {state.settings?.phonesOnly ? 'You start the game and move it on for everyone.' : 'You run the TV from here: Start, Skip, Pause and the settings.'}
          </p>
          {state.startBlocked ? (
            <div role="status" className="pc-blocked">⚠️ {state.startBlocked}</div>
          ) : tooFew ? (
            <div role="status" className="pc-blocked">Waiting for at least {game.minPlayers} players ({activePlayers.length}/{game.minPlayers})…</div>
          ) : (
            <button type="button" className="pc-start" onClick={() => sendHostAction({ type: 'START_GAME' })}>
              Start {game.label.replace(/^\S+\s/, '')} ▶
            </button>
          )}
          <button type="button" className="pc-settings-btn" onClick={() => setSheet(true)}>⚙️ Settings · rounds, packs, game</button>
        </div>
      ) : (
        <div className="pc-waiting" role="status">
          <span className="pc-waiting-dots" aria-hidden>●●●</span>
          {vipName ? `Waiting for ${vipName} to start ${game.label}` : `Waiting for the host to start ${game.label}…`}
        </div>
      )}

      {/* Kart Clash garage */}
      {gameType === 'kart-clash' && (() => {
        const myCustom = state.kartConfig?.myCustomization || { kartStyle: 'classic', sparksColor: me.avatarColor || '#38bdf8' };
        const currentStyle = (myCustom.kartStyle || 'classic') as keyof typeof KART_STYLES;
        const currentSpark = myCustom.sparksColor || me.avatarColor || '#38bdf8';
        const stats = KART_STAT_BARS[currentStyle] || KART_STAT_BARS.classic;
        const statRows = [
          { label: 'Speed', value: stats.speed, color: '#38bdf8' },
          { label: 'Accel', value: stats.accel, color: '#22c55e' },
          { label: 'Handling', value: stats.turn, color: '#facc15' },
          { label: 'Drift', value: stats.drift, color: '#d946ef' },
          { label: 'Weight', value: stats.weight, color: '#f97316' },
        ];
        return (
          <div className="pc-card pc-garage">
            <div className="pc-card-head">
              <span>🏎️ Pick your kart</span>
              <span className="pc-card-note">{KART_STYLES[currentStyle]?.blurb}</span>
            </div>
            <div className="pc-garage-styles">
              {(Object.entries(KART_STYLES) as [keyof typeof KART_STYLES, (typeof KART_STYLES)[keyof typeof KART_STYLES]][]).map(([id, st]) => (
                <button key={id} type="button" aria-pressed={currentStyle === id} onClick={() => sendAction({ type: 'SET_KART_CUSTOMIZATION', kartStyle: id, sparksColor: currentSpark })}>
                  <span style={{ fontSize: '1.3rem' }}>{st.emoji}</span>
                  <span>{st.label}</span>
                </button>
              ))}
            </div>
            <div className="pc-garage-stats">
              {statRows.map((row) => (
                <div key={row.label}>
                  <span>{row.label}</span>
                  <div>{[1, 2, 3, 4, 5].map((seg) => <i key={seg} style={{ background: seg <= row.value ? row.color : undefined }} />)}</div>
                </div>
              ))}
            </div>
            <div className="pc-garage-sparks">
              <span>Sparks:</span>
              {['#38bdf8', '#f97316', '#d946ef', '#22c55e', '#ef4444', '#facc15'].map((hex) => (
                <button key={hex} type="button" aria-label={`Sparks ${hex}`} aria-pressed={currentSpark === hex}
                  onClick={() => sendAction({ type: 'SET_KART_CUSTOMIZATION', kartStyle: currentStyle, sparksColor: hex })}
                  style={{ background: hex, boxShadow: currentSpark === hex ? `0 0 10px ${hex}` : 'none' }} />
              ))}
            </div>
          </div>
        );
      })()}

      {guide && (
        <div className="pc-card">
          <div className="pc-card-head">
            <span>🕹️ How to play {guide.name}</span>
            <button type="button" className="pc-mini" onClick={onShowRules}>❓ Scoring</button>
          </div>
          <div className="pc-goal">🎯 {guide.goal}</div>
          {stepsOpen ? (
            <ol className="pc-steps">{guide.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          ) : (
            <button type="button" className="pc-link" onClick={() => setShowSteps(true)}>Show the steps ▾</button>
          )}
        </div>
      )}

      <div className="pc-players">
        <div className="pc-players-head">Players in room ({activePlayers.length}/16)</div>
        <div className="pc-players-list">
          {activePlayers.map((p) => (
            <span key={p.id} className="pc-player" style={{ borderColor: p.avatarColor, color: p.avatarColor, opacity: p.connected ? 1 : 0.45, background: p.id === me.id ? 'rgba(255,255,255,0.08)' : undefined }}>
              <span>
                {p.id === state.vipId ? '🎮 ' : ''}{p.avatar} {p.name}{p.id === me.id ? ' (you)' : ''}
                {p.score > 0 ? ` · 🏆 ${p.score.toLocaleString()}` : ''}
              </span>
              {isVip && p.id !== me.id && (
                <button type="button" className="pc-kick" onClick={() => sendHostAction({ type: 'KICK_PLAYER', targetId: p.id })} aria-label={`Remove ${p.name}`}>✕</button>
              )}
            </span>
          ))}
        </div>
      </div>

      {standings.some((p) => p.score > 0) && (
        <div className="pc-card pc-board">
          <div className="pc-card-head"><span>🏆 Session leaderboard</span></div>
          <div>{standings.slice(0, 3).map((p, i) => `${['🥇', '🥈', '🥉'][i]} ${p.name} (${p.score.toLocaleString()})`).join(' · ')}</div>
        </div>
      )}

      <AlertsToggle />

      {sheet && isVip && <SettingsSheet state={state} sendHostAction={sendHostAction} onClose={() => setSheet(false)} onCloseRoom={onCloseRoom} />}
    </div>
  );
}

/** The phone's controller pieces for its current phase (the page places the bar and the lobby separately). */
export default function PhoneController(props: Props) {
  return (
    <>
      <PhoneControlBar {...props} />
      <PhoneLobby {...props} />
    </>
  );
}
