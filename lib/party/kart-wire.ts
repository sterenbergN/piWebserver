// The live race on the wire. A full snapshot was ~10.5 KB a tick (every racer's name, colour and
// style, and the position of every coin and box, 30 times a second): ~1.2 MB/s from the Pi with
// eight phones. Frames now carry only what moves, as quantized numbers in a fixed field order.
// The TV gets every racer; a phone gets its own kart in full plus where everyone else is.
//
// Things that never change during a race (the roster) ride along for the first couple of seconds
// of a connection. The stream only ever holds the newest frame (latestFrameStream), so a stalled
// connection can skip those: the client then just reconnects (openKartStream), which sends them again.
//
// Safe to import from client components: kart-physics is only imported for its types.

import type { KartEvent, KartEventType, KartHazard, KartRaceSim, KartState, KartTelemetrySnapshot } from './kart-physics';
import type { KartItemType, KartSpeedClass, KartStyle } from './kart-shared';
import { KART_TRACKS, type TrackId } from './kart-tracks';

export const KART_WIRE_VERSION = 2;

const ITEMS: KartItemType[] = ['mushroom', 'green_shell', 'red_shell', 'banana', 'lightning', 'star', 'spiny_shell', 'golden_mushroom', 'super_horn', 'fake_box'];
const HAZARDS: KartHazard['kind'][] = ['green_shell', 'red_shell', 'banana', 'spiny_shell', 'fake_box', 'shockwave'];
const EVENTS: KartEventType[] = [
  'box', 'boost', 'pad', 'miniturbo', 'rocket', 'stall', 'shell', 'drop', 'hit', 'explosion',
  'lightning', 'horn', 'wall', 'bump', 'jump', 'land', 'trick', 'lap', 'final_lap', 'finish',
  'star', 'lead', 'clash', 'go', 'hop', 'drift_tier', 'coin', 'slipstream', 'shortcut',
];

/** Ticks of events each frame repeats, so a dropped frame doesn't lose a sound or a buzz. */
const HOST_EVENT_TICKS = 4;
const PHONE_EVENT_TICKS = 12; // phones get every third tick

// Kart flag bits
const F_FINISHED = 1;
const F_DRIFTING = 2;
const F_SLIP = 4;
const F_TRICK = 8;
const F_OFFROAD = 16;
const F_BRAKING = 32;
const F_AUTOPILOT = 64;
const F_HORN = 128;
const F_INCOMING = 256;
const F_ROULETTE = 512;
const F_SHORTCUT = 1024;

// Meta flag bits
const M_WAITING = 1;
const M_CELEBRATING = 2;
const M_CHAOS = 4;
const M_PAUSED = 8;

type Num = number;
/** One racer's moving parts, in this order (see encodeKart / decodeKart). */
export type WireKart = [
  Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num,
  Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, Num, string | 0,
];
/** id, name, avatar, color, isBot (1/0), kartStyle, sparksColor */
export type WireRosterEntry = [string, string, string, string, 0 | 1, KartStyle, string];

export interface WireStatic {
  trackId: TrackId;
  totalLaps: number;
  speedClass: KartSpeedClass;
  roster: WireRosterEntry[];
}

export interface WireFrame {
  v: number;
  /** race id */
  r: string;
  /** tick */
  t: number;
  /** elapsedMs, raceTimeMs, countdownMs, finishCountdownMs (-1 = none), meta flags, orientationAutoStartMs, resumeMs */
  m: [Num, Num, Num, Num, Num, Num, Num];
  a?: string;
  /** fastest lap: kart index, ms */
  f?: [Num, Num];
  /** humans' ready state while the grid waits: kart index, 1/0 */
  w?: [Num, Num][];
  s?: WireStatic;
  /** TV: every kart in full */
  k?: WireKart[];
  /** phone: own kart in full, and its index */
  me?: WireKart;
  mi?: number;
  /** phone: every kart's x*10, z*10, rank, lap, flags */
  o?: [Num, Num, Num, Num, Num][];
  /** hazards. TV: id, kind, x*10, z*10, angle*100, age*100, ttl*100. Phone: kind, x, z */
  h?: Num[][];
  /** events: id, tick, type, kart index (-1 none), x*10, z*10, value (null = none) */
  e?: (Num | null)[][];
  /** coins and track boxes: active bits as hex, in track order */
  c?: string;
  b?: string;
  /** bonus boxes: number, x*10, z*10, active */
  bb?: [Num, Num, Num, Num][];
}

