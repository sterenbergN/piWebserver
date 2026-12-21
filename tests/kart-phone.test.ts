import assert from 'node:assert/strict';
import test from 'node:test';
import type { KartTelemetrySnapshot } from '@/lib/party/kart-physics';
import {
  EMPTY_HUD,
  createSnapFeed,
  createStyleWriter,
  hudDelay,
  phoneHud,
  pickPhoneCue,
  quantizeSteer,
  sameHud,
  steerVisuals,
} from '@/components/party/kart/PhoneHud';

// The phone's cockpit re-rendered on every stream frame (and again for each buzz), and its steering
// gauges rewrote `left`/`width` every animation frame. It now redraws only when something shown
// changes, and an iPhone (no vibration) gets a sound and a red flash when hit.

type Kart = KartTelemetrySnapshot['karts'][number];

function kart(over: Partial<Kart> = {}): Kart {
  return {
    id: 'p1', name: 'Ann', avatar: '🦊', color: '#f00', isBot: false, kartStyle: 'classic', sparksColor: '#38bdf8',
    x: 0, z: 0, angle: 0, velAngle: 0, steer: 0, speed: 20, lap: 1, progress: 0, lateralOffset: 0, sampleIdx: 0,
    rank: 2, finished: false, finishRank: null, finishTimeMs: null, bestLapTimeMs: null, lastLapTimeMs: null,
    drifting: false, driftDir: 0, driftLevel: 0, driftCharge: 0, hopT: 0, launchRev: 0, boostTimer: 0,
    slipstreamTimer: 0, slipstreaming: false, goldenShroomTimer: 0, spinOutTimer: 0, shrinkTimer: 0, starTimer: 0,
    airT: 0, trick: false, offRoad: false, braking: false, autopilot: false, horn: false, hasIncomingShell: false,
    heldItem: null, itemRoulette: false, coins: 0, rankDelta: 0, onShortcut: false, statusText: null,
    ...over,
  };
}

function snap(karts: Kart[], over: Partial<KartTelemetrySnapshot> = {}): KartTelemetrySnapshot {
  return {
    roomCode: '', raceId: 'r1', trackId: 'sunny-circuit', totalLaps: 3, speedClass: '150cc', elapsedMs: 10_000,
    raceTimeMs: 5_000, orientationAutoStartMs: 0, countdownMs: 0, finishCountdownMs: null, celebrating: false, paused: false, resumeMs: 0,
    announcement: null, chaosFired: false, karts, itemBoxes: [], coins: [], hazards: [], events: [], timestamp: 0,
    ...over,
  };
}

test('a frame where only positions and speed moved does not re-render the cockpit', () => {
  const a = phoneHud(snap([kart(), kart({ id: 'p2', rank: 1 })]), 'p1');
  const b = phoneHud(snap([kart({ x: 40, z: 12, speed: 31, angle: 1.2 }), kart({ id: 'p2', rank: 1, x: 50 })], { elapsedMs: 10_100, raceTimeMs: 5_100 }), 'p1');
  assert.equal(sameHud(a, b), true);
});

test('what a racer sees changing does re-render: rank, item, coins, drift tier, countdown second', () => {
  const base = phoneHud(snap([kart()]), 'p1');
  assert.equal(sameHud(base, phoneHud(snap([kart({ rank: 1 })]), 'p1')), false);
  assert.equal(sameHud(base, phoneHud(snap([kart({ heldItem: 'banana' })]), 'p1')), false);
  assert.equal(sameHud(base, phoneHud(snap([kart({ coins: 1 })]), 'p1')), false);
  assert.equal(sameHud(base, phoneHud(snap([kart({ drifting: true, driftLevel: 1 })]), 'p1')), false);
  assert.equal(sameHud(base, phoneHud(snap([kart({ hasIncomingShell: true })]), 'p1')), false);
  const c3 = phoneHud(snap([kart()], { countdownMs: 2_600 }), 'p1');
  const c3b = phoneHud(snap([kart()], { countdownMs: 2_100 }), 'p1');
  const c2 = phoneHud(snap([kart()], { countdownMs: 1_900 }), 'p1');
  assert.equal(c3.countdownSec, 3);
  assert.equal(sameHud(c3, c3b), true);
  assert.equal(sameHud(c3, c2), false);
});

test('drift charge is drawn in 10% steps, so a held drift re-renders a few times, not every frame', () => {
  const at = (pct: number) => phoneHud(snap([kart({ drifting: true, driftCharge: pct })]), 'p1');
  assert.equal(sameHud(at(41), at(44)), true);
  assert.equal(sameHud(at(44), at(56)), false);
});

