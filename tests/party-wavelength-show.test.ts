// Mind Meter's screens: the meter fills with faces, the reveal lands in beats, phones wait for it,
// and nothing anywhere is said as a percentage.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState, useTempDataDir } from './party-helpers';
import type { GameState } from '../lib/party/types';

let W: typeof import('../lib/party/games/wavelength');
let engine: typeof import('../lib/party/engine');
let playerStream: typeof import('../lib/party/player-stream');
let views: typeof import('../components/party/games/WavelengthViews');
let timelines: typeof import('../lib/party/reveal-timelines');
let guides: typeof import('../lib/party/guides');
let show: typeof import('../components/party/HostShow');

test.before(async () => {
  await useTempDataDir();
  W = await import('../lib/party/games/wavelength');
  engine = await import('../lib/party/engine');
  playerStream = await import('../lib/party/player-stream');
  views = await import('../components/party/games/WavelengthViews');
  timelines = await import('../lib/party/reveal-timelines');
  guides = await import('../lib/party/guides');
  show = await import('../components/party/HostShow');
});

const act = (s: GameState, pid: string, action: any) => W.wavelengthLogic.processAction(s, pid, action);
const guessers = (s: GameState) => s.playerOrder.filter((p) => p !== s.gameData.psychicId);
async function game(n: number, upTo: 'CLUE_GIVING' | 'DIALING' | 'ROUND_RESULTS' = 'DIALING', off = 0) {
  const s = makeState('wavelength', n);
  await W.wavelengthLogic.onStart(s);
  if (upTo === 'CLUE_GIVING') return s;
  for (const p of [...s.playerOrder]) await act(s, p, { type: 'SUBMIT_CLUE', clue: 'Lukewarm tea' });
  if (upTo === 'ROUND_RESULTS') for (const p of guessers(s)) await act(s, p, { type: 'SUBMIT_DIAL', value: s.gameData.target + off });
  return s;
}
const tv = (s: GameState) => {
  const view = engine.hostView(s) as any;
  return renderToStaticMarkup(createElement(views.WavelengthHost, { state: view, secondsLeft: 20, pct: 60, seated: Object.values(s.players) }));
};
const phone = (s: GameState, pid: string, hdPatch: any = {}) => {
  const p = playerStream.buildPlayerPayload(s, pid);
  return renderToStaticMarkup(createElement(views.WavelengthPhone, { state: p, pd: p.data, hd: { ...p.publicData, ...hdPatch }, sendAction: async () => true, roomCode: 'ABCD', playerKey: 'k' }));
};
/** What people read: the markup without its tags (styles hold percentages; words must not). */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ');

test('no screen says a percentage, and every phone has something on it in every phase', async () => {
  for (const n of [3, 16]) {
    for (const phase of ['CLUE_GIVING', 'DIALING', 'ROUND_RESULTS'] as const) {
      const s = await game(n, phase, 7);
      const screens = [tv(s), ...s.playerOrder.map((p) => phone(s, p, { revealMs: 0 }))];
      for (const html of screens) {
        assert.ok(words(html).trim().length > 20, `${phase} is never blank`);
        assert.doesNotMatch(words(html), /%|percent/i, phase);
        assert.doesNotMatch(words(html), /psychic|wavelength/i, phase);
      }
    }
  }
});

test('writing: the TV raises a fader as each clue comes in and shows no spot; each phone lights its own', async () => {
  const s = await game(16, 'CLUE_GIVING');
  await act(s, 'p0', { type: 'SUBMIT_CLUE', clue: 'soup' });
  const html = tv(s);
  assert.equal((html.match(/class="mm-fader up"/g) || []).length, 1);
  assert.equal((html.match(/class="mm-fader"/g) || []).length, 15);
  assert.match(words(html), /1 of 16 clues in/);
  assert.doesNotMatch(html, /mm-lit|soup/);
  assert.match(phone(s, 'p0'), /Clue sent/);
  assert.match(phone(s, 'p0'), /Change my clue/);
  assert.match(phone(s, 'p1'), /mm-lit/);
});

