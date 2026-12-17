// What a phone shows of the live race, kept apart from the React screen so it can be tested.
//
// The race stream sends a frame ~10 times a second. Re-rendering the whole controller for each
// one (and again for every buzz) made the cockpit stutter on older phones, so the screen only
// re-renders when something it shows has changed (`phoneHud` + `sameHud`), at most every
// HUD_MIN_INTERVAL_MS. The minimap and speedometer subscribe to the feed on their own.

import type { KartEventType, KartTelemetrySnapshot } from '@/lib/party/kart-physics';
import { LAUNCH_FLOOD_SEC, LAUNCH_WARN_SEC, type KartItemType, type KartSpeedClass } from '@/lib/party/kart-shared';
import type { TrackId } from '@/lib/party/kart-tracks';

type Snap = KartTelemetrySnapshot;

/** At most this often (20 Hz) does a stream frame re-render the controller. */
export const HUD_MIN_INTERVAL_MS = 50;

export interface PhoneStanding {
  id: string;
  name: string;
  avatar: string;
  rank: number;
  lap: number;
  finished: boolean;
}

/** Everything the controller's race screens read from the stream, already rounded to what's shown. */
export interface PhoneHud {
  raceId: string;
  trackId: TrackId | null;
  totalLaps: number;
  speedClass: KartSpeedClass | null;
  waiting: boolean;
  /** 3, 2, 1 during the countdown; 0 otherwise (also while the grid waits for phones). */
  countdownSec: number;
  chaosFired: boolean;
  /** Pit crew winner picks close 30 s into the race. */
  predictionLocked: boolean;
  /** False for the Pit Crew: they watch, with no kart of their own. */
  hasKart: boolean;
  name: string;
  avatar: string;
  color: string;
  rank: number;
  /** 1 just moved up, -1 just dropped, 0 neither. */
  rankDir: number;
  lap: number;
  coins: number;
  heldItem: KartItemType | null;
  roulette: boolean;
  drifting: boolean;
  tier: 0 | 1 | 2 | 3;
  /** Progress to the next drift tier, in steps of 10%. */
  driftCharge: number;
  launchPct: number;
  launchOverheat: boolean;
  launchSweet: boolean;
  spunOut: boolean;
  star: boolean;
  showTrick: boolean;
  finished: boolean;
  finishRank: number | null;
  finishTimeMs: number | null;
  bestLapTimeMs: number | null;
  statusText: string | null;
  incoming: boolean;
  /** Spectators only (a racer's cockpit doesn't list the field, so their rank changes cost nothing). */
  standings: PhoneStanding[];
  standingsKey: string;
}

export const EMPTY_HUD: PhoneHud = {
  raceId: '',
  trackId: null,
  totalLaps: 3,
  speedClass: null,
  waiting: false,
  countdownSec: 0,
  chaosFired: false,
  predictionLocked: false,
  hasKart: false,
  name: '',
  avatar: '',
  color: '',
  rank: 1,
  rankDir: 0,
  lap: 1,
  coins: 0,
  heldItem: null,
  roulette: false,
  drifting: false,
  tier: 0,
  driftCharge: 0,
  launchPct: 0,
  launchOverheat: false,
  launchSweet: false,
  spunOut: false,
  star: false,
  showTrick: false,
  finished: false,
  finishRank: null,
  finishTimeMs: null,
  bestLapTimeMs: null,
  statusText: null,
  incoming: false,
  standings: [],
  standingsKey: '',
};

const step = (v: number, size: number) => Math.round(v / size) * size;