const q = (v: number, scale: number) => Math.round(v * scale);

function bitsHex(flags: boolean[]): string {
  let out = '';
  for (let i = 0; i < flags.length; i += 4) {
    const n = (flags[i] ? 1 : 0) | (flags[i + 1] ? 2 : 0) | (flags[i + 2] ? 4 : 0) | (flags[i + 3] ? 8 : 0);
    out += n.toString(16);
  }
  return out;
}

function hexBit(hex: string, i: number): boolean {
  const n = parseInt(hex[i >> 2] || '0', 16);
  return Boolean(n & (1 << (i & 3)));
}

function idNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}

function driftChargePct(k: KartState, tiers: readonly number[]): number {
  if (!k.drifting) return 0;
  if (k.driftLevel === 3) return 100;
  const lo = k.driftLevel === 0 ? 0 : tiers[k.driftLevel - 1];
  const hi = tiers[k.driftLevel];
  return Math.min(100, Math.round(((k.driftTime - lo) / (hi - lo)) * 100));
}

/** Drift tier thresholds, mirrored from kart-physics (which can't be imported on the client). */
export const WIRE_DRIFT_TIERS = [0.5, 1.15, 1.95] as const;

function kartFlags(sim: KartRaceSim, k: KartState, incoming: Set<string>): number {
  let f = 0;
  if (k.finished) f |= F_FINISHED;
  if (k.drifting) f |= F_DRIFTING;
  if (k.slipstreamActive) f |= F_SLIP;
  if (k.airTimer > 0 && k.trickDone) f |= F_TRICK;
  if (k.offRoad) f |= F_OFFROAD;
  if (!k.finished && sim.inputs[k.id]?.brake) f |= F_BRAKING;
  if (k.autopilot) f |= F_AUTOPILOT;
  if (sim.elapsedMs < k.hornUntil) f |= F_HORN;
  if (incoming.has(k.id)) f |= F_INCOMING;
  if (k.itemRouletteTimer > 0) f |= F_ROULETTE;
  if (k.activeShortcutId) f |= F_SHORTCUT;
  return f;
}

export function encodeKart(sim: KartRaceSim, k: KartState, incoming: Set<string>): WireKart {
  return [
    q(k.x, 100),
    q(k.z, 100),
    q(k.angle, 1000),
    q(k.velAngle, 1000),
    q(k.steerSmooth, 100),
    q(k.speed, 10),
    Math.min(k.lap, sim.totalLaps),
    q(k.progress, 10000),
    q(k.lateralOffset, 100),
    k.sampleIdx,
    k.rank,
    kartFlags(sim, k, incoming),
    k.driftDir,
    k.driftLevel,
    driftChargePct(k, WIRE_DRIFT_TIERS),
    k.hopTimer > 0 ? q(1 - k.hopTimer / 0.15, 100) : 0,
    sim.countdownMs > 0 && !sim.waitingForOrientation ? q(k.launchHoldTimer, 100) : 0,
    q(k.boostTimer, 100),
    q(k.slipstreamTimer, 10),
    q(k.goldenShroomTimer, 10),
    q(k.spinOutTimer, 100),
    q(k.shrinkTimer, 10),
    q(k.starTimer, 10),
    k.airTimer > 0 && k.airDuration > 0 ? q(1 - k.airTimer / k.airDuration, 100) : 0,
    k.heldItem ? ITEMS.indexOf(k.heldItem) : -1,
    k.coins,
    sim.elapsedMs < k.rankDeltaUntil ? k.rankDelta : 0,
    k.finishRank || 0,
    k.finishTimeMs || 0,
    k.bestLapTimeMs || 0,
    k.lastLapTimeMs || 0,
    k.statusText || 0,
  ];
}

type SnapKart = KartTelemetrySnapshot['karts'][number];

