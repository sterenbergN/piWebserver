import test from 'node:test';
import { strict as assert } from 'node:assert';
import { useTempDataDir } from './party-helpers';

// Kart Clash wave 1 fixes: each test here failed on the code before its fix.

let engine: typeof import('../lib/party/engine');
let phys: typeof import('../lib/party/kart-physics');
let shared: typeof import('../lib/party/kart-shared');
let wire: typeof import('../lib/party/kart-wire');
let recovery: typeof import('../lib/party/kart-recovery');

test.before(async () => {
  await useTempDataDir();
  engine = await import('../lib/party/engine');
  phys = await import('../lib/party/kart-physics');
  shared = await import('../lib/party/kart-shared');
  wire = await import('../lib/party/kart-wire');
  recovery = await import('../lib/party/kart-recovery');
});

const humans = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `h${i}`, name: `Human ${i}`, avatarColor: '#fff' }));

function raceSim(room: string, opts: Partial<Parameters<typeof phys.createKartSimulation>[0]> = {}, humanCount = 1) {
  const sim = phys.createKartSimulation({
    roomCode: room,
    raceId: `${room}-r`,
    trackId: 'sunny-circuit',
    racers: phys.buildKartRacers(humans(humanCount), true, 8),
    ...opts,
  });
  return sim;
}

async function startRoom(names: string[]) {
  const { roomCode, hostId } = await engine.createRoom('kart-clash');
  const keys: string[] = [];
  for (const n of names) keys.push(((await engine.joinRoom(roomCode, n)) as { playerId: string }).playerId);
  await engine.processAction(roomCode, hostId, { type: 'SET_KART_CONFIG', format: 'grand-prix', totalRaces: 3, aiBots: true });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  return { roomCode, hostId, keys };
}

test('B1: bots keep the same id from race to race, so their Cup points add up', async () => {
  const { roomCode, hostId } = await startRoom(['Ann', 'Bob']);
  const botIdsPerRace: string[][] = [];
  for (let race = 0; race < 2; race++) {
    await engine.processAction(roomCode, hostId, { type: 'LOCK_TRACK_VOTE' });
    const sim = phys.getKartSimulation(roomCode)!;
    botIdsPerRace.push(Object.values(sim.karts).filter((k) => k.isBot).map((k) => `${k.id}=${k.name}`).sort());
    await engine.processAction(roomCode, hostId, { type: 'FINISH_KART_RACE' });
    await engine.processAction(roomCode, hostId, { type: 'NEXT_KART_STEP' });
  }
  assert.deepEqual(botIdsPerRace[0], botIdsPerRace[1], 'the same bots, with the same ids, in every race');
  const state = (await engine.getGameState(roomCode))!;
  const scores = Object.values(state.gameData.botScores as Record<string, { name: string; score: number }>);
  assert.equal(scores.length, 6, 'one Cup entry per bot, not one per grid slot and race');
  assert.equal(new Set(scores.map((s) => s.name)).size, 6);
  phys.stopKartSimulation(roomCode);
});

test('B1: a bot id comes from its name', () => {
  const racers = phys.buildKartRacers(humans(1), true, 8);
  for (const r of racers.filter((x) => x.isBot)) assert.equal(r.id, phys.botIdFor(r.name));
});

test('B2: Normal bots are never faster than a human, and a bot far ahead lifts off', () => {
  const sim = raceSim('KB2');
  sim.botLevel = 'normal';
  const bot = Object.values(sim.karts).find((k) => k.isBot)!;
  bot.aiSkill = 1.05;
  bot.totalProgress = 1;
  assert.ok(phys.botSpeedFactor(sim, bot, 1) <= 1, 'level with the best human: no faster than a classic kart');
  const level = shared.BOT_LEVELS.normal;
  // ~3 seconds ahead of the best human: well past the 1.5s cap
  const lapsPerSec = phys.SPEED_CLASSES['150cc'].maxSpeed / sim.track.totalLength;
  assert.ok(phys.botSpeedFactor(sim, bot, 1 - lapsPerSec * (level.leadCapSec + 1.5)) <= 0.8 + 1e-9);
  // Just a little ahead: already easing
  assert.ok(phys.botSpeedFactor(sim, bot, 1 - lapsPerSec * 1) < 1);
  phys.stopKartSimulation('KB2');
});