export function phoneHud(snap: Snap, meId: string): PhoneHud {
  const me = meId ? snap.karts.find((k) => k.id === meId) || null : null;
  const waiting = Boolean(snap.waitingForOrientation);
  const countdownSec = !waiting && snap.countdownMs > 0 ? Math.min(3, Math.ceil(snap.countdownMs / 1000)) : 0;
  const launchRev = me?.launchRev || 0;
  const launchOverheat = launchRev > LAUNCH_WARN_SEC;
  let standings: PhoneStanding[] = [];
  if (!me) {
    standings = [...snap.karts]
      .sort((a, b) => a.rank - b.rank)
      .map((k) => ({ id: k.id, name: k.name, avatar: k.avatar, rank: k.rank, lap: k.lap, finished: k.finished }));
  }
  return {
    raceId: snap.raceId,
    trackId: snap.trackId || null,
    totalLaps: snap.totalLaps || 3,
    speedClass: snap.speedClass || null,
    waiting,
    countdownSec,
    chaosFired: Boolean(snap.chaosFired),
    predictionLocked: (snap.raceTimeMs || 0) > 30_000,
    hasKart: Boolean(me),
    name: me?.name || '',
    avatar: me?.avatar || '',
    color: me?.color || '',
    rank: me?.rank || 1,
    rankDir: Math.sign(me?.rankDelta || 0),
    lap: me?.lap || 1,
    coins: me?.coins || 0,
    heldItem: me?.heldItem || null,
    roulette: Boolean(me?.itemRoulette),
    drifting: Boolean(me?.drifting),
    tier: me?.driftLevel || 0,
    driftCharge: me?.drifting ? Math.min(100, step(me.driftCharge || 0, 10)) : 0,
    launchPct: countdownSec > 0 ? Math.min(100, step((launchRev / LAUNCH_FLOOD_SEC) * 100, 4)) : 0,
    launchOverheat,
    launchSweet: launchRev > 0.05 && !launchOverheat,
    spunOut: (me?.spinOutTimer || 0) > 0,
    star: (me?.starTimer || 0) > 0,
    showTrick: (me?.airT || 0) > 0 && !me?.trick,
    finished: Boolean(me?.finished),
    finishRank: me?.finishRank ?? null,
    finishTimeMs: me?.finishTimeMs ?? null,
    bestLapTimeMs: me?.bestLapTimeMs ?? null,
    statusText: me?.statusText || null,
    incoming: Boolean(me?.hasIncomingShell),
    standings,
    standingsKey: standings.map((s) => `${s.id}:${s.rank}:${s.lap}:${s.finished ? 1 : 0}`).join('|'),
  };
}

/** Whether two HUDs would draw the same screen. */
export function sameHud(a: PhoneHud | null, b: PhoneHud | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  for (const key of Object.keys(a) as (keyof PhoneHud)[]) {
    if (key === 'standings') continue; // covered by standingsKey
    if (a[key] !== b[key]) return false;
  }
  return true;
}

/** How long to hold a changed HUD back so renders stay HUD_MIN_INTERVAL_MS apart. 0 = render now. */
export function hudDelay(now: number, lastRenderAt: number, minInterval = HUD_MIN_INTERVAL_MS): number {
  return Math.max(0, lastRenderAt + minInterval - now);
}

/** The newest frame, for parts of the screen that redraw on their own schedule. */
export interface PhoneSnapFeed {
  latest(): Snap | null;
  push(snap: Snap | null): void;
  subscribe(listener: (snap: Snap | null) => void): () => void;
}