/** A kart with nothing known yet beyond who it is. */
function blankKart(r: WireRosterEntry): SnapKart {
  return {
    id: r[0], name: r[1], avatar: r[2], color: r[3], isBot: r[4] === 1, kartStyle: r[5], sparksColor: r[6],
    x: 0, z: 0, angle: 0, velAngle: 0, steer: 0, speed: 0, lap: 1, progress: 0, lateralOffset: 0, sampleIdx: 0,
    rank: 1, finished: false, finishRank: null, finishTimeMs: null, bestLapTimeMs: null, lastLapTimeMs: null,
    drifting: false, driftDir: 0, driftLevel: 0, driftCharge: 0, hopT: 0, launchRev: 0, boostTimer: 0,
    slipstreamTimer: 0, slipstreaming: false, goldenShroomTimer: 0, spinOutTimer: 0, shrinkTimer: 0, starTimer: 0,
    airT: 0, trick: false, offRoad: false, braking: false, autopilot: false, horn: false, hasIncomingShell: false,
    heldItem: null, itemRoulette: false, coins: 0, rankDelta: 0, onShortcut: false, statusText: null,
  };
}

export function decodeKart(r: WireRosterEntry, w: WireKart): SnapKart {
  const f = w[11];
  return {
    id: r[0],
    name: r[1],
    avatar: r[2],
    color: r[3],
    isBot: r[4] === 1,
    kartStyle: r[5],
    sparksColor: r[6],
    x: w[0] / 100,
    z: w[1] / 100,
    angle: w[2] / 1000,
    velAngle: w[3] / 1000,
    steer: w[4] / 100,
    speed: w[5] / 10,
    lap: w[6],
    progress: w[7] / 10000,
    lateralOffset: w[8] / 100,
    sampleIdx: w[9],
    rank: w[10],
    finished: Boolean(f & F_FINISHED),
    drifting: Boolean(f & F_DRIFTING),
    slipstreaming: Boolean(f & F_SLIP),
    trick: Boolean(f & F_TRICK),
    offRoad: Boolean(f & F_OFFROAD),
    braking: Boolean(f & F_BRAKING),
    autopilot: Boolean(f & F_AUTOPILOT),
    horn: Boolean(f & F_HORN),
    hasIncomingShell: Boolean(f & F_INCOMING),
    itemRoulette: Boolean(f & F_ROULETTE),
    onShortcut: Boolean(f & F_SHORTCUT),
    driftDir: w[12],
    driftLevel: w[13] as SnapKart['driftLevel'],
    driftCharge: w[14],
    hopT: w[15] / 100,
    launchRev: w[16] / 100,
    boostTimer: w[17] / 100,
    slipstreamTimer: w[18] / 10,
    goldenShroomTimer: w[19] / 10,
    spinOutTimer: w[20] / 100,
    shrinkTimer: w[21] / 10,
    starTimer: w[22] / 10,
    airT: w[23] / 100,
    heldItem: w[24] >= 0 ? ITEMS[w[24]] || null : null,
    coins: w[25],
    rankDelta: w[26],
    finishRank: w[27] || null,
    finishTimeMs: w[28] || null,
    bestLapTimeMs: w[29] || null,
    lastLapTimeMs: w[30] || null,
    statusText: w[31] || null,
  };
}

function encodeEvent(sim: KartRaceSim, e: KartEvent, index: Map<string, number>): (Num | null)[] {
  return [
    e.id,
    e.tick,
    EVENTS.indexOf(e.type),
    e.kartId ? index.get(e.kartId) ?? -1 : -1,
    typeof e.x === 'number' ? q(e.x, 10) : null,
    typeof e.z === 'number' ? q(e.z, 10) : null,
    typeof e.value === 'number' ? e.value : null,
  ];
}

/**
 * One tick, serialized at most once per role (and once per phone). The stream route asks it for the
 * text each connection needs; nothing is built for a role nobody is watching.
 */
export class KartTickFrame {
  private sim: KartRaceSim;
  private hostText: string | null = null;
  private hostStaticText: string | null = null;
  private phoneTexts = new Map<string, string>();
  private incomingSet: Set<string> | null = null;
  private indexMap: Map<string, number> | null = null;
  private staticBlock: WireStatic | null = null;
  private metaCache: Pick<WireFrame, 'm' | 'a' | 'f' | 'w'> | null = null;
  private others: [Num, Num, Num, Num, Num][] | null = null;
  readonly raceId: string;
  readonly tick: number;

  constructor(sim: KartRaceSim) {
    this.sim = sim;
    this.raceId = sim.raceId;
    this.tick = sim.tick;
  }

  private incoming(): Set<string> {
    if (!this.incomingSet) {
      this.incomingSet = new Set();
      for (const h of this.sim.hazards) {
        if ((h.kind === 'red_shell' || h.kind === 'spiny_shell') && h.targetId) this.incomingSet.add(h.targetId);
      }
    }
    return this.incomingSet;
  }