test('guessing: every spot rides the meter, the needle is their average, nobody\'s target shows', async () => {
  const s = await game(5);
  const [a, b, c] = guessers(s);
  await act(s, a, { type: 'SUBMIT_DIAL', value: 20 });
  await act(s, b, { type: 'SUBMIT_DIAL', value: 40 });
  const html = tv(s);
  assert.match(html, /mm-needle" style="transform:translateX\(30%\)/);
  assert.equal((html.match(/class="mm-face/g) || []).length, 2);
  assert.match(words(html), /Not on the meter yet/);
  assert.doesNotMatch(html, /mm-bull|mm-zone/);
  assert.match(phone(s, a), /Unlock and move/);
  const open = phone(s, c);
  assert.match(open, /Lock in/);
  assert.match(open, /role="slider"/);
  assert.match(open, /mm-needle faint/);
  assert.doesNotMatch(open, /mm-bull|mm-zone/);
  const giver = phone(s, s.gameData.psychicId);
  assert.match(giver, /Squirm on the TV/);
  assert.match(giver, /mm-bull/, 'only the clue-giver sees where it is');
});

test('the reveal: freeze, sweep, zone, verdict, then who was right; the phase lasts that long plus reading time', async () => {
  const { timeline, beats } = timelines.wavelengthReveal(true);
  assert.ok(beats.freeze < beats.sweep && beats.sweep < beats.target && beats.target < beats.verdict && beats.verdict < beats.hero!);
  const s = await game(4);
  const [a, b, c] = guessers(s);
  s.gameData.target = 30;
  await act(s, a, { type: 'SUBMIT_DIAL', value: 30 });
  await act(s, b, { type: 'SUBMIT_DIAL', value: 60 });
  await act(s, c, { type: 'SUBMIT_DIAL', value: 60 });
  assert.deepEqual(s.hostData.heroes, [a]);
  assert.equal(s.hostData.timerDuration, timelines.revealSeconds(timeline));
  assert.equal(s.hostData.revealMs, timeline.at(-1));
  const html = tv(s);
  assert.match(html, /mm-frozen/);
  assert.doesNotMatch(html, /mm-bull|mm-zone/, 'the zone waits for its beat');
  assert.match(html, /reveal-wait mm-verdict/);
  assert.match(html, /reveal-wait mm-heroes/);
  // Phones wait for the TV, then your own result comes first.
  assert.match(phone(s, b), /Eyes on the TV/);
  const after = phone(s, a, { revealMs: 0 });
  assert.match(words(after), /should have listened|talked right over/);
  assert.ok(after.indexOf('mind-my-outcome') < after.indexOf('mm-meter'));
});

test('the last round is announced on the TV, the phones, by the narrator and in the guide', async () => {
  const s = await game(2);
  for (let i = 0; i < 20 && !(s.phase === 'DIALING' && s.hostData.multiplier === 2); i++) {
    if (s.phase === 'CLUE_GIVING') for (const p of [...s.playerOrder]) await act(s, p, { type: 'SUBMIT_CLUE', clue: 'tea' });
    else await act(s, 'host', { type: s.hostData.autoAdvanceAction });
  }
  assert.equal(s.hostData.multiplier, 2);
  assert.match(tv(s), /Double points!/);
  for (const p of s.playerOrder) assert.match(phone(s, p), /Double points!/);
  assert.match(show.onPhase(s as any, 'ROUND_RESULTS').card?.subtitle || '', /Double/);
  assert.ok(guides.GAME_GUIDES?.wavelength?.scoring.some((l: string) => /last round.*double/i.test(l)));
  // The title card covers the TV for a moment, so the clock starts after it.
  assert.ok(s.hostData.autoAdvanceAt - s.hostData.timerDuration * 1000 === s.hostData.timerStart && s.hostData.timerStart > Date.now());
});

test('the narrator names the verdict on its beat, in words', async () => {
  const s = await game(4, 'ROUND_RESULTS');
  const cue = show.onPhase(s as any, 'DIALING');
  assert.doesNotMatch(cue.say || '', /bullseye/i);
  const { timeline, beats } = timelines.wavelengthReveal(false);
  assert.equal(cue.later?.[0].at, timeline[beats.verdict]);
  assert.match(cue.later?.[0].say || '', /Bullseye/);
});

test('faces that share a spot stack up, and a pile fans out instead of hiding', () => {
  const same = views.stackFaces({ a: 50, b: 50, c: 50 }, 4, 4);
  assert.equal(new Set(Object.values(same).map((f) => f.row)).size, 3);
  assert.ok(Object.values(same).every((f) => f.x === 50));
  for (const at of [50, 100]) {
    const pile = views.stackFaces(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`p${i}`, at])), 5, 3.4);
    assert.equal(new Set(Object.values(pile).map((f) => `${f.x}/${f.row}`)).size, 15, `nobody is exactly behind anybody at ${at}`);
    assert.ok(Object.values(pile).every((f) => f.x >= 0 && f.x <= 100));
  }
});
