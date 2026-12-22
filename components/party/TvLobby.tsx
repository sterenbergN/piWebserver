'use client';

// The TV lobby: a show's opening screen. A big room code and QR to join, a wall of
// everyone who has arrived (sized so 1 to 16 players always fit a 16:9 TV with no
// scrolling), the chosen game, and one full-width "Start the show" bar that turns the
// sound on and starts in a single tap. Every setting lives in a drawer, together with
// the "control from my phone" code that lets a player run the TV from their phone.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { GAME_TITLES, SoundBar } from './HostShow';
import type { SoundPrefs } from './audio';
import { ShareInviteButton } from './PhoneExtras';
import { GameSwitcher } from './GamePicker';
import { GAME_INFO, MODE_PICKER, ROUND_PICKER, gameMode, gamePlayersLabel } from '@/lib/party/catalog';
import { BOT_LEVELS, SPEED_CLASS_META, defaultKartLaps, speedClassLabel } from '@/lib/party/kart-shared';
import { GAME_GUIDES } from '@/lib/party/guides';
import type { LobbyHall } from '@/lib/party/hall';
import type { GameType } from '@/lib/party/types';
import { lowerKey } from '@/lib/keys';

// ─── Avatar wall layout ─────────────────────────────────────────────────────────
// Everything on the lobby is sized in vh, so 1280x720, 1600x900 and 1920x1080 (all 16:9)
// lay out the same. These numbers match the `.tv-lobby` CSS block in party.css.

/** Space between seats on the wall (vh). */
export const WALL_GAP = 1.6;
/** A seat is this many times taller than it is wide (avatar plus name). */
export const TILE_ASPECT = 1.18;
/** The biggest a seat gets, so two players don't fill the screen (vh). */
const MAX_TILE = 26;

/** The wall's box (vh) on a screen of this width:height ratio. */
export function wallBoxFor(aspect: number) {
  const vw = aspect * 100; // 100vw in vh
  // Padding 3vw each side, the 44vh join panel, a 2.5vw gap, and a little slack.
  const width = vw * 0.94 - 44 - vw * 0.025 - 2;
  // 100vh minus padding (5), header and start bar (11 each), three 2vh gaps, the wall's own heading (5.5).
  const height = 100 - 5 - 22 - 6 - 5.5;
  return { width: Math.max(40, width), height };
}
export const WALL_BOX = wallBoxFor(16 / 9);

/** Columns, rows and seat width (vh) that make the seats as big as they can be in the box. */
export function wallLayout(count: number, width: number, height: number) {
  const seats = Math.max(1, count);
  let best = { cols: 1, rows: seats, tile: 0 };
  for (let cols = 1; cols <= seats; cols++) {
    const rows = Math.ceil(seats / cols);
    const tile = Math.min(
      (width - (cols - 1) * WALL_GAP) / cols,
      (height - (rows - 1) * WALL_GAP) / rows / TILE_ASPECT,
      MAX_TILE,
    );
    if (tile > best.tile + 1e-9) best = { cols, rows, tile };
  }
  return best;
}

/** The season's leader and who won the last party night, in whatever is left of the wall's heading: an item that doesn't fit isn't shown. */
export function HallLine({ hall }: { hall?: LobbyHall | null }) {
  if (!hall) return null;
  return (
    <span className="tv-wall-hall">
      {hall.season && <span>🏆 {hall.season.label}: <b>{hall.season.names}</b></span>}
      {hall.night && <span>🌙 Last party’s winner: <b>{hall.night.names}</b></span>}
    </span>
  );
}

// ─── Pieces ─────────────────────────────────────────────────────────────────────

type Player = { id: string; name: string; score: number; avatar?: string; avatarColor: string; connected?: boolean; left?: boolean };

export type ShowControls = {
  prefs: SoundPrefs;
  setPrefs: (p: SoundPrefs) => void;
  soundOn: boolean;
  enableSound: () => void;
  unlockSoundQuietly: () => void;
};