test('B3: autopilot only keeps a dropped-out kart moving (85% speed, no drifts or items)', () => {
  const sim = raceSim('KB3', { itemsMode: 'pure' });
  sim.countdownMs = 0;
  const me = sim.karts.h0;
  me.heldItem = 'mushroom';
  sim.inputs.h0.updatedAt = 0; // the phone went quiet
  let maxSpeed = 0;
  let drifted = false;
  let settled = 0; // ticks since the last boost pad, tow or jump (their extra speed fades out slowly)
  for (let i = 0; i < 30 * 25; i++) {
    sim.inputs.h0.updatedAt = 0;
    me.heldItem = me.heldItem || 'mushroom';
    me.itemHeldFor = 30;
    phys.stepKartSimulation(sim, 1 / 30);
    settled = me.boostTimer > 0 || me.starTimer > 0 || me.airTimer > 0 || me.slipstreamActive ? 0 : settled + 1;
    if (settled > 60) maxSpeed = Math.max(maxSpeed, me.speed);
    drifted ||= me.drifting;
  }
  assert.ok(me.autopilot);
  const top = phys.SPEED_CLASSES['150cc'].maxSpeed * shared.KART_STYLES.classic.topSpeed;
  assert.ok(maxSpeed <= top * phys.AUTOPILOT_SPEED + 0.5, `autopilot top speed ${maxSpeed.toFixed(1)} stays under 85% of ${top}`);
  assert.equal(drifted, false, 'no drifting');
  assert.equal(me.heldItem, 'mushroom', 'never fires an item');
  phys.stopKartSimulation('KB3');
});

test('B4: catch-up goes by distance to the leader, items too', () => {
  assert.equal(phys.catchUpBoost(1), 0, 'close behind: no tow');
  assert.ok(Math.abs(phys.catchUpBoost(20) - 0.1) < 1e-9, 'far behind: +10% top speed');
  const sim = raceSim('KB4');
  // 5th place but right on the leader's bumper: front-of-pack items (never a homing drone)
  for (let i = 0; i < 300; i++) {
    const item = phys.rollWeightedItem(sim, 5, 0);
    assert.ok(['banana', 'green_shell', 'fake_box', 'super_horn', 'mushroom'].includes(item), item);
  }
  // 2nd place but far behind: comeback items show up
  const far = new Set(Array.from({ length: 300 }, () => phys.rollWeightedItem(sim, 2, 20)));
  assert.ok(far.has('golden_mushroom') || far.has('star'), 'a distant 2nd gets comeback items');
  phys.stopKartSimulation('KB4');
});

test('B5: the grid doesn\'t wait for phones that went quiet or left', () => {
  const sim = raceSim('KB5', { requireOrientation: true }, 3);
  // h0 is ready, h1 left the room, h2's phone sent a packet 10s ago and nothing since
  phys.updateKartInput('KB5', 'h0', { isHorizontal: true });
  phys.revokeKartPlayer('KB5', 'h1');
  phys.updateKartInput('KB5', 'h2', { isHorizontal: false });
  sim.inputs.h2.receivedAt = Date.now() - 10_000;
  phys.stepKartSimulation(sim, 1 / 30);
  assert.equal(sim.waitingForOrientation, false, 'the countdown starts straight away');

  // A phone that's connected but still upright is waited for
  const sim2 = raceSim('KB5b', { requireOrientation: true }, 2);
  phys.updateKartInput('KB5b', 'h0', { isHorizontal: true });
  phys.updateKartInput('KB5b', 'h1', { isHorizontal: false });
  for (let i = 0; i < 30; i++) phys.stepKartSimulation(sim2, 1 / 30);
  assert.equal(sim2.waitingForOrientation, true);
  phys.stopKartSimulation('KB5');
  phys.stopKartSimulation('KB5b');
});

