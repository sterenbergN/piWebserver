// Wavelength's Wave 2 showmanship: the last round is worth double (announced on the TV and in
// the guide), the reveal lands every guess then the target wedge, the results phase is as long
// as that reveal, and phones wait for it.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let W: typeof import('../lib/party/games/wavelength');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/WavelengthViews');
let timelines: typeof import('../lib/party/reveal-timelines');
let guides: typeof import('../lib/party/guides');

test.before(async () => {
  await useTempDataDir();
  W = await import('../lib/party/games/wavelength');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/WavelengthViews');
  timelines = await import('../lib/party/reveal-timelines');
  guides = await import('../lib/party/guides');
});

const logic = () => W.wavelengthLogic;
const clue = (s: GameState) => logic().processAction(s, s.gameData.psychicId, { type: 'SUBMIT_CLUE', clue: 'Lukewarm tea' });
const dialAll = async (s: GameState, off = 0) => {
  for (const p of s.playerOrder) if (p !== s.gameData.psychicId) await logic().processAction(s, p, { type: 'SUBMIT_DIAL', value: Math.min(100, s.gameData.target + off) });
};
const next = (s: GameState) => logic().processAction(s, 'host', { type: 'NEXT_WAVELENGTH_ROUND' });

test('the last round is worth double, for the guessers and the Psychic', async () => {
  const s = makeState('wavelength', 3);
  await logic().onStart(s);
  assert.equal(s.gameData.totalRounds, 3);
  const seen: number[] = [];
  for (let r = 1; r <= 3; r++) {
    assert.equal(s.phase, 'CLUE_GIVING');
    assert.equal(s.hostData.multiplier, r === 3 ? 2 : 1, `round ${r} is announced`);
    const before = { ...Object.fromEntries(s.playerOrder.map((p) => [p, s.players[p].score])) };
    const psychic = s.gameData.psychicId;
    await clue(s);
    assert.equal(s.hostData.multiplier, r === 3 ? 2 : 1);
    await dialAll(s);
    const guesser = s.playerOrder.find((p) => p !== psychic)!;
    seen.push(s.players[guesser].score - before[guesser]);
    assert.equal(s.hostData.results[guesser].points, 800 * (r === 3 ? 2 : 1));
    assert.equal(s.hostData.psychicBonus, Math.round((800 * (r === 3 ? 2 : 1) * W.PSYCHIC_SHARE) / 10) * 10);
    assert.equal(s.hostData.zones[0].points, 800 * (r === 3 ? 2 : 1), 'the wedge shows what each zone pays');
    if (r === 3) assert.match(s.playerData[guesser].message, /double points/);
    await next(s);
  }
  assert.deepEqual(seen, [800, 800, 1600]);
  assert.equal(W.roundMultiplier(1, 1), 1, 'a one-round game isn\'t all double');
});

test('the TV and the guide announce double points', async () => {
  const s = makeState('wavelength', 2);
  s.settings = { rounds: 1 };
  await logic().onStart(s);
  assert.equal(s.gameData.totalRounds, 2);
  await clue(s); await dialAll(s); await next(s);
  const html = renderToStaticMarkup(createElement(views.WavelengthHost, { state: { ...s, done: {} }, secondsLeft: 30, pct: 80, seated: [] }));
  assert.match(html, /Double points!/);
  assert.ok(guides.GAME_GUIDES?.wavelength?.scoring.some((l: string) => /last round.*double/i.test(l)));
});

test('the reveal: guesses land, then the target wedge, then points; the phase lasts that long plus reading time', async () => {
  const s = makeState('wavelength', 5);
  await logic().onStart(s);
  await clue(s);
  await dialAll(s, 7);
  const { timeline, beats } = timelines.wavelengthReveal(4);
  assert.ok(beats.marks[3] < beats.wedge && beats.wedge < beats.points && beats.points < beats.psychic);
  assert.equal(s.hostData.timerDuration, timelines.revealSeconds(timeline));
  assert.equal(s.hostData.revealMs, timeline[beats.points]);
  const html = renderToStaticMarkup(createElement(views.WavelengthHost, { state: { ...s, done: {} }, secondsLeft: 9, pct: 90, seated: [] }));
  assert.match(html, /reveal-wait wl-wedge/, 'the target waits for its beat');
  assert.match(html, /reveal-wait wl-results/);
  // Phones wait for the TV.
  const payload = playerStream.buildPlayerPayload(s, s.playerOrder.find((p) => p !== s.gameData.psychicId)!);
  const phone = (hd: any) => renderToStaticMarkup(createElement(views.WavelengthPhone, { state: payload, pd: payload.data, hd, sendAction: async () => true }));
  assert.match(phone(payload.publicData), /Eyes on the TV/);
  const after = phone({ ...payload.publicData, revealMs: 0 });
  assert.ok(after.indexOf('mind-my-outcome') < after.indexOf('Target:'), 'your own result first');
});

test('waiting phones use the shared screen with what you sent', async () => {
  const s = makeState('wavelength', 3);
  await logic().onStart(s);
  await clue(s);
  const g = s.playerOrder.find((p) => p !== s.gameData.psychicId)!;
  await logic().processAction(s, g, { type: 'SUBMIT_DIAL', value: 42 });
  const payload = playerStream.buildPlayerPayload(s, g);
  const html = renderToStaticMarkup(createElement(views.WavelengthPhone, { state: payload, pd: payload.data, hd: payload.publicData, sendAction: async () => true }));
  assert.match(html, /class="phone-wait"/);
  assert.match(html, /42%/);
  const psy = playerStream.buildPlayerPayload(s, s.gameData.psychicId);
  const psyHtml = renderToStaticMarkup(createElement(views.WavelengthPhone, { state: psy, pd: psy.data, hd: psy.publicData, sendAction: async () => true }));
  assert.match(psyHtml, /Clue sent/);
});