function useOrigin() {
  const [origin, setOrigin] = useState('');
  useEffect(() => { setOrigin(window.location.origin); }, []);
  return origin;
}

function QrImage({ url, size, label }: { url: string; size: number; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { margin: 1, width: size, color: { dark: '#0b0b12', light: '#ffffff' } })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [url, size]);
  return src ? <img src={src} alt={label} className="tv-qr-img" /> : <div className="tv-qr-img tv-qr-blank" aria-label={label} />;
}

/** The link in the "control from my phone" QR code: the scanning phone's player takes the controls. */
export function controllerLink(origin: string, roomCode: string, token: string) {
  return `${origin}/party/control/${roomCode}?t=${encodeURIComponent(token)}`;
}

/** "Control from my phone": the QR code and who has the controls now. */
export function ControllerQr({ state }: { state: any }) {
  const origin = useOrigin();
  const vip: Player | undefined = state.vipId ? state.players[state.vipId] : undefined;
  const holder = vip && !vip.left ? vip : undefined;
  if (state.settings?.phonesOnly) return null;
  return (
    <div className="tv-control">
      <div className="tv-control-qr">
        {state.controlToken && origin
          ? <QrImage url={controllerLink(origin, state.roomCode, state.controlToken)} size={320} label="Scan to run the show from your phone" />
          : <div className="tv-qr-img tv-qr-blank" />}
      </div>
      <div className="tv-control-text">
        <strong>Run the show from a phone</strong>
        <span>Scan this with your phone: you get Start, Skip, Pause, the game picker and these settings, so nobody needs the mouse. Not joined yet? You join first, then get the controls.</span>
        <span className="tv-control-holder">
          {holder ? <>🎮 <b style={{ color: holder.avatarColor }}>{holder.avatar} {holder.name}</b> has the controls. Scanning hands them to you.</> : 'Nobody has the controls yet.'}
        </span>
      </div>
    </div>
  );
}

