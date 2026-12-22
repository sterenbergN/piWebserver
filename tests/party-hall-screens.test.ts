// The hall of fame where it's seen: its page, the TV lobby's line, and the final show's extra beat,
// which must never give the result away before the points are up.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { finalBeatCue, onPhase } from '../components/party/HostShow';
import { HallLine } from '../components/party/TvLobby';
import { FinalShow } from '../components/party/show/FinalShow';
import { PhoneFinal } from '../components/party/show/PhoneFinal';
import { POINTS_RULE, hallView, type HallResult } from '../lib/party/hall';
import { makeState } from './party-helpers';

// The page's tabs bring a stylesheet, which node can't read: skip it, then load the page.
require.extensions['.css'] = () => {};
let HallOfFame: typeof import('../components/party/HallOfFame').default;
let HallSignedOut: typeof import('../components/party/HallOfFame').HallSignedOut;
test.before(async () => { ({ default: HallOfFame, HallSignedOut } = await import('../components/party/HallOfFame')); });

const NOW = new Date(2026, 10, 20).getTime();
const result: HallResult = {
  id: 'g1', at: NOW, game: 'quip-clash', awards: [{ emoji: '😂', title: 'Crowd Pleaser', detail: '3 votes', players: [0] }],
  players: [{ id: 'acct-1', points: 500, place: 1 }, { id: 'acct-2', points: 300, place: 2 }, { guest: 'Cy', points: 100, place: 3 }],
};
const names = new Map([['acct-1', 'Ana'], ['acct-2', 'Ben']]);

test('the page explains the points and names nobody by id', () => {
  const html = renderToStaticMarkup(createElement(HallOfFame, { view: hallView([result], names, 'acct-1', NOW) }));
  for (const words of ['Ana', 'Ben', 'Oct to Dec 2026', 'All time', POINTS_RULE]) assert.ok(html.includes(words), words);
  assert.doesNotMatch(html, /acct-/);
  assert.ok(!html.includes('Cy'), 'guests aren’t in the standings');
  assert.match(renderToStaticMarkup(createElement(HallOfFame, { view: hallView([], names, null, NOW) })), /No games yet/);
});

test('signed out, the page has nobody’s name, and the route checks before it reads anything', () => {
  assert.match(renderToStaticMarkup(createElement(HallSignedOut)), /Sign in/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'party', 'hall', 'page.tsx'), 'utf8');
  assert.ok(page.indexOf('return <HallSignedOut') > 0 && page.indexOf('return <HallSignedOut') < page.indexOf('loadHall()'));
});

test('the TV lobby’s line shows what there is, or nothing', () => {
  assert.equal(renderToStaticMarkup(createElement(HallLine, { hall: null })), '');
  const html = renderToStaticMarkup(createElement(HallLine, { hall: { season: { label: 'Season leader', names: 'Ana' } } }));
  assert.match(html, /Season leader: <b>Ana<\/b>/);
  assert.doesNotMatch(html, /Last party/);
});

const finished = (phonesOnly = false) => {
  const state = makeState('quip-clash', 3);
  Object.assign(state, { phase: 'FINAL_RESULTS', awards: null, settings: { phonesOnly }, hallBeat: { kind: 'lead', playerIds: ['p1'], value: 0 } });
  state.players.p1.score = 50;
  return state as any;
};

test('the final show keeps the new leader back until the points are up', () => {
  const html = renderToStaticMarkup(createElement(FinalShow, { state: finished(), sendAction: () => {}, onCloseRoom: () => {} }));
  assert.doesNotMatch(html, /season lead/);
  assert.match(html, /final-show-sub/, 'its line is held, so nothing moves when it lands');
  const cue = onPhase(finished(), 'REVEAL');
  assert.doesNotMatch(JSON.stringify(cue), /season/i, 'nor does the opening line give it away');
  assert.equal(finalBeatCue({ kind: 'hall', line: 'Ana takes the season lead!' }).say, 'Ana takes the season lead!');
});

test('in a phones-only room the phones say it, after your own result', () => {
  const props = { meId: 'p0', isVip: false, sendAction: async () => true, sendHostAction: async () => true, onCloseRoom: () => {} };
  const state = finished(true);
  const html = renderToStaticMarkup(createElement(PhoneFinal, { state, ...props }));
  assert.ok(html.indexOf('takes the season lead') > html.indexOf('phone-final-points'));
  assert.doesNotMatch(renderToStaticMarkup(createElement(PhoneFinal, { state: { ...state, hallBeat: null }, ...props })), /season lead/);
  // A player removed since then: no "? takes the season lead".
  assert.doesNotMatch(renderToStaticMarkup(createElement(PhoneFinal, { state: { ...state, hallBeat: { kind: 'lead', playerIds: ['gone'], value: 0 } }, ...props })), /season lead/);
});
