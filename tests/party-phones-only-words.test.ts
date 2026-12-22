// A phones-only room has no TV, so no phone may be told to look at one. The rooms with a TV still are.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HasTv } from '../components/party/show/hasTv';
import { PhoneWaiting } from '../components/party/show/PhoneWaiting';
import { PhoneRevealGate } from '../components/party/show/PhoneRevealGate';
import { ReactionBar } from '../components/party/PhoneExtras';
import { ClueCrewPhone } from '../components/party/ClueCrewViews';
import { BluffClashPhone } from '../components/party/games/BluffClashViews';
import { BracketBattlesPhone, BracketPhoneResult } from '../components/party/games/BracketBattlesViews';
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
  'a bracket author in the vote': screen(BracketBattlesPhone, 'MATCHUP', { phase: 'WAITING', onScreen: true, mySlot: 'a', prompt: 'Worst pet', answers: [{ slot: 'a', answer: 'A shark' }, { slot: 'b', answer: 'A goose' }] }, { revealTimeline: [0] }),
  'a quip author in the vote': screen(QuipClashPhone, 'VOTING', { phase: 'WAITING', prompt: 'Worst pet', myAnswer: 'A shark', answers: [{ answer: 'A shark' }, { answer: 'A goose' }] }),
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
    assert.match(text(make(false), true), /\bTV\b|on screen/, 'with a TV it points at it (or this test looks at the wrong screen)');
    assert.doesNotMatch(text(make(true), false), /\bTV\b|on screen/);
  });
}

test('phones only: a result shows at once, with no reveal to wait for', () => {
  assert.match(text(SCREENS['a result still being revealed'](true), false), /the result/);
});

// ─── What only the TV used to show ────────────────────────────────────────────

test('phones only: a quip author sees the answer theirs is up against', () => {
  const make = SCREENS['a quip author in the vote'];
  assert.match(text(make(true), false), /Theirs:\s+A goose/);
  assert.doesNotMatch(text(make(false), true), /A goose/, 'with a TV it is up there');
});

test('phones only: Debate Duel shows the room what the speaker typed', () => {
  const hd = { speakerId: 'p1', speakerSide: 0, debaters: ['p1', 'p2'], crowd: {}, words: ['Soup', 'is', 'a', 'drink'], typed: ['You can sip it'], heckles: [] };
  const phone = (meId: string, mySide: number | null) => createElement(DebateDuelPhone, { phase: 'PITCH', pd: { phase: 'PITCH', mySide }, hd, players, meId, secondsLeft: 20, sendAction, waitingOn: [] } as any);
  for (const [who, side] of [['p2', 1], ['p3', null]] as const) {
    assert.match(text(phone(who, side), false), /You can sip it/, `${who} can read it`);
    assert.doesNotMatch(text(phone(who, side), true), /You can sip it/, 'with a TV it is up there');
  }
});

test('phones only: Bluff Clash results start with the truth, not below the lies', () => {
  const lie = (id: string, words: string) => ({ id, text: words, isTruth: false, authorIds: ['p2'], voterIds: [], pointsEach: 0 });
  const hd = { prompt: 'Buried in a ____.', revealed: [lie('a', 'a sock'), lie('b', 'a boat'), { id: 't', text: 'a crisp tube', isTruth: true, authorIds: [], voterIds: [] }] };
  const make = screen(BluffClashPhone, 'ROUND_RESULTS', {}, hd);
  const order = (t: string) => t.indexOf('a crisp tube') < t.indexOf('a sock');
  assert.equal(order(text(make(true), false)), true);
  assert.equal(order(text(make(false), true)), false, 'with a TV the phone keeps its order');
  assert.equal(hd.revealed[0].id, 'a', 'the shared list is not reordered in place');
});

test('phones only: Clue Crew says how the turn and the game went above the board', () => {
  const board = [{ word: 'rocket', revealed: false }];
  const result = { team: 0, clue: 'Space', count: 1, giverName: 'Ann', correct: 1, outcome: 'Out of guesses', picks: [], ai: null };
  const phone = (phase: string, hd: any) => createElement(ClueCrewPhone, { phase, pd: { phase, team: 0 }, hd: { board, turnTeam: 0, ...hd }, players, meId: 'p1', isVip: false, sendAction, sendHostAction: sendAction, waitingOn: [] } as any);
  for (const [el, said] of [[phone('TURN_RESULT', { result }), 'Out of guesses'], [phone('GAME_OVER', { winner: 0, reason: 'All found' }), 'win!']] as const) {
    const above = (t: string) => { assert.ok(t.includes(said)); return t.indexOf(said) < t.toLowerCase().indexOf('rocket'); };
    assert.equal(above(text(el, false)), true, said);
    assert.equal(above(text(el, true)), false, 'with a TV the board stays put');
  }
});

test('phones only: Clue Crew waits for the VIP, since there is no host', () => {
  const teams = createElement(ClueCrewPhone, { phase: 'TEAMS', pd: { phase: 'TEAMS', team: 0 }, hd: { board: [], teams: [['p1'], ['p2']], givers: ['p1', 'p2'] }, players, meId: 'p1', isVip: false, sendAction, sendHostAction: sendAction, waitingOn: [] } as any);
  assert.match(text(teams, true), /Waiting for the host/);
  assert.match(text(teams, false), /Waiting for the VIP/);
});

test('the reaction bar says who sees a reaction', () => {
  const html = (tv: boolean) => renderToStaticMarkup(createElement(HasTv, { value: tv }, createElement(ReactionBar, { onReact: () => {} })));
  assert.match(html(true), /to the TV/);
  assert.doesNotMatch(html(false), /TV/);
});