  private index(): Map<string, number> {
    if (!this.indexMap) this.indexMap = new Map(this.sim.kartOrder.map((id, i) => [id, i]));
    return this.indexMap;
  }

  staticData(): WireStatic {
    if (!this.staticBlock) {
      const sim = this.sim;
      this.staticBlock = {
        trackId: sim.trackId,
        totalLaps: sim.totalLaps,
        speedClass: sim.speedClass,
        roster: sim.kartOrder.map((id) => {
          const k = sim.karts[id];
          return [k.id, k.name, k.avatar, k.color, k.isBot ? 1 : 0, k.kartStyle, k.sparksColor];
        }),
      };
    }
    return this.staticBlock;
  }

  private meta(): Pick<WireFrame, 'm' | 'a' | 'f' | 'w'> {
    if (this.metaCache) return this.metaCache;
    const sim = this.sim;
    const flags = (sim.waitingForOrientation ? M_WAITING : 0) | (sim.celebrationMs !== null ? M_CELEBRATING : 0) | (sim.chaosFired ? M_CHAOS : 0) | (sim.paused ? M_PAUSED : 0);
    const out: Pick<WireFrame, 'm' | 'a' | 'f' | 'w'> = {
      m: [
        Math.round(sim.elapsedMs),
        Math.round(sim.raceTimeMs),
        Math.round(sim.countdownMs),
        sim.finishCountdownMs !== null ? Math.round(sim.finishCountdownMs) : -1,
        flags,
        Math.max(0, Math.round(orientationLeftMs(sim))),
        Math.round(sim.resumeMs),
      ],
    };
    if (sim.announcement) out.a = sim.announcement;
    const fl = sim.stats.fastestLap;
    if (fl) out.f = [this.index().get(fl.racerId) ?? -1, fl.timeMs];
    if (sim.waitingForOrientation) {
      out.w = sim.kartOrder
        .map((id, i) => [i, id] as const)
        .filter(([, id]) => !sim.karts[id].isBot)
        .map(([i, id]) => [i, isOrientationReady(sim, id) ? 1 : 0]);
    }
    this.metaCache = out;
    return out;
  }

  private events(windowTicks: number, onlyKart?: string): (Num | null)[][] {
    const sim = this.sim;
    const out: (Num | null)[][] = [];
    for (const e of sim.events) {
      if (e.tick <= sim.tick - windowTicks) continue;
      if (onlyKart !== undefined && e.kartId !== onlyKart) continue;
      out.push(encodeEvent(sim, e, this.index()));
    }
    return out;
  }

  /** The TV's frame: every racer, hazard, coin and box. */
  host(withStatic = false): string {
    if (withStatic && this.hostStaticText) return this.hostStaticText;
    if (!withStatic && this.hostText) return this.hostText;
    const sim = this.sim;
    const incoming = this.incoming();
    const frame: WireFrame = {
      v: KART_WIRE_VERSION,
      r: sim.raceId,
      t: sim.tick,
      ...this.meta(),
      k: sim.kartOrder.map((id) => encodeKart(sim, sim.karts[id], incoming)),
      h: sim.hazards.map((h) => [idNumber(h.id), HAZARDS.indexOf(h.kind), q(h.x, 10), q(h.z, 10), q(h.angle, 100), q(h.age, 100), q(h.ttl, 100)]),
      e: this.events(HOST_EVENT_TICKS),
      c: bitsHex(sim.coins.map((c) => c.respawnTimer <= 0)),
      b: bitsHex(sim.itemBoxes.filter((b) => !b.isBonus).map((b) => b.respawnTimer <= 0)),
    };
    const bonus = sim.itemBoxes.filter((b) => b.isBonus && b.respawnTimer <= 0);
    if (bonus.length) frame.bb = bonus.map((b) => [idNumber(b.id), q(b.x, 10), q(b.z, 10), 1]);
    if (withStatic) frame.s = this.staticData();
    const text = JSON.stringify(frame);
    if (withStatic) this.hostStaticText = text;
    else this.hostText = text;
    return text;
  }