test("a racer's HUD ignores other karts' ranks; a spectator's standings follow them", () => {
  const racerA = phoneHud(snap([kart(), kart({ id: 'p2', rank: 1 }), kart({ id: 'p3', rank: 3 })]), 'p1');
  const racerB = phoneHud(snap([kart(), kart({ id: 'p2', rank: 3 }), kart({ id: 'p3', rank: 1 })]), 'p1');
  assert.equal(sameHud(racerA, racerB), true);

  const watchA = phoneHud(snap([kart(), kart({ id: 'p2', rank: 1 }), kart({ id: 'p3', rank: 3 })]), 'spectator');
  const watchB = phoneHud(snap([kart(), kart({ id: 'p2', rank: 3 }), kart({ id: 'p3', rank: 1 })]), 'spectator');
  assert.equal(watchA.hasKart, false);
  assert.deepEqual(watchA.standings.map((s) => s.id), ['p2', 'p1', 'p3']);
  assert.equal(sameHud(watchA, watchB), false);
});

test('renders are held at least 50 ms apart', () => {
  assert.equal(hudDelay(1000, -Infinity), 0);
  assert.equal(hudDelay(1000, 980), 30);
  assert.equal(hudDelay(1000, 950), 0);
  assert.equal(sameHud(null, null), true);
  assert.equal(sameHud(EMPTY_HUD, null), false);
});

test('the feed hands the newest frame to every listener until it unsubscribes', () => {
  const feed = createSnapFeed();
  const seen: (string | null)[] = [];
  const off = feed.subscribe((s) => seen.push(s?.raceId ?? null));
  feed.push(snap([kart()]));
  feed.push(null);
  off();
  feed.push(snap([kart()], { raceId: 'r2' }));
  assert.deepEqual(seen, ['r1', null]);
  assert.equal(feed.latest()?.raceId, 'r2');
});

test('an iPhone (no vibration) hears a hit and sees a strong red flash; Android still buzzes', () => {
  const iphoneHit = pickPhoneCue('hit', undefined, false);
  assert.equal(iphoneHit?.vibrate, null);
  assert.equal(iphoneHit?.sound, 'hit');
  assert.equal(iphoneHit?.strongFlash, true);

  const iphoneMissile = pickPhoneCue('incoming', undefined, false);
  assert.equal(iphoneMissile?.sound, 'warning');
  assert.equal(iphoneMissile?.strongFlash, true);

  const androidHit = pickPhoneCue('hit', undefined, true);
  assert.deepEqual(androidHit?.vibrate, [90, 40, 110]);
  assert.equal(androidHit?.sound, null);
  assert.equal(androidHit?.strongFlash, false);
  assert.deepEqual(pickPhoneCue('incoming', undefined, true)?.vibrate, [120, 60, 120, 60, 200]);

  // Buzz-only cues stay quiet on an iPhone (a coin), or get the faintest tick (a drift tier)
  assert.equal(pickPhoneCue('coin', undefined, false), null);
  assert.equal(pickPhoneCue('drift_tier', 2, false)?.sound, 'tick');
  assert.equal(pickPhoneCue('coin', undefined, true)?.vibrate, 10);
  // A boost still flashes cyan everywhere
  assert.equal(pickPhoneCue('boost', undefined, false)?.flash, '#22d3ee');
});

test('steering gauges move by transform only, and a still wheel writes no styles', () => {
  assert.equal(quantizeSteer(-0.0001), 0);
  assert.equal(quantizeSteer(2), 1);
  const full = steerVisuals(1);
  assert.equal(full.knob46, 'translateX(46.00%)');
  assert.equal(full.knob44, 'translateX(44.00%)');
  assert.equal(steerVisuals(-0.5).fill, 'scaleX(-0.5)');
  assert.equal(steerVisuals(0).fillOpacity, '0');

  const written: string[] = [];
  const el = { style: { setProperty: (name: string, value: string) => written.push(`${name}=${value}`) } };
  const out = createStyleWriter();
  const frame = (steer: number) => {
    const v = steerVisuals(steer);
    out.set('bar', el, 'transform', v.knob46);
    out.set('fill', el, 'opacity', v.fillOpacity);
  };
  frame(0.3);
  frame(0.3);
  frame(0.3001); // below a 0.5% step
  assert.equal(out.writes, 2);
  frame(0.4);
  assert.equal(out.writes, 3); // opacity unchanged, only the transform

  // A remounted element is written even if the value matches
  const el2 = { style: { setProperty: () => {} } };
  out.set('bar', el2, 'transform', steerVisuals(0.4).knob46);
  assert.equal(out.writes, 4);
});
