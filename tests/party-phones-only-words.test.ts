// A phones-only room has no TV, so no phone may be told to look at one. The rooms with a TV still are.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HasTv } from '../components/party/show/hasTv';
import { PhoneWaiting } from '../components/party/show/PhoneWaiting';
import { PhoneRevealGate } from '../components/party/show/PhoneRevealGate';
import { BracketPhoneResult } from '../components/party/games/BracketBattlesViews';
import { EmojiTelephonePhone } from '../components/party/games/EmojiTelephoneViews';
import { FakerPhone } from '../components/party/games/FakerViews';
import { QuipClashPhone } from '../components/party/games/QuipClashViews';
import { WavelengthPhone } from '../components/party/games/WavelengthViews';
import { DebateDuelPhone } from '../components/party/DebateDuelViews';

const players = { p1: { id: 'p1', name: 'Ann', score: 0 }, p2: { id: 'p2', name: 'Bo', score: 0 }, p3: { id: 'p3', name: 'Cy', score: 0 } };
const sendAction = async () => true;
const room = (phase: string, pd: any, hd: any, phonesOnly: boolean) => ({
  phase, data: pd, players, playerOrder: Object.keys(players), me: players.p1, waitingOn: [], hostData: hd, settings: phonesOnly ? { phonesOnly: true } : {}, updatedAt: 1,
});

type Screen = (phonesOnly: boolean) => ReactElement;
function screen(Phone: any, phase: string, pd: any, hd: any = {}): Screen {
  return function make(phonesOnly) {
    return createElement(Phone, { state: room(phase, { phase, ...pd }, hd, phonesOnly), pd: { phase, ...pd }, hd, me: players.p1, sendAction });
  };
}

const SCREENS: Record<string, Screen> = {
  'the shared waiting screen': () => createElement(PhoneWaiting, {}),
  'a result still being revealed': () => createElement(PhoneRevealGate, { revealKey: 'a', revealMs: 4000 } as Parameters<typeof PhoneRevealGate>[0], 'the result'),
  'a bracket result': () => createElement(BracketPhoneResult, { pd: {}, hd: {}, players: players as any, step: 0 }),
  'watching the emoji round': screen(EmojiTelephonePhone, 'TRANSLATE', { watching: true, submitted: true }),
  'watching the emoji chain': screen(EmojiTelephonePhone, 'CHAIN_DRAW', { watching: true }),
  'the Faker task': screen(FakerPhone, 'TASK_DELIVERY', {}),
  'the Faker talk': screen(FakerPhone, 'DISCUSSION', {}, { task: 'Point' }),
  'the last quips voted': screen(QuipClashPhone, 'VOTING', { finalRound: true, voted: { a: 3 }, answers: [] }),
  'the Mind Meter clue-giver': screen(WavelengthPhone, 'DIALING', { role: 'psychic', isPsychic: true, clue: 'tea', target: 50, spectrum: ['Hot', 'Cold'] }, { clue: 'tea', spectrum: ['Hot', 'Cold'] }),
  'a debater waiting on the verdict': () => createElement(DebateDuelPhone, { phase: 'VERDICT', pd: { phase: 'VERDICT', mySide: 0 }, hd: { debaters: ['p1', 'p2'], crowd: {}, words: ['Soup', 'is', 'a', 'drink'] }, players, meId: 'p1', secondsLeft: 5, sendAction, waitingOn: [] } as any),
};

const text = (el: ReactElement, hasTv: boolean) =>
  renderToStaticMarkup(createElement(HasTv, { value: hasTv }, el)).replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ');

for (const [name, make] of Object.entries(SCREENS)) {
  test(`phones only: ${name} doesn't mention a TV`, () => {
    assert.match(text(make(false), true), /\bTV\b/, 'with a TV it points at it (or this test looks at the wrong screen)');
    assert.doesNotMatch(text(make(true), false), /\bTV\b/);
  });
}

test('phones only: a result shows at once, with no reveal to wait for', () => {
  assert.match(text(SCREENS['a result still being revealed'](true), false), /the result/);
});