test('B6: a room left RACING by a server restart gets its race back', async () => {
  const { roomCode, hostId } = await startRoom(['Cy']);
  await engine.processAction(roomCode, hostId, { type: 'LOCK_TRACK_VOTE' });
  const before = (await engine.getGameState(roomCode))!;
  assert.equal(before.phase, 'RACING');
  const oldRace = before.hostData.raceId;
  phys.stopKartSimulation(roomCode); // what a restart does to the in-memory race

  assert.equal(await recovery.recoverStrandedKartRace(roomCode), true);
  const after = (await engine.getGameState(roomCode))!;
  assert.equal(after.phase, 'RACING');
  assert.ok(phys.getKartSimulation(roomCode), 'a race is running again');
  assert.notEqual(after.hostData.raceId, oldRace, 'as a new race, so the TV and phones pick it up');
  assert.equal(after.gameData.raceNumber, before.gameData.raceNumber, 'the same race of the Grand Prix');
  phys.stopKartSimulation(roomCode);

  // The game's own actions notice too
  await engine.processAction(roomCode, hostId, { type: 'FORCE_START_COUNTDOWN' });
  assert.ok(phys.getKartSimulation(roomCode));
  phys.stopKartSimulation(roomCode);
});

test('B8: laps follow the class, and the finish window follows the laps', async () => {
  assert.equal(shared.defaultKartLaps('50cc'), 2);
  assert.equal(shared.defaultKartLaps('200cc'), 3);
  const { roomCode, hostId } = await engine.createRoom('kart-clash');
  await engine.joinRoom(roomCode, 'Di');
  await engine.processAction(roomCode, hostId, { type: 'SET_KART_CONFIG', speedClass: '50cc' });
  await engine.processAction(roomCode, hostId, { type: 'START_GAME' });
  await engine.processAction(roomCode, hostId, { type: 'LOCK_TRACK_VOTE' });
  assert.equal(phys.getKartSimulation(roomCode)!.totalLaps, 2);
  phys.stopKartSimulation(roomCode);

  assert.equal(phys.finishWindowMs(5), 50_000);
});

test('B8: a human still driving home isn\'t given a DNF when the window closes', () => {
  const sim = raceSim('KB8', { totalLaps: 2, itemsMode: 'pure' }, 2);
  sim.countdownMs = 0;
  const done = sim.karts.h0;
  done.finished = true;
  done.finishRank = 1;
  done.finishTimeMs = 60_000;
  sim.nextFinishRank = 2;
  sim.finishCountdownMs = 100; // the window is about to close
  const slow = sim.karts.h1;
  // Nearly home (70% round the last lap) and driving (fresh input)
  const samples = sim.track.samples;
  const at = Math.floor(samples.length * 0.7);
  Object.assign(slow, { x: samples[at].x, z: samples[at].z, angle: samples[at].angle, velAngle: samples[at].angle, sampleIdx: at, lap: 2, progress: 0.7, totalProgress: 1.7, passedHalfway: true, speed: 0 });
  for (let i = 0; i < 30; i++) {
    phys.updateKartInput('KB8', 'h1', { steer: 0, brake: true });
    phys.stepKartSimulation(sim, 1 / 30);
  }
  assert.equal(sim.completed, false, 'the race waits for them');
  assert.equal(slow.dnf, false);
  phys.stopKartSimulation('KB8');
});

test('B10: Lightning is one hit however many it zaps; a rocket start isn\'t a drift', () => {
  const sim = raceSim('KB10');
  sim.countdownMs = 0;
  sim.karts.h0.heldItem = 'lightning';
  phys.fireKartItem(sim, 'h0');
  assert.equal(sim.stats.hits.h0, 1);

  const sim2 = raceSim('KB10b');
  sim2.waitingForOrientation = false;
  sim2.countdownMs = 900;
  for (let i = 0; i < 40; i++) {
    phys.updateKartInput('KB10b', 'h0', { drift: true });
    phys.stepKartSimulation(sim2, 1 / 30);
  }
  assert.ok(sim2.karts.h0.boostTimer > 0, 'the rocket start fired');
  assert.equal(sim2.stats.drifts.h0 || 0, 0);
  phys.stopKartSimulation('KB10');
  phys.stopKartSimulation('KB10b');
});

