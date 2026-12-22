// Wave 2: every "done / locked in / waiting" phone state in Out of Place, Debate Duel, Clue Crew and
// Ready Set Bet uses the shared PhoneWaiting screen, and the TV's status dots show avatars.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeState } from './party-helpers';
import { SpyfallHost, SpyfallPhone } from '../components/party/games/SpyfallViews';
import { DebateDuelHost, DebateDuelPhone } from '../components/party/DebateDuelViews';
import { ClueCrewPhone } from '../components/party/ClueCrewViews';
import { ReadySetBetPhone } from '../components/party/games/ReadySetBetViews';

const AVATARS = ['🦊', '🐼', '🐸', '🦉'];
function room(game: any) {
  const s: any = makeState(game, 4);
  s.playerOrder.forEach((pid: string, i: number) => { s.players[pid].avatar = AVATARS[i]; });
  return s;
}
const send = async () => true;

test('Out of Place: the accusation vote shows avatar dots on the TV and a waiting screen after you vote', () => {
  const s = room('spyfall');
  s.phase = 'ACCUSATION';
  s.hostData = { accuserId: 'p0', accusedId: 'p1', required: 2, votersCount: 3, locations: [] };
  s.done = { p0: true, p2: true };
  const tv = renderToStaticMarkup(createElement(SpyfallHost, { state: s, secondsLeft: 20, pct: 50, seated: Object.values(s.players) }));
  assert.ok(tv.includes('🦊') && tv.includes('🐸') && tv.includes('🦉'));
  assert.equal((tv.match(/status-avatar-tick/g) || []).length, 2);
  const phone = renderToStaticMarkup(createElement(SpyfallPhone, {
    state: { ...s, waitingOn: ['Player 3'] }, pd: { phase: 'ACCUSATION', hasVoted: true, role: 'Chef', location: 'Bank' }, hd: s.hostData, me: s.players.p0, sendAction: send,
  }));
  assert.match(phone, /class="phone-wait"/);
  assert.match(phone, /You accused 🐼 Player 1/);
  assert.match(phone, /Waiting on Player 3/);
});

test('Debate Duel: hot takes show avatar dots, and a sent take waits on the shared screen', () => {
  const s = room('debate-duel');
  s.phase = 'TOPIC';
  s.hostData = { round: 1, totalRounds: 1 };
  s.done = { p1: true };
  const tv = renderToStaticMarkup(createElement(DebateDuelHost, { state: s, secondsLeft: 30, pct: 50 }));
  assert.ok(AVATARS.every((a) => tv.includes(a)));
  const phone = renderToStaticMarkup(createElement(DebateDuelPhone, {
    phase: 'TOPIC', pd: { phase: 'TOPIC', topic: 'Cereal is soup' }, hd: s.hostData, players: s.players, meId: 'p1', secondsLeft: 30, sendAction: send, waitingOn: ['Player 0'],
  }));
  assert.match(phone, /class="phone-wait"/);
  assert.match(phone, /Cereal is soup/);
  assert.match(phone, /Waiting on Player 0/);
});

test('Clue Crew: waiting for the clue-giver uses the shared screen', () => {
  const s = room('clue-crew');
  const board = Array.from({ length: 16 }, (_, i) => ({ word: `word${i}`, owner: null }));
  const phone = renderToStaticMarkup(createElement(ClueCrewPhone, {
    phase: 'CLUE', pd: { phase: 'WAIT', team: 0, isGiver: false, key: null }, hd: { board, turnTeam: 0, giverName: 'Player 2', remaining: [8, 7] } as any,
    players: s.players, meId: 'p0', isVip: false, sendAction: send, sendHostAction: send, waitingOn: ['Player 2'],
  }));
  assert.match(phone, /class="phone-wait"/);
  assert.match(phone, /Player 2 is thinking/);
  assert.match(phone, /Waiting on Player 2/);
});

test('Ready Set Bet: closed betting and a full hand of tokens use the shared screen', () => {
  const s = room('ready-set-bet');
  const closed = renderToStaticMarkup(createElement(ReadySetBetPhone, { pd: { phase: 'RACING', bettingClosed: true, bets: [{ horse: '7', type: 'win', pays: 300 }] }, hd: {}, sendAction: send, players: s.players, meId: 'p0' }));
  assert.match(closed, /class="phone-wait"/);
  assert.match(closed, /1 bet riding/);
  const bets = Array.from({ length: 5 }, (_, i) => ({ horse: String(4 + i), type: 'win', pays: 200 }));
  const full = renderToStaticMarkup(createElement(ReadySetBetPhone, { pd: { phase: 'RACING', bets }, hd: {}, sendAction: send }));
  assert.match(full, /All tokens placed/);
});

test('Ready Set Bet: the results lead with your own winnings', () => {
  const html = renderToStaticMarkup(createElement(ReadySetBetPhone, { pd: { phase: 'RACE_RESULTS', net: 250, betResults: [], money: 1250 }, hd: { finishers: ['7', '8', '6'] }, sendAction: send }));
  assert.ok(html.indexOf('+$250') < html.indexOf('Horse 7'), 'your net first, then the podium');
});
