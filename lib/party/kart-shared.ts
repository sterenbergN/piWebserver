// Display data shared by the TV and the phones. Safe to import from client components
// (kart-physics pulls in the server-side emitter, so only its types may be imported there).

export type KartItemType =
  | 'mushroom'
  | 'green_shell'
  | 'red_shell'
  | 'banana'
  | 'lightning'
  | 'star'
  | 'spiny_shell'
  | 'golden_mushroom'
  | 'super_horn'
  | 'fake_box';

export type KartStyle = 'classic' | 'rocket' | 'bruiser' | 'cyber';
export type KartSpeedClass = '50cc' | '100cc' | '150cc' | '200cc';
export type KartItemsMode = 'normal' | 'frantic' | 'shells-only' | 'pure';

/**
 * Display names. The ids are stored in rooms and races, so they keep their original spelling
 * (`mushroom`, `green_shell`…); only what players see is our own.
 */
export const ITEM_META: Record<KartItemType, { emoji: string; name: string; color: string; hint: string }> = {
  mushroom: { emoji: '⛽', name: 'Nitro Can', color: '#ef4444', hint: 'Instant speed burst' },
  green_shell: { emoji: '🥏', name: 'Bouncer', color: '#22c55e', hint: 'Fires straight, ricochets off walls' },
  red_shell: { emoji: '🛸', name: 'Seeker Drone', color: '#f97316', hint: 'Homes in on the racer ahead' },
  banana: { emoji: '🍌', name: 'Banana', color: '#facc15', hint: 'Drops behind you' },
  lightning: { emoji: '⚡', name: 'Lightning', color: '#38bdf8', hint: 'Zaps and shrinks every rival' },
  star: { emoji: '🌈', name: 'Rainbow Rush', color: '#fbbf24', hint: 'Invincible and fast' },
  spiny_shell: { emoji: '☄️', name: 'Comet Strike', color: '#0284c7', hint: 'Hunts down 1st place' },
  golden_mushroom: { emoji: '💫', name: 'Overdrive', color: '#eab308', hint: 'Tap again and again for speed' },
  super_horn: { emoji: '📣', name: 'Shockwave', color: '#a855f7', hint: 'Blasts nearby karts and missiles' },
  fake_box: { emoji: '🎁', name: 'Decoy Box', color: '#ef4444', hint: 'Drops a booby-trapped box' },
};

/** Engine classes by their stored id. Players see the label, never the id. */
export const SPEED_CLASS_META: Record<KartSpeedClass, { label: string; emoji: string; laps: number }> = {
  '50cc': { label: 'Cruise', emoji: '🐢', laps: 2 },
  '100cc': { label: 'Sport', emoji: '🚗', laps: 2 },
  '150cc': { label: 'Race', emoji: '🏎️', laps: 3 },
  '200cc': { label: 'Hyper', emoji: '🔥', laps: 3 },
};

export function speedClassLabel(id: string | null | undefined): string {
  return SPEED_CLASS_META[id as KartSpeedClass]?.label || SPEED_CLASS_META['150cc'].label;
}

/** Laps when the host hasn't picked: short races at the slow classes, three at the fast ones. */
export function defaultKartLaps(id: string | null | undefined): number {
  return SPEED_CLASS_META[id as KartSpeedClass]?.laps || 3;
}

export const ROULETTE_EMOJIS = Object.values(ITEM_META).map((m) => m.emoji);

/**
 * Chassis trade-offs. The multipliers are deliberately small: they should change how a
 * kart feels, not decide the race.
 */
export const KART_STYLES: Record<KartStyle, {
  label: string;
  emoji: string;
  blurb: string;
  topSpeed: number;
  accel: number;
  turn: number;
  driftCharge: number;
  mass: number;
}> = {
  classic: { label: 'Classic', emoji: '🏎️', blurb: 'Balanced all-rounder', topSpeed: 1, accel: 1, turn: 1, driftCharge: 1, mass: 1 },
  rocket: { label: 'Rocket', emoji: '🚀', blurb: 'Fastest, slow off the line', topSpeed: 1.035, accel: 0.86, turn: 0.96, driftCharge: 1, mass: 0.9 },
  cyber: { label: 'Cyber', emoji: '⚡', blurb: 'Sharp turns, quick drift sparks', topSpeed: 0.985, accel: 1.02, turn: 1.08, driftCharge: 1.15, mass: 0.85 },
  bruiser: { label: 'Bruiser', emoji: '🛡️', blurb: 'Heavy, shoves everyone aside', topSpeed: 1.005, accel: 0.94, turn: 0.95, driftCharge: 0.95, mass: 1.6 },
};

export type KartBotLevel = 'chill' | 'normal' | 'mean';

/**
 * `skill` scales bot top speed and `maxSkill` caps it (Normal bots are never faster than a classic
 * kart driven by a human), `ease` how much they slow down when ahead of the best human and
 * `leadCapSec` how far ahead of them a bot may get before it lifts right off, `catchUp` how hard
 * they chase when behind, `itemDelay` how long they sit on an item. The id 'mean' is stored in rooms.
 */
export const BOT_LEVELS: Record<KartBotLevel, { label: string; skill: number; maxSkill: number; ease: number; leadCapSec: number; catchUp: number; itemDelay: number }> = {
  chill: { label: 'Chill', skill: 0.92, maxSkill: 0.94, ease: 1.25, leadCapSec: 0.6, catchUp: 0.6, itemDelay: 1.7 },
  normal: { label: 'Normal', skill: 0.97, maxSkill: 0.98, ease: 1, leadCapSec: 1, catchUp: 0.8, itemDelay: 1 },
  mean: { label: 'Hard', skill: 1.035, maxSkill: 1.06, ease: 0.5, leadCapSec: 3.5, catchUp: 1.3, itemDelay: 0.65 },
};

export const DRIFT_TIER_COLORS = ['#94a3b8', '#38bdf8', '#f97316', '#d946ef'] as const;
/** Holding drift longer than this before GO floods the engine instead of giving a Rocket Start. */
export const LAUNCH_FLOOD_SEC = 1.5;
/** From here the rev gauge warns that the engine is about to flood. */
export const LAUNCH_WARN_SEC = 1.2;
export const DRIFT_TIER_LABELS = ['', 'SPARK BOOST', 'FLARE BOOST', 'NOVA BOOST'] as const;
export const MAX_COINS = 10;
export const KART_STAT_BARS: Record<KartStyle, { speed: number; accel: number; turn: number; drift: number; weight: number }> = {
  classic: { speed: 3, accel: 3, turn: 3, drift: 3, weight: 3 },
  rocket: { speed: 5, accel: 2, turn: 3, drift: 3, weight: 2 },
  cyber: { speed: 3, accel: 4, turn: 5, drift: 5, weight: 2 },
  bruiser: { speed: 4, accel: 3, turn: 2, drift: 2, weight: 5 },
};
export const RANK_COLORS = ['#facc15', '#e2e8f0', '#fb923c', '#38bdf8', '#a855f7', '#94a3b8', '#94a3b8', '#94a3b8'] as const;

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
}

/** Race clock formatting: 1:04.27 */
export function formatRaceTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--';
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const hundredths = Math.floor((total % 1000) / 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