test('B11: a rocket start rewards timing', () => {
  assert.equal(phys.rocketStartTier(0), 0);
  assert.equal(phys.rocketStartTier(0.15), 1, 'pressed late');
  assert.equal(phys.rocketStartTier(0.8), 3, 'pressed as the 1 lit up');
  assert.equal(phys.rocketStartTier(1.2), 2);
  assert.equal(phys.rocketStartTier(1.45), 1, 'pressed early');
  assert.equal(phys.rocketStartTier(2), 0, 'flooded');
  const boostFor = (hold: number) => {
    const sim = raceSim(`KB11${hold}`);
    sim.waitingForOrientation = false;
    sim.countdownMs = Math.round(hold * 1000) + 34;
    phys.updateKartInput(sim.roomCode, 'h0', { drift: true });
    for (let i = 0; i < 60 && sim.countdownMs > 0; i++) phys.stepKartSimulation(sim, 1 / 30);
    phys.stopKartSimulation(sim.roomCode);
    return sim.karts.h0.boostTimer;
  };
  assert.ok(boostFor(0.8) > boostFor(0.15) + 0.5, 'a perfect launch beats a late one');
});

test('Names: nothing players see is borrowed from a commercial kart game', () => {
  const shown = JSON.stringify([shared.ITEM_META, shared.DRIFT_TIER_LABELS, Object.values(shared.SPEED_CLASS_META).map((m) => m.label),
    phys.buildKartRacers([], true, 8).map((b) => b.name)]);
  for (const word of ['Mushroom', 'Shell', 'Super Star', 'Super Horn', 'Fake Box', 'TURBO', 'Peach', 'Yoshi', 'Toad', 'Bowser', 'Wario', 'Donkey']) {
    assert.ok(!shown.includes(word), `"${word}" is gone`);
  }
  assert.ok(!/\d+cc\b/.test(shown), 'classes have names, not engine sizes');
});

test('P2: a TV frame is ~1 KB and decodes to the full snapshot', () => {
  const sim = raceSim('KP2', {}, 2);
  sim.countdownMs = 0;
  for (const id of ['h0', 'h1']) sim.inputs[id].updatedAt = 0;
  for (let i = 0; i < 300; i++) phys.stepKartSimulation(sim, 1 / 30);
  const full = phys.getKartSnapshot(sim);
  const frame = new wire.KartTickFrame(sim);
  const text = frame.host(true);
  assert.ok(frame.host().length < 2000, `TV frame ${frame.host().length} B (was ${JSON.stringify(full).length})`);
  const snap = new wire.KartFrameDecoder().decode(text)!;
  assert.equal(snap.karts.length, full.karts.length);
  for (let i = 0; i < full.karts.length; i++) {
    const a = full.karts[i];
    const b = snap.karts[i];
    for (const key of Object.keys(a) as (keyof typeof a)[]) {
      const va = a[key];
      const vb = b[key];
      if (typeof va === 'number') assert.ok(Math.abs(va - (vb as number)) < 0.06, `${key}: ${va} vs ${vb}`);
      else assert.deepEqual(vb, va, key);
    }
  }
  assert.deepEqual(snap.coins.map((c) => c.active), full.coins.map((c) => c.active));
  assert.deepEqual(snap.itemBoxes.map((c) => c.active), full.itemBoxes.map((c) => c.active));
  assert.equal(snap.hazards.length, full.hazards.length);

  // A phone gets its own kart in full and everyone's place, in well under 1 KB
  const phone = frame.phone('h1', false);
  assert.ok(phone.length < 1000, `phone frame ${phone.length} B`);
  const dec = new wire.KartFrameDecoder();
  dec.decode(frame.phone('h1', true));
  const mine = dec.decode(phone)!;
  assert.equal(mine.karts.find((k) => k.id === 'h1')!.coins, sim.karts.h1.coins);
  assert.equal(mine.karts.find((k) => k.id === 'h0')!.rank, sim.karts.h0.rank);
  phys.stopKartSimulation('KP2');
});

