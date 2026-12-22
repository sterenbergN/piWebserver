'use client';

// Each party game's screens, loaded when that game is picked: thirteen games' worth (and the
// kart race's three.js) used to be part of every TV and phone page. The room's game is known in
// the lobby, so its screens are in long before Start. Meanwhile the room shows GameLoading.

import { useEffect, useState, type ComponentType } from 'react';
import { lazyModule, useLazyModule, type LazyModule } from '@/components/lazy-module';
import type { GameType } from '@/lib/party/types';

const GAMES = {
  'quip-clash': lazyModule(() => import('./games/QuipClashViews')),
  'debate-duel': lazyModule(() => import('./DebateDuelViews')),
  'clue-crew': lazyModule(() => import('./ClueCrewViews')),
  'the-faker': lazyModule(() => import('./games/FakerViews')),
  'trivia-death': lazyModule(() => import('./games/TriviaDeathViews')),
  'bracket-battles': lazyModule(() => import('./games/BracketBattlesViews')),
  'ready-set-bet': lazyModule(() => import('./games/ReadySetBetViews')),
  spyfall: lazyModule(() => import('./games/SpyfallViews')),
  'herd-mentality': lazyModule(() => import('./games/HerdMentalityViews')),
  wavelength: lazyModule(() => import('./games/WavelengthViews')),
  'bluff-clash': lazyModule(() => import('./games/BluffClashViews')),
  'emoji-telephone': lazyModule(() => import('./games/EmojiTelephoneViews')),
};
// The TV's race (three.js) and the phone's controller are big, and neither needs the other.
const KART = { tv: lazyModule(() => import('./KartClashHostView')), phone: lazyModule(() => import('./KartClashPhoneController')) };

export const gameScreens = (game: GameType | undefined, screen: 'tv' | 'phone'): LazyModule<object> | null =>
  !game ? null : game === 'kart-clash' ? KART[screen] : GAMES[game] ?? null;

/** One screen out of a game's module; nothing until it's in (the page shows GameLoading then). */
function view<M extends object, P extends object>(module: LazyModule<M>, pick: (loaded: M) => ComponentType<P>) {
  return function GameView(props: P) {
    const loaded = useLazyModule(module);
    if (!loaded || loaded === 'failed') return null;
    const Screen = pick(loaded);
    return <Screen {...props} />;
  };
}

export const QuipClashHost = view(GAMES['quip-clash'], (m) => m.QuipClashHost);
export const QuipClashPhone = view(GAMES['quip-clash'], (m) => m.QuipClashPhone);
export const DebateDuelHost = view(GAMES['debate-duel'], (m) => m.DebateDuelHost);
export const DebateDuelPhone = view(GAMES['debate-duel'], (m) => m.DebateDuelPhone);
export const ClueCrewHost = view(GAMES['clue-crew'], (m) => m.ClueCrewHost);
export const ClueCrewPhone = view(GAMES['clue-crew'], (m) => m.ClueCrewPhone);
export const FakerHost = view(GAMES['the-faker'], (m) => m.FakerHost);
export const FakerPhone = view(GAMES['the-faker'], (m) => m.FakerPhone);
export const TriviaDeathHost = view(GAMES['trivia-death'], (m) => m.TriviaDeathHost);
export const TriviaDeathPhone = view(GAMES['trivia-death'], (m) => m.TriviaDeathPhone);
export const BracketBattlesHost = view(GAMES['bracket-battles'], (m) => m.BracketBattlesHost);
export const BracketBattlesPhone = view(GAMES['bracket-battles'], (m) => m.BracketBattlesPhone);
export const ReadySetBetHost = view(GAMES['ready-set-bet'], (m) => m.ReadySetBetHost);
export const ReadySetBetPhone = view(GAMES['ready-set-bet'], (m) => m.ReadySetBetPhone);
export const SpyfallHost = view(GAMES.spyfall, (m) => m.SpyfallHost);
export const SpyfallPhone = view(GAMES.spyfall, (m) => m.SpyfallPhone);
export const HerdMentalityHost = view(GAMES['herd-mentality'], (m) => m.HerdMentalityHost);
export const HerdMentalityPhone = view(GAMES['herd-mentality'], (m) => m.HerdMentalityPhone);
export const WavelengthHost = view(GAMES.wavelength, (m) => m.WavelengthHost);
export const WavelengthPhone = view(GAMES.wavelength, (m) => m.WavelengthPhone);
export const BluffClashHost = view(GAMES['bluff-clash'], (m) => m.BluffClashHost);
export const BluffClashPhone = view(GAMES['bluff-clash'], (m) => m.BluffClashPhone);
export const EmojiTelephoneHost = view(GAMES['emoji-telephone'], (m) => m.EmojiTelephoneHost);
export const EmojiTelephonePhone = view(GAMES['emoji-telephone'], (m) => m.EmojiTelephonePhone);
export const KartClashHostView = view(KART.tv, (m) => m.default);
export const KartClashPhoneController = view(KART.phone, (m) => m.default);

/** Phases with a screen of their own that every game shares: nothing of the game's is missing there. */
const SHARED_PHASES = ['LOBBY', 'RULES', 'FINAL_RESULTS'];
const RELOADED_KEY = 'partyScreensReloadedAt';
const RELOAD_GAP_MS = 60_000;

/**
 * Goes on the page once. Loads the picked game's screens from the lobby on, and fills the stage if
 * they're needed before they're in. If they can't load (a new release went in while the page was
 * open, or the Wi-Fi dropped) the page loads itself again, at most once a minute: the room is on
 * the server, so it comes straight back to where it was.
 */
export function GameLoading({ game, name, phase, screen }: { game?: GameType; name?: string; phase: string; screen: 'tv' | 'phone' }) {
  const loaded = useLazyModule(gameScreens(game, screen));
  const failed = loaded === 'failed';
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!failed) return;
    const reload = () => {
      let last = 0;
      try {
        last = Number(sessionStorage.getItem(RELOADED_KEY)) || 0;
        if (Date.now() - last > RELOAD_GAP_MS) sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      } catch { last = Date.now(); /* can't count reloads, so leave it to a person */ }
      if (Date.now() - last > RELOAD_GAP_MS) window.location.reload();
      else setStuck(true);
    };
    if (navigator.onLine) { reload(); return; }
    window.addEventListener('online', reload, { once: true });
    return () => window.removeEventListener('online', reload);
  }, [failed]);

  if (!game || SHARED_PHASES.includes(phase) || (loaded && !failed)) return null;
  return (
    <div role="status" className={screen === 'tv' ? undefined : 'player-waiting'} style={{ textAlign: 'center', fontFamily: 'var(--party-font-display)', color: 'var(--party-text-muted)', fontSize: screen === 'tv' ? '2rem' : '1.25rem' }}>
      <div>{stuck ? 'This game’s screen didn’t load.' : `Setting up ${name ?? 'the game'}…`}</div>
      {stuck && <button type="button" className="party-btn party-btn-primary party-btn-inline" onClick={() => window.location.reload()}>Try again</button>}
    </div>
  );
}