/** A top-bar button that shows the "control from my phone" code mid-game. */
export function ControllerQrButton({ state }: { state: any }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (lowerKey(e) === 'escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (state.settings?.phonesOnly || !state.controlToken) return null;
  return (
    <>
      <button type="button" className="tv-topbar-btn" onClick={() => setOpen(true)} title="Run the show from a phone">📱 Phone control</button>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="tv-modal" role="dialog" aria-label="Control from my phone" onClick={() => setOpen(false)}>
          <div className="tv-modal-card" onClick={(e) => e.stopPropagation()}>
            <ControllerQr state={state} />
            <button type="button" className="party-btn party-btn-outline" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

const PACK_LIST_KEY: Record<string, string> = {
  'quip-clash': 'quipClash', 'the-faker': 'theFaker', 'bracket-battles': 'bracketBattles', 'trivia-death': 'triviaQuestions',
  'spyfall': 'spyfallLocations', 'herd-mentality': 'herdMentality', 'wavelength': 'wavelengthSpectrums', 'bluff-clash': 'bluffFacts',
  'emoji-telephone': 'emojiTelephone', 'clue-crew': 'clueCrewWords',
};

type Pack = { id: string; name: string; emoji: string; counts: Record<string, number> };

function KartSettings({ state, sendAction }: { state: any; sendAction: (a: any) => unknown }) {
  const gd = state.gameData || {};
  const format = gd.format || (state.playerOrder.length > 8 ? 'tournament' : 'grand-prix');
  const totalRaces = gd.totalRaces || 3;
  const heatSize = gd.heatSize || 4;
  const aiBots = gd.aiBots !== false;
  const speedClass = gd.speedClass || '150cc';
  const itemsMode = gd.itemsMode || 'normal';
  const laps = gd.laps ?? defaultKartLaps(speedClass);
  const botLevel = gd.botLevel || 'normal';
  const set = (patch: Record<string, unknown>) => sendAction({ type: 'SET_KART_CONFIG', ...patch });
  const row = (label: string, chips: React.ReactNode) => (
    <div className="tv-setting-row"><span className="tv-setting-label">{label}</span><div className="tv-chips">{chips}</div></div>
  );
  return (
    <>
      {row('🏁 Format', [
        { id: 'grand-prix', label: '🏆 Grand Prix' },
        { id: 'tournament', label: '🔥 Tournament heats' },
      ].map((o) => <button key={o.id} type="button" className="party-chip" aria-pressed={format === o.id} onClick={() => set({ format: o.id })}>{o.label}</button>))}
      {format === 'grand-prix'
        ? row('Cup races', [1, 2, 3, 4, 6].map((r) => <button key={r} type="button" className="party-chip" aria-pressed={totalRaces === r} onClick={() => set({ totalRaces: r })}>{r}</button>))
        : row('Racers per heat', [2, 4, 8].map((n) => <button key={n} type="button" className="party-chip" aria-pressed={heatSize === n} onClick={() => set({ heatSize: n })}>{n}</button>))}
      {row('⚡ Engine', (['50cc', '100cc', '150cc', '200cc'] as const).map((sc) => (
        <button key={sc} type="button" className="party-chip" aria-pressed={speedClass === sc} onClick={() => set({ speedClass: sc })}>{SPEED_CLASS_META[sc].emoji} {speedClassLabel(sc)}</button>
      )))}
      {row('🎁 Items', [
        { id: 'normal', label: 'Normal' }, { id: 'frantic', label: 'Frantic 💥' }, { id: 'shells-only', label: 'Combat 🎯' }, { id: 'pure', label: 'Pure 🏎️' },
      ].map((im) => <button key={im.id} type="button" className="party-chip" aria-pressed={itemsMode === im.id} onClick={() => set({ itemsMode: im.id })}>{im.label}</button>))}
      {row('🏁 Laps', [2, 3, 5].map((n) => <button key={n} type="button" className="party-chip" aria-pressed={laps === n} onClick={() => set({ laps: n })}>{n}</button>))}
      {row('🤖 Bots fill empty slots', <button type="button" className="party-chip" aria-pressed={aiBots} onClick={() => set({ aiBots: !aiBots })}>{aiBots ? 'On' : 'Off'}</button>)}
      {aiBots && row('🤖 Bot skill', Object.entries(BOT_LEVELS).map(([id, lvl]) => (
        <button key={id} type="button" className="party-chip" aria-pressed={botLevel === id} onClick={() => set({ botLevel: id })}>{lvl.label}</button>
      )))}
    </>
  );
}

function SettingsDrawer({
  state, sendAction, show, packs, onClose, onRequestQuit,
}: {
  state: any;
  sendAction: (a: any) => unknown;
  show: ShowControls;
  packs: Pack[];
  onClose: () => void;
  onRequestQuit: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (lowerKey(e) === 'escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const gameType = state.gameType as GameType;
  const picker = ROUND_PICKER[gameType];
  const activeRounds = state.settings?.rounds ?? state.gameData?.targetRounds ?? picker?.fallback;
  const activePacks: string[] = state.settings?.packs?.length ? state.settings.packs : ['classic'];
  const togglePack = (id: string) => {
    const next = activePacks.includes(id) ? activePacks.filter((p) => p !== id) : [...activePacks, id];
    if (next.length) sendAction({ type: 'SET_PACKS', packs: next });
  };
  const seated: Player[] = state.playerOrder.map((pid: string) => state.players[pid]).filter((p: Player | undefined) => p && !p.left);
  // An empty room shows the mode a full one would get.
  const mode = gameMode(gameType, state.settings?.mode, seated.length || 99);
  const study = state.settings?.study && gameType === 'trivia-death';
  const hasScores = seated.some((p) => p.score > 0);

  return (
    <div className="tv-drawer-shade" onClick={onClose}>
      <aside className="tv-drawer" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="tv-drawer-head">
          <h2>⚙️ Settings</h2>
          <button type="button" className="tv-topbar-btn" onClick={onClose} aria-label="Close settings">✕ Close</button>
        </div>

        <section className="tv-drawer-section">
          <h3>📱 Control from my phone</h3>
          <ControllerQr state={state} />
        </section>

        {picker && (
          <section className="tv-drawer-section">
            <h3>🔁 Rounds</h3>
            <div className="tv-chips">
              {picker.options.map((r) => (
                <button key={r} type="button" className="party-chip tv-chip-lg" aria-pressed={activeRounds === r} onClick={() => sendAction({ type: 'SET_QUIP_ROUNDS', rounds: r })}>{r}</button>
              ))}
            </div>
          </section>
        )}

        {MODE_PICKER[gameType] && (
          <section className="tv-drawer-section">
            <h3>🔀 How to play it</h3>
            <div className="tv-chips">
              {MODE_PICKER[gameType].map((m) => (
                <button key={m.id} type="button" className="party-chip tv-chip-lg" aria-pressed={mode === m.id} disabled={seated.length < (m.minPlayers ?? 0) && seated.length > 0}
                  onClick={() => sendAction({ type: 'SET_GAME_MODE', mode: m.id })}>{m.label}</button>
              ))}
            </div>
            <p>{MODE_PICKER[gameType].find((m) => m.id === mode)?.hint}</p>
          </section>
        )}

        {gameType === 'kart-clash' && (
          <section className="tv-drawer-section">
            <h3>🏎️ Race settings</h3>
            <KartSettings state={state} sendAction={sendAction} />
          </section>
        )}

        {study ? (
          <section className="tv-drawer-section">
            <h3>🩺 Study edition</h3>
            <p>{state.settings.study.count} of your own questions, {state.settings.study.seconds} seconds each. If you’re signed in on your phone, your answers go in your miss bank.</p>
            <button type="button" className="party-chip" onClick={() => sendAction({ type: 'CLEAR_STUDY_DECK' })}>Use the regular questions instead</button>
          </section>
        ) : packs.length > 1 && PACK_LIST_KEY[gameType] && (
          <section className="tv-drawer-section">
            <h3>🃏 Prompt packs</h3>
            <div className="tv-chips">
              {packs.map((p) => {
                const on = activePacks.includes(p.id);
                const size = p.counts[PACK_LIST_KEY[gameType]] || 0;
                return (
                  <button key={p.id} type="button" className="party-chip tv-chip-lg" aria-pressed={on} disabled={size === 0 && !on}
                    title={`${size} prompts for this game`} onClick={() => togglePack(p.id)} style={size === 0 && !on ? { opacity: 0.4 } : undefined}>
                    {on ? '✓ ' : ''}{p.emoji} {p.name} <span style={{ opacity: 0.65, fontWeight: 600 }}>({size})</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="tv-drawer-section">
          <h3>🎮 Change game</h3>
          <GameSwitcher current={state.gameType} playerCount={seated.length} onPick={(g) => sendAction({ type: 'SWITCH_GAME', gameType: g })} />
        </section>

        {seated.length > 0 && (
          <section className="tv-drawer-section">
            <h3>👥 Players ({seated.length}/16)</h3>
            <ul className="tv-player-list">
              {seated.map((p) => (
                <li key={p.id}>
                  <span style={{ color: p.avatarColor }}>{p.avatar} {p.name}</span>
                  {p.id === state.vipId && <span className="tv-pill">🎮 controller</span>}
                  {p.score > 0 && <span className="tv-pill">🏆 {p.score.toLocaleString()}</span>}
                  <button type="button" className="party-chip" onClick={() => sendAction({ type: 'KICK_PLAYER', targetId: p.id })} aria-label={`Remove ${p.name}`}>✕ Remove</button>
                </li>
              ))}
            </ul>
            {hasScores && (
              <button type="button" className="party-chip" onClick={() => sendAction({ type: 'RESET_SCORES' })}>🔄 Reset session scores</button>
            )}
          </section>
        )}

        <section className="tv-drawer-section">
          <h3>🔊 Sound &amp; screen</h3>
          <SoundBar prefs={show.prefs} setPrefs={show.setPrefs} soundOn={show.soundOn} enableSound={show.enableSound} />
        </section>

        <section className="tv-drawer-section">
          <h3>📺 TV mode</h3>
          <p>This screen shows the game; every phone is a controller. People join at the address on screen with the room code, or scan the big QR code. Over 16 players, or arriving mid-game, they watch and vote as the audience.</p>
          <ShareInviteButton roomCode={state.roomCode} />
        </section>

        <section className="tv-drawer-section">
          <button type="button" className="party-btn" style={{ background: 'var(--party-red)', color: '#fff' }} onClick={onRequestQuit}>🚪 Close room</button>
        </section>
      </aside>
    </div>
  );
}

// ─── The lobby ──────────────────────────────────────────────────────────────────

export default function TvLobby({
  state,
  sendAction,
  show,
  onRequestQuit,
  onShowRules,
}: {
  state: any;
  sendAction: (action: any) => unknown;
  show: ShowControls;
  onRequestQuit: () => void;
  onShowRules: () => void;
}) {
  const origin = useOrigin();
  const [drawer, setDrawer] = useState(false);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [aspect, setAspect] = useState(16 / 9);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    fetch('/api/party/packs').then((r) => r.json()).then((d) => { if (d.success) setPacks(d.packs); }).catch(() => {});
  }, []);
  useEffect(() => {
    const measure = () => setAspect(window.innerWidth / Math.max(1, window.innerHeight));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const gameType = state.gameType as GameType;
  const info = GAME_INFO[gameType] || GAME_INFO['quip-clash'];
  const title = GAME_TITLES[gameType];
  const guide = GAME_GUIDES[gameType];
  const color = title?.color || 'var(--party-cyan)';
  const seated: Player[] = state.playerOrder.map((pid: string) => state.players[pid]).filter((p: Player | undefined) => p && !p.left);
  const count = seated.length;
  const ghosts = Math.max(0, Math.min(info.minPlayers, 4) - count);
  const box = wallBoxFor(aspect);
  const { cols, rows, tile } = wallLayout(count + ghosts, box.width, box.height);
  const host = origin.replace(/^https?:\/\//, '');
  const vip: Player | undefined = state.vipId && state.players[state.vipId] && !state.players[state.vipId].left ? state.players[state.vipId] : undefined;
  const picker = ROUND_PICKER[gameType];
  const rounds = picker ? (state.settings?.rounds ?? state.gameData?.targetRounds ?? picker.fallback) : null;

  const modeId = gameMode(gameType, state.settings?.mode, count || 99);
  const mode = MODE_PICKER[gameType]?.find((m) => m.id === modeId);

  const blocked: string | null = state.startBlocked
    || (count < info.minPlayers ? `Need at least ${info.minPlayers} player${info.minPlayers === 1 ? '' : 's'} to start (${count} in)` : null);

  // The busy flag clears itself if the start didn't land (the phase change unmounts this screen).
  useEffect(() => {
    if (!starting) return;
    const t = setTimeout(() => setStarting(false), 4000);
    return () => clearTimeout(t);
  }, [starting]);

  const start = async () => {
    if (blocked || starting) return;
    // One tap: browsers only allow sound after a click, so this click turns it on too.
    show.unlockSoundQuietly();
    setStarting(true);
    const ok = await sendAction({ type: 'START_GAME' });
    if (ok === false) setStarting(false);
  };

  return (
    <div className="tv-lobby phase-enter" style={{ ['--game-color' as string]: color }}>
      <header className="tv-lobby-head">
        <div className="tv-game">
          <div className="tv-game-art" aria-hidden>{info.emoji}</div>
          <div className="tv-game-text">
            <div className="tv-game-name">{info.name}</div>
            <div className="tv-game-tagline">{title?.tagline || info.blurb}</div>
            <div className="tv-game-chips">
              <span>👥 {gamePlayersLabel(info)} players</span>
              {rounds && <span>🔁 {rounds} round{rounds === 1 ? '' : 's'}</span>}
              {mode && <span>{mode.label}</span>}
              {guide && <span className="tv-game-goal">🎯 {guide.goal}</span>}
            </div>
          </div>
        </div>
        <div className="tv-head-actions">
          {!show.soundOn && <button type="button" className="tv-topbar-btn tv-topbar-btn-sound" onClick={show.enableSound}>🔊 Sound on</button>}
          <button type="button" className="tv-topbar-btn" onClick={onShowRules}>❓ How to play</button>
          <button type="button" className="tv-topbar-btn tv-topbar-btn-main" onClick={() => setDrawer(true)}>⚙️ Settings</button>
          <button type="button" className="tv-topbar-btn tv-topbar-btn-quit" onClick={onRequestQuit} aria-label="Close room">🚪</button>
        </div>
      </header>

      <main className="tv-lobby-main">
        <section className="tv-join" aria-label="How to join">
          <div className="tv-join-label">Join on your phone</div>
          <div className="tv-join-url">{host ? `${host}/party` : '…/party'}</div>
          <div className="tv-join-qr">
            {origin && <QrImage url={`${origin}/party?code=${state.roomCode}`} size={480} label={`Scan to join room ${state.roomCode}`} />}
          </div>
          <div className="tv-join-label">Room code</div>
          <div className="tv-join-code">{state.roomCode}</div>
        </section>

        <section className="tv-wall-wrap" aria-label="Players">
          <div className="tv-wall-head">
            <span><b>{count}</b>/16 players{count >= 16 ? ' · full, others join the audience' : ''}</span>
            {state.audienceSize > 0 && <span className="tv-wall-audience">👀 {state.audienceSize} in the audience</span>}
            {vip && <span className="tv-wall-vip">🎮 {vip.name} has the controls</span>}
            <HallLine hall={state.hall} />
          </div>
          <div
            className="tv-wall"
            style={{
              gridTemplateColumns: `repeat(${cols}, ${tile}vh)`,
              gridTemplateRows: `repeat(${rows}, ${tile * TILE_ASPECT}vh)`,
              ['--tile' as string]: `${tile}vh`,
            }}
          >
            {seated.map((p) => (
              <div key={p.id} className={`tv-seat${p.connected === false ? ' away' : ''}`} style={{ ['--seat' as string]: p.avatarColor }} title={p.connected === false ? 'Reconnecting…' : p.name}>
                <div className="tv-seat-avatar">
                  {p.avatar || p.name.charAt(0)}
                  {p.id === state.vipId && <span className="tv-seat-badge" title="Has the controls">🎮</span>}
                  {p.score > 0 && <span className="tv-seat-score">🏆 {p.score.toLocaleString()}</span>}
                </div>
                <div className="tv-seat-name">{p.name}</div>
                {p.connected === false && <div className="tv-seat-away">📡 reconnecting</div>}
              </div>
            ))}
            {Array.from({ length: ghosts }, (_, i) => (
              <div key={`ghost-${i}`} className="tv-seat ghost" aria-hidden>
                <div className="tv-seat-avatar">?</div>
                <div className="tv-seat-name">Waiting…</div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <button
        type="button"
        className="tv-start"
        onClick={start}
        disabled={!!blocked || starting}
        aria-describedby="tv-start-why"
      >
        <span className="tv-start-main">{blocked ? '⏳ Not yet' : starting ? 'Starting…' : 'Start the show 🔊'}</span>
        <span className="tv-start-sub" id="tv-start-why">
          {blocked || (vip ? `${vip.name} can start it from their phone too` : 'Turns the sound on and starts the game')}
        </span>
      </button>

      {drawer && (
        <SettingsDrawer state={state} sendAction={sendAction} show={show} packs={packs} onClose={() => setDrawer(false)} onRequestQuit={() => { setDrawer(false); onRequestQuit(); }} />
      )}
    </div>
  );
}