test('P2: a client that missed the roster asks again rather than showing nothing', () => {
  const sim = raceSim('KP2b');
  const dec = new wire.KartFrameDecoder();
  assert.equal(dec.decode(new wire.KartTickFrame(sim).host(false)), null);
  assert.equal(dec.missingStatic, true);
  phys.stopKartSimulation('KP2b');
});

test('P3: bots look up where boxes sit once, not every tick', () => {
  const sim = raceSim('KP3');
  sim.countdownMs = 0;
  phys.stepKartSimulation(sim, 1 / 30);
  assert.ok(sim.itemBoxes.every((b) => b.proj), 'every box has its road position cached');
  phys.stopKartSimulation('KP3');
});

test('a race can be paused: nothing moves, and it restarts on a 3-2-1 with the same clock and inputs', async () => {
  const { roomCode, hostId, keys } = await startRoom(['Ann', 'Bob']);
  await engine.processAction(roomCode, hostId, { type: 'LOCK_TRACK_VOTE' });
  const sim = phys.getKartSimulation(roomCode)!;
  clearInterval(sim.timer); // step it by hand
  sim.waitingForOrientation = false;
  sim.countdownMs = 0;
  for (let i = 0; i < 60; i++) phys.stepKartSimulation(sim, 1 / 30);
  assert.equal((await engine.processAction(roomCode, keys[1], { type: 'PAUSE_GAME' })).success, false, 'only the host or the VIP');
  assert.deepEqual(await engine.processAction(roomCode, hostId, { type: 'PAUSE_GAME' }), { success: true });
  assert.ok((await engine.getGameState(roomCode))!.paused, 'phones and the TV hear about it');
  assert.equal(phys.holdKartRace(sim, 5000), true);
  assert.equal(sim.paused, true);
  const human = Object.values(sim.karts).find((k) => !k.isBot)!;
  sim.inputs[human.id] = { ...sim.inputs[human.id], useItem: true, updatedAt: 1 };
  phys.holdKartRace(sim, 16);
  assert.equal(sim.inputs[human.id].useItem, false, 'a tap during the pause doesn’t fire an item later');
  assert.ok(Date.now() - sim.inputs[human.id].updatedAt < 1000, 'a quiet phone isn’t put on autopilot by the pause');

  const decoder = new wire.KartFrameDecoder();
  const held = decoder.decode(new wire.KartTickFrame(sim).host(true))!;
  assert.deepEqual([held.paused, held.resumeMs], [true, 0]);

  assert.deepEqual(await engine.processAction(roomCode, hostId, { type: 'RESUME_GAME' }), { success: true });
  assert.equal((await engine.getGameState(roomCode))!.paused, undefined);
  assert.equal(sim.resumeMs, phys.RESUME_COUNTDOWN_MS);
  assert.equal(phys.holdKartRace(sim, 1000), true, 'still counting down');
  assert.deepEqual([decoder.decode(new wire.KartTickFrame(sim).host())!.paused, decoder.decode(new wire.KartTickFrame(sim).host())!.resumeMs], [false, 2000]);
  phys.holdKartRace(sim, 2000);
  assert.equal(phys.holdKartRace(sim, 16), false, 'racing again');
  await engine.processAction(roomCode, hostId, { type: 'QUIT_GAME' });
});