  /** A phone's frame: its own kart in full (if it races), where everyone is, and its own events. */
  phone(playerId: string, withStatic = false): string {
    const key = `${withStatic ? 1 : 0}:${playerId}`;
    const known = this.phoneTexts.get(key);
    if (known) return known;
    const sim = this.sim;
    if (!this.others) {
      this.others = sim.kartOrder.map((id) => {
        const k = sim.karts[id];
        return [q(k.x, 10), q(k.z, 10), k.rank, Math.min(k.lap, sim.totalLaps), k.finished ? F_FINISHED : 0];
      });
    }
    const frame: WireFrame = {
      v: KART_WIRE_VERSION,
      r: sim.raceId,
      t: sim.tick,
      ...this.meta(),
      o: this.others,
      h: sim.hazards.filter((h) => h.kind !== 'shockwave').map((h) => [HAZARDS.indexOf(h.kind), q(h.x, 10), q(h.z, 10)]),
    };
    const me = sim.karts[playerId];
    if (me) {
      frame.me = encodeKart(sim, me, this.incoming());
      frame.mi = this.index().get(playerId);
      frame.e = this.events(PHONE_EVENT_TICKS, playerId);
    }
    if (withStatic) frame.s = this.staticData();
    const text = JSON.stringify(frame);
    this.phoneTexts.set(key, text);
    return text;
  }
}

// These mirror kart-physics' orientation rules (B5) without importing it on the client.
export const ORIENTATION_TIMEOUT_MS = 20_000;

/** A racer whose phone sent nothing for this long has gone; the grid stops waiting for them. */
export const ORIENTATION_SILENT_MS = 4_000;
/** A phone that hasn't sent anything at all yet gets this long to show up. */
export const ORIENTATION_FIRST_INPUT_MS = 8_000;

export function isOrientationReady(sim: KartRaceSim, id: string): boolean {
  const k = sim.karts[id];
  if (!k || k.isBot) return true;
  if (sim.revokedPlayers?.has(id)) return true;
  const inp = sim.inputs[id];
  if (inp?.isHorizontal || inp?.isReady) return true;
  const heardAt = inp?.receivedAt || 0;
  if (!heardAt) return sim.orientationWaitTimerMs >= ORIENTATION_FIRST_INPUT_MS;
  return Date.now() - heardAt > ORIENTATION_SILENT_MS;
}

function orientationLeftMs(sim: KartRaceSim) {
  return ORIENTATION_TIMEOUT_MS - sim.orientationWaitTimerMs;
}

// ─── Client side ─────────────────────────────────────────────────────────────

/**
 * Turns frames back into the snapshot shape the scene, audio and HUD use. Keeps the roster, coins
 * and boxes between frames. A phone's other karts carry only position, rank and lap.
 */
export class KartFrameDecoder {
  private staticData: WireStatic | null = null;
  private raceId = '';
  private karts: SnapKart[] = [];

  /** Whether frames have arrived that can't be shown because the roster never came. */
  missingStatic = false;