export function createSnapFeed(): PhoneSnapFeed {
  let latest: Snap | null = null;
  const listeners = new Set<(snap: Snap | null) => void>();
  return {
    latest: () => latest,
    push(snap) {
      latest = snap;
      for (const fn of [...listeners]) fn(snap);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// ─── Steering gauges ─────────────────────────────────────────────────────────

/** Steering drawn in 0.5% steps: finer than a pixel on a phone, and a still wheel writes nothing. */
export function quantizeSteer(steer: number): number {
  const q = Math.round(Math.max(-1, Math.min(1, steer || 0)) * 200) / 200;
  return q === 0 ? 0 : q; // no -0
}

interface ArrowVisual {
  opacity: string;
  color: string;
  textShadow: string;
  transform: string;
}

export interface SteerVisuals {
  /** Knob layers that span their bar and slide 46% / 44% of its width at full lock. */
  knob46: string;
  knob44: string;
  /** The pad's fill grows from the centre: scaleX(-1..1) with its origin at the centre line. */
  fill: string;
  fillOpacity: string;
  left: ArrowVisual;
  right: ArrowVisual;
}

function arrowVisual(amount: number): ArrowVisual {
  const a = Math.round(amount * 20) / 20;
  return {
    opacity: (0.35 + a * 0.65).toFixed(2),
    color: a > 0.15 ? '#38bdf8' : 'rgba(255,255,255,0.65)',
    textShadow: a > 0.15 ? `0 0 ${Math.round(a * 14)}px #38bdf8` : 'none',
    transform: `scale(${(1 + a * 0.2).toFixed(2)})`,
  };
}

/** Transforms and colours for the steering gauges. Only transform/opacity move every frame. */
export function steerVisuals(steer: number): SteerVisuals {
  const s = quantizeSteer(steer);
  return {
    knob46: `translateX(${(s * 46).toFixed(2)}%)`,
    knob44: `translateX(${(s * 44).toFixed(2)}%)`,
    fill: `scaleX(${s})`,
    fillOpacity: Math.abs(s) > 0.03 ? '1' : '0',
    left: arrowVisual(Math.max(0, -s)),
    right: arrowVisual(Math.max(0, s)),
  };
}

export interface StyleTarget {
  style: { setProperty(name: string, value: string): void };
}

/** Writes a style only when its value (or the element, after a remount) changed since last time. */
export function createStyleWriter() {
  const last = new Map<string, { el: StyleTarget; value: string }>();
  let writes = 0;
  return {
    set(slot: string, el: StyleTarget | null | undefined, prop: string, value: string) {
      if (!el) return;
      const key = `${slot}|${prop}`;
      const prev = last.get(key);
      if (prev && prev.el === el && prev.value === value) return;
      el.style.setProperty(prop, value);
      last.set(key, { el, value });
      writes += 1;
    },
    get writes() {
      return writes;
    },
  };
}

// ─── Hand feedback ───────────────────────────────────────────────────────────

export type PhoneCueSound = 'hit' | 'warning' | 'tick';

export interface PhoneCue {
  vibrate: number | number[] | null;
  sound: PhoneCueSound | null;
  flash: string | null;
  /** A bigger, longer red flash: what an iPhone gets instead of a buzz when you're hit. */
  strongFlash: boolean;
}

const HIT_RED = '#ef4444';

function vibration(type: KartEventType | 'incoming', value: number | undefined, kartEvent: boolean): number | number[] | null {
  switch (type) {
    case 'incoming': return [120, 60, 120, 60, 200];
    case 'hit': return [90, 40, 110];
    case 'wall': return kartEvent ? 35 : null;
    case 'bump': return 25;
    case 'box': return value ? 20 : null;
    case 'hop': return 12;
    case 'coin': return 10;
    case 'drift_tier': return value === 3 ? [25, 20, 45] : value === 2 ? 28 : 18;
    case 'slipstream': return 35;
    case 'miniturbo': return value === 3 ? [40, 30, 80] : 45;
    case 'boost':
    case 'pad':
    case 'rocket': return 45;
    case 'land': return 30;
    case 'trick': return [20, 20, 20];
    case 'final_lap': return [40, 40, 40];
    case 'finish': return [80, 50, 80, 50, 160];
    default: return null;
  }
}

function edgeFlash(type: KartEventType | 'incoming', value: number | undefined): string | null {
  if (type === 'hit') return HIT_RED;
  if (type === 'box' && value) return '#facc15';
  if (type === 'miniturbo' || type === 'boost' || type === 'pad' || type === 'rocket' || type === 'slipstream') return '#22d3ee';
  return null;
}

/**
 * What your own kart's event (or an incoming missile, `'incoming'`) does to your phone. Phones that
 * can vibrate buzz as before. iPhones can't (no navigator.vibrate), so a hit or an incoming missile
 * plays a short sound and flashes the screen red instead; a new drift tier gets a very quiet tick,
 * and the other buzz-only cues stay silent (the TV already makes the noise).
 * `kartEvent`: the event names a kart (always true for a phone's own events).
 */
export function pickPhoneCue(type: KartEventType | 'incoming', value: number | undefined, canVibrate: boolean, kartEvent = true): PhoneCue | null {
  const flash = edgeFlash(type, value);
  if (canVibrate) {
    const vibrate = vibration(type, value, kartEvent);
    if (!vibrate && !flash) return null;
    return { vibrate, sound: null, flash, strongFlash: false };
  }
  if (type === 'hit') return { vibrate: null, sound: 'hit', flash: HIT_RED, strongFlash: true };
  if (type === 'incoming') return { vibrate: null, sound: 'warning', flash: HIT_RED, strongFlash: true };
  const sound: PhoneCueSound | null = type === 'drift_tier' ? 'tick' : null;
  if (!sound && !flash) return null;
  return { vibrate: null, sound, flash, strongFlash: false };
}