test('a paused race’s loop doesn’t step it, and does once it’s resumed', async () => {
  const sim = raceSim('PAUSEL');
  sim.countdownMs = 5000;
  phys.startKartSimulationLoop(sim);
  assert.equal(phys.setKartPaused('PAUSEL', true), true);
  const tick = sim.tick;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(sim.tick, tick, 'held');
  phys.setKartPaused('PAUSEL', false);
  assert.equal(sim.resumeMs, 0, 'the start countdown is wait enough');
  for (let i = 0; i < 100 && sim.tick === tick; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(sim.tick > tick, 'moving again');
  phys.stopKartSimulation('PAUSEL');
  assert.equal(phys.setKartPaused('PAUSEL', true), false, 'no race, nothing to pause');
});

test('a race that was paused when the server restarted still comes back', async () => {
  const { roomCode, hostId } = await startRoom(['Ann', 'Bob']);
  await engine.processAction(roomCode, hostId, { type: 'LOCK_TRACK_VOTE' });
  assert.deepEqual(await engine.processAction(roomCode, hostId, { type: 'PAUSE_GAME' }), { success: true });
  phys.stopKartSimulation(roomCode); // what a restart does: the race only lives in memory
  assert.equal(await recovery.recoverStrandedKartRace(roomCode), true);
  assert.equal((await engine.getGameState(roomCode))!.paused, undefined);
  assert.equal(phys.getKartSimulation(roomCode)!.paused, false);
  await engine.processAction(roomCode, hostId, { type: 'QUIT_GAME' });
});

test('the hard tracks have hazards of their own, and there is always a way past', async () => {
  const tracks = await import('../lib/party/kart-tracks');
  const of = (id: 'neon-starway' | 'volcano-inferno' | 'cyber-metro') => tracks.KART_TRACKS[id].features.filter((f) => f.kind === 'moving_hazard');
  assert.ok(of('neon-starway').every((f) => f.pattern === 'circle'));
  assert.ok(of('volcano-inferno').every((f) => f.pattern === 'geyser'));
  assert.ok(of('cyber-metro').every((f) => f.pattern === 'gate'));
  for (const id of ['neon-starway', 'volcano-inferno', 'cyber-metro'] as const) {
    const track = tracks.KART_TRACKS[id];
    for (const progress of new Set(of(id).map((f) => f.progress))) {
      const row = of(id).filter((f) => f.progress === progress);
      const half = tracks.getTrackBoundsAt(track, progress).halfRoad;
      for (let t = 0; t < 12; t += 0.05) {
        const live = row.filter((f) => tracks.hazardDanger(f, t).live).map((f) => ({ lat: tracks.getMovingHazardPosition(track, f, t).lateralOffset, reach: f.radius! + 1.4 }));
        let clear = false;
        for (let lane = -half; lane <= half; lane += 0.5) if (live.every((h) => Math.abs(lane - h.lat) > h.reach)) clear = true;
        assert.ok(clear, `${id} at ${progress}, ${t.toFixed(2)}s: no clear lane`);
        if (id === 'volcano-inferno') assert.ok(live.length <= 1, 'one vent at a time');
      }
    }
  }
  // A vent only hurts while it erupts, and always warns first
  const vent = of('volcano-inferno')[0];
  let warned = 0;
  for (let t = 0; t < tracks.GEYSER_CYCLE_SEC; t += 0.05) {
    const d = tracks.hazardDanger(vent, t);
    if (!d.live && d.warn > 0) warned += 0.05;
  }
  assert.ok(warned > 0.8, `about a second of warning (${warned.toFixed(2)}s)`);
});

test('Normal bots mostly get past the hard tracks’ hazards', async () => {
  for (const trackId of ['neon-starway', 'volcano-inferno', 'cyber-metro'] as const) {
    const sim = raceSim(`HZ_${trackId}`, { trackId, itemsMode: 'pure', requireOrientation: false }, 0);
    sim.countdownMs = 0;
    const labels = new Set(sim.track.features.filter((f) => f.kind === 'moving_hazard').map((f) => f.label));
    let hits = 0;
    const was: Record<string, boolean> = {};
    for (let i = 0; i < 30 * 75; i++) {
      phys.stepKartSimulation(sim, 1 / 30);
      for (const k of Object.values(sim.karts)) {
        const hit = k.spinOutTimer > 0 && labels.has(k.statusText || '');
        if (hit && !was[k.id]) hits++;
        was[k.id] = hit;
      }
    }
    const laps = Object.values(sim.karts).reduce((n, k) => n + k.totalProgress, 0);
    assert.ok(laps > 6, `${trackId}: the pack gets round (${laps.toFixed(1)} laps)`);
    // Measured over 8 races a track: 0.5-0.7 a lap, the same as the old side-to-side hazards (0.4-0.8)
    assert.ok(hits / laps < 1.2, `${trackId}: ${hits} hits in ${laps.toFixed(1)} laps`);
  }
});