  decode(text: string): KartTelemetrySnapshot | null {
    let frame: WireFrame;
    try {
      frame = JSON.parse(text);
    } catch {
      return null;
    }
    if (!frame || frame.v !== KART_WIRE_VERSION) return null;
    if (frame.r !== this.raceId) {
      this.raceId = frame.r;
      this.staticData = null;
      this.karts = [];
    }
    if (frame.s) {
      this.staticData = frame.s;
      this.karts = frame.s.roster.map(blankKart);
    }
    const st = this.staticData;
    if (!st) {
      this.missingStatic = true;
      return null;
    }
    this.missingStatic = false;
    const roster = st.roster;
    const track = KART_TRACKS[st.trackId] || KART_TRACKS['sunny-circuit'];

    let karts: SnapKart[];
    if (frame.k) {
      karts = frame.k.map((w, i) => decodeKart(roster[i], w));
    } else {
      karts = roster.map((r, i) => {
        const prev = this.karts[i] || blankKart(r);
        const o = frame.o?.[i];
        if (i === frame.mi && frame.me) return decodeKart(r, frame.me);
        if (!o) return prev;
        return { ...prev, x: o[0] / 10, z: o[1] / 10, rank: o[2], lap: o[3], finished: Boolean(o[4] & F_FINISHED) };
      });
    }
    this.karts = karts;

    const idx = (i: number | null | undefined) => (typeof i === 'number' && i >= 0 ? roster[i]?.[0] : undefined);
    const events: KartEvent[] = (frame.e || []).map((e) => ({
      id: e[0] as number,
      tick: e[1] as number,
      type: EVENTS[e[2] as number] || 'box',
      kartId: idx(e[3]),
      x: e[4] === null ? undefined : (e[4] as number) / 10,
      z: e[5] === null ? undefined : (e[5] as number) / 10,
      value: e[6] === null ? undefined : (e[6] as number),
    }));

    const hazards: KartTelemetrySnapshot['hazards'] = (frame.h || []).map((h, i) => frame.k
      ? { id: `haz_${h[0]}`, kind: HAZARDS[h[1]] || 'banana', x: h[2] / 10, z: h[3] / 10, angle: h[4] / 100, age: h[5] / 100, ttl: h[6] / 100 }
      : { id: `h${i}`, kind: HAZARDS[h[0]] || 'banana', x: h[1] / 10, z: h[2] / 10, angle: 0, age: 0, ttl: 0 });

    const coins = frame.c !== undefined
      ? track.coins.map((c, i) => ({ id: c.id, x: c.x, z: c.z, active: hexBit(frame.c!, i) }))
      : [];
    const itemBoxes: KartTelemetrySnapshot['itemBoxes'] = frame.b !== undefined
      ? track.itemBoxes.map((b, i) => ({ id: b.id, x: b.x, z: b.z, active: hexBit(frame.b!, i) }))
      : [];
    for (const bb of frame.bb || []) {
      itemBoxes.push({ id: `bonus_box_${bb[0]}`, x: bb[1] / 10, z: bb[2] / 10, active: bb[3] === 1, bonus: true });
    }

    const m = frame.m;
    const fastest = frame.f && idx(frame.f[0])
      ? { racerId: idx(frame.f[0])!, racerName: roster[frame.f[0]][1], timeMs: frame.f[1] }
      : null;
    return {
      roomCode: '',
      raceId: frame.r,
      trackId: st.trackId,
      totalLaps: st.totalLaps,
      speedClass: st.speedClass,
      elapsedMs: m[0],
      raceTimeMs: m[1],
      countdownMs: m[2],
      finishCountdownMs: m[3] >= 0 ? m[3] : null,
      waitingForOrientation: Boolean(m[4] & M_WAITING),
      celebrating: Boolean(m[4] & M_CELEBRATING),
      paused: Boolean(m[4] & M_PAUSED),
      resumeMs: m[6] || 0,
      chaosFired: Boolean(m[4] & M_CHAOS),
      orientationAutoStartMs: m[5],
      humanRacersStatus: (frame.w || []).map(([i, ready]) => ({
        id: roster[i][0], name: roster[i][1], avatar: roster[i][2], color: roster[i][3], isHorizontal: ready === 1,
      })),
      announcement: frame.a || null,
      fastestLap: fastest,
      karts,
      itemBoxes,
      coins,
      hazards,
      events,
      timestamp: Date.now(),
    };
  }
}

/** How long frames may arrive without a roster before the client reconnects to get one. */
const MISSING_STATIC_RECONNECT_MS = 1500;

/**
 * Opens the race stream for the TV (`role: 'host'`) or a phone (`role: 'player'`, with the player's
 * public id; spectators pass their own id too and just get no kart of their own). Calls `onSnapshot`
 * with each decoded frame of this race. Returns a function that closes it.
 */
export function openKartStream(
  opts: { roomCode: string; role: 'host' | 'player'; playerId?: string; raceId?: string },
  onSnapshot: (snap: KartTelemetrySnapshot) => void,
): () => void {
  const params = new URLSearchParams({ roomCode: opts.roomCode, role: opts.role });
  if (opts.playerId) params.set('pid', opts.playerId);
  const url = `/api/party/stream/kart?${params.toString()}`;
  const decoder = new KartFrameDecoder();
  let es: EventSource | null = null;
  let closed = false;
  let missingSince = 0;

  const open = () => {
    es = new EventSource(url);
    es.onmessage = (ev) => {
      if (!ev.data) return;
      const snap = decoder.decode(ev.data);
      if (!snap) {
        if (decoder.missingStatic) {
          const now = Date.now();
          if (!missingSince) missingSince = now;
          else if (now - missingSince > MISSING_STATIC_RECONNECT_MS && !closed) {
            missingSince = 0;
            es?.close();
            open();
          }
        }
        return;
      }
      missingSince = 0;
      if (opts.raceId && snap.raceId !== opts.raceId) return; // a late tick from the previous race
      onSnapshot(snap);
    };
  };
  open();
  return () => {
    closed = true;
    es?.close();
  };
}
