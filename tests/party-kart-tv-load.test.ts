import test from 'node:test';
import { strict as assert } from 'node:assert';

// The TV draws the whole track once per split-screen tile, so what it draws for each racer decides
// whether a race with more than two people runs smoothly. These build the real scene on a stand-in
// renderer that only counts.

type SceneModule = typeof import('../components/party/kart/kartScene');
let kart: SceneModule;
let phys: typeof import('../lib/party/kart-physics');
let rate: typeof import('../lib/party/kart-input-rate');
let tracks: typeof import('../lib/party/kart-tracks');
const saved: Record<string, PropertyDescriptor | undefined> = {};

const noop = () => {};
const ctx = new Proxy({} as Record<string, unknown>, {
  get: (_t, p) => (p === 'measureText' ? () => ({ width: 10 })
    : p === 'getImageData' || p === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) })
      : /^create.*Gradient$/.test(String(p)) ? () => ({ addColorStop: noop }) : noop),
  set: () => true,
});

test.before(async () => {
  const g = globalThis as Record<string, unknown>;
  for (const k of ['document', 'window', 'navigator']) saved[k] = Object.getOwnPropertyDescriptor(g, k);
  g.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
  g.window = { devicePixelRatio: 1 };
  Object.defineProperty(g, 'navigator', { value: { userAgent: 'Chrome', hardwareConcurrency: 8 }, configurable: true });
  kart = await import('../components/party/kart/kartScene');
  phys = await import('../lib/party/kart-physics');
  rate = await import('../lib/party/kart-input-rate');
  tracks = await import('../lib/party/kart-tracks');
});
test.after(() => {
  kart.setKartRendererFactory(null);
  for (const [k, d] of Object.entries(saved)) {
    if (d) Object.defineProperty(globalThis, k, d);
    else delete (globalThis as Record<string, unknown>)[k];
  }
});

/** A scene with `humans` racers on a renderer that counts its draws of the whole scene. */
function tv(humans: number, trackId: keyof typeof tracks.KART_TRACKS = 'sunny-circuit') {
  const drawn = { scenes: 0 };
  let ratio = 1;
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 1 },
    setPixelRatio: (r: number) => { ratio = r; },
    getPixelRatio: () => ratio,
    setScissorTest: noop, setClearColor: noop, setViewport: noop, setScissor: noop, setSize: noop, clear: noop, dispose: noop, forceContextLoss: noop,
    render: () => { drawn.scenes++; },
  };
  kart.setKartRendererFactory(() => renderer as never);
  const scene = new kart.KartScene({} as HTMLCanvasElement, tracks.KART_TRACKS[trackId]);
  const people = Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, avatar: '🙂', avatarColor: '#f00' }));
  const sim = phys.createKartSimulation({ roomCode: 'TVLD', trackId, racers: phys.buildKartRacers(people) } as never);
  scene.setSnapshot(phys.getKartSnapshot(sim));
  return { scene, drawn };
}

const frame = (scene: InstanceType<SceneModule['KartScene']>, at: number) => scene.render(at, 'split', 1600, 900);

test('a third racer adds one view of the track, not two', () => {
  for (const [humans, views] of [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]) {
    const { scene, drawn } = tv(humans);
    frame(scene, 1000);
    assert.equal(drawn.scenes, views, `${humans} racing`);
    assert.equal(scene.drawsSpareTile, false);
  }
  // A screen pinned to the best quality still gets the camera on the leader in the spare tile.
  const { scene, drawn } = tv(3);
  scene.setQualityMode('high');
  frame(scene, 1000);
  assert.equal(drawn.scenes, 4);
  assert.equal(scene.drawsSpareTile, true);
});

test('a race with three or more starts a level down, and two or fewer start at the best', () => {
  for (const [humans, level] of [[1, 0], [2, 0], [3, 1], [6, 1]]) {
    const { scene } = tv(humans);
    frame(scene, 1000);
    assert.equal(scene.getQualityStatus().level, level, `${humans} racing`);
  }
});

test('no material is shared by plain, instanced and instance-coloured meshes', () => {
  const { scene } = tv(3, 'neon-starway');
  const kinds = new Map<unknown, Set<string>>();
  (scene as unknown as { scene: { traverse: (f: (o: Record<string, unknown>) => void) => void } }).scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const mat of [o.material].flat()) {
      if (!kinds.has(mat)) kinds.set(mat, new Set());
      kinds.get(mat)!.add(!o.isInstancedMesh ? 'plain' : o.instanceColor ? 'coloured' : 'instanced');
    }
  });
  assert.ok(kinds.size > 10);
  assert.deepEqual([...kinds.values()].filter((k) => k.size > 1).map((k) => [...k]), []);
});

test('the phones together send about as much however many are racing', () => {
  /** What one phone sends in 10 s of steady weaving, looking every 25 ms. */
  const sends = (racers: number) => {
    let n = 0;
    let last = { steer: 0, at: 0 };
    for (let now = 0; now < 10_000; now += 25) {
      const steer = Math.sin(now / 400);
      if (!rate.inputDue({ turned: Math.abs(steer - last.steer), held: false, sinceMs: now - last.at, racers })) continue;
      n++;
      last = { steer, at: now };
    }
    return n / 10;
  };
  for (const racers of [1, 2, 3, 4, 6, 8]) {
    assert.ok(sends(racers) * racers <= 60, `${racers} phones: ${sends(racers) * racers} a second`);
    assert.ok(sends(racers) >= 5, `${racers} phones: each still steers ${sends(racers)} times a second`);
  }
  // What matters most never waits for its turn.
  assert.equal(rate.inputDue({ turned: 0, held: true, sinceMs: 0, racers: 8 }), true, 'a press');
  assert.equal(rate.inputDue({ turned: 0.6, held: false, sinceMs: 50, racers: 8 }), true, 'a sharp turn');
  assert.equal(rate.inputDue({ turned: 0.01, held: false, sinceMs: 100, racers: 1 }), false, 'a shaky hand');
  assert.equal(rate.inputDue({ turned: 0, held: false, sinceMs: 400, racers: 8 }), true, 'still there');
});
