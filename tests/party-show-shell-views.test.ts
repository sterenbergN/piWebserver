// Screens and narration of the show shell (Wave 2): the rules cards, the staged final results'
// running order, the next-game vote, the narrator's lines and the per-game music styles.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RulesCards, PhoneRules } from '../components/party/show/RulesCards';
import { NextGameVoteTV, NextGameVotePhone } from '../components/party/show/NextGameVote';
import { placeHeadline } from '../components/party/show/PhoneFinal';
import { finalPlan, podiumStandings, podiumTiers, tierStep } from '../components/party/show/finalShowPlan';
import { finalBeatCue, onPhase, rulesLine } from '../components/party/HostShow';
import { GAME_STYLES, styleFor } from '../components/party/audio';
import { rulesMoment } from '../lib/party/next-game';
import { GAME_CATALOG } from '../lib/party/catalog';

const rules = rulesMoment('quip-clash');

test('the TV shows the first rules card big, with a Skip', () => {
  const html = renderToStaticMarkup(createElement(RulesCards, { state: { phase: 'RULES', hostData: { rules, autoAdvanceAt: 0 } }, sendAction: () => {} }));
  assert.ok(html.includes(rules.cards[0].big));
  assert.ok(html.includes(rules.cards[0].small!));
  assert.ok(!html.includes(rules.cards[1].big), 'one card at a time');
  assert.match(html, /Skip the rules/);
  assert.match(html, /Quip Clash/);
});

test('phones watch the TV during the rules, or read them in a phones-only room', () => {
  const tv = renderToStaticMarkup(createElement(PhoneRules, { rules }));
  assert.match(tv, /Watch the TV/);
  assert.ok(tv.includes(rules.goal));
  const own = renderToStaticMarkup(createElement(PhoneRules, { rules, phonesOnly: true }));
  for (const c of rules.cards) assert.ok(own.includes(c.big));
  assert.doesNotMatch(own, /Watch the TV/);
});

test('the narrator reads each rules card, naming the game on the first', () => {
  assert.equal(rulesLine(rules, 0), `Quip Clash! ${rules.cards[0].big}`);
  assert.equal(rulesLine(rules, 2), rules.cards[2].big);
});

// ─── Final results running order ───────────────────────────────────────────────

const players = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id, i) => [id, { id, name: id.toUpperCase(), score: [900, 700, 700, 300, 100][i] }]));
const order = Object.keys(players);

test('awards one at a time, then 3rd → 2nd → drumroll → winner → board', () => {
  const tiers = podiumTiers(podiumStandings(players, order, null));
  const plan = finalPlan(2, tiers);
  assert.deepEqual(plan.steps.map((s) => s.kind === 'tier' ? `tier${s.place}` : s.kind), ['award', 'award', 'tier2', 'drumroll', 'winner', 'board']);
  for (let i = 1; i < plan.at.length; i++) assert.ok(plan.at[i] > plan.at[i - 1], 'beats in order');
  assert.ok(plan.at[plan.steps.findIndex((s) => s.kind === 'winner')] - plan.at[plan.steps.findIndex((s) => s.kind === 'drumroll')] >= 1700, 'the drumroll finishes before the winner lands');
});

test('ties share a step of the podium', () => {
  const tiers = podiumTiers(podiumStandings(players, order, null));
  assert.deepEqual(tiers, [{ place: 1, ids: ['a'] }, { place: 2, ids: ['b', 'c'] }], 'B and C tie for 2nd, so there is no 3rd step');
  const plan = finalPlan(0, tiers);
  assert.equal(tierStep(plan, 2), plan.steps.findIndex((s) => s.kind === 'tier' && s.place === 2));
  assert.equal(tierStep(plan, 4), plan.steps.length - 1, 'below the podium: revealed with the board');
  const allTied = podiumTiers(podiumStandings({ x: { id: 'x', score: 5 }, y: { id: 'y', score: 5 } }, ['x', 'y'], null));
  assert.deepEqual(allTied, [{ place: 1, ids: ['x', 'y'] }]);
  assert.deepEqual(finalPlan(0, allTied).steps.map((s) => s.kind), ['drumroll', 'winner', 'board']);
});

test('the podium uses this game’s points, and Trivia Death’s escaper wins', () => {
  const base = { a: 900, b: 0, c: 0, d: 0, e: 0 };
  assert.equal(podiumStandings(players, order, base)[0].id, 'b', 'A scored nothing this game');
  const trivia = podiumStandings(players, order, null, 'e');
  assert.deepEqual(trivia.map((r) => [r.id, r.place]), [['e', 1], ['a', 2], ['b', 3], ['c', 3], ['d', 5]]);
});

test('the phone’s headline for each place', () => {
  assert.equal(placeHeadline(1, false), 'You won! 🥇');
  assert.equal(placeHeadline(1, true), 'You tied for the win! 🥇');
  assert.equal(placeHeadline(2, false), 'You came 2nd! 🥈');
  assert.equal(placeHeadline(3, true), 'You came joint 3rd! 🥉');
  assert.equal(placeHeadline(5, false), 'You came 5th!');
});

// ─── Narration ─────────────────────────────────────────────────────────────────

const base = { players: { p1: { id: 'p1', name: 'Ann', score: 0, avatarColor: '#fff' } }, playerOrder: ['p1'] };

test('after the rules, the first real phase still gets the game’s title card', () => {
  const cue = onPhase({ ...base, gameType: 'quip-clash', phase: 'PROMPTING', hostData: {} }, 'RULES');
  assert.equal(cue.card?.title, 'Quip Clash');
  assert.equal(onPhase({ ...base, gameType: 'quip-clash', phase: 'RULES', hostData: { rules } }, 'LOBBY').say, undefined, 'the cards narrate themselves');
});

test('Quip Clash voting reads the prompt and both answers; Bluff Clash reads every choice', () => {
  const quip = onPhase({ ...base, gameType: 'quip-clash', phase: 'VOTING', hostData: { prompt: 'Worst pizza topping', answers: [{ slot: 'A', answer: 'Regret' }, { slot: 'B', answer: 'Glitter' }] } }, 'PROMPTING');
  assert.match(quip.say!, /^Worst pizza topping\. Regret… or… Glitter\?$/);
  const bluff = onPhase({ ...base, gameType: 'bluff-clash', phase: 'VOTING', hostData: { prompt: 'Romans used ___ as mouthwash', choices: [{ id: '1', text: 'urine' }, { id: '2', text: 'vinegar' }, { id: '3', text: 'wine' }] } }, 'BLUFFING');
  for (const word of ['Romans used', 'urine', 'vinegar', 'Or wine']) assert.ok(bluff.say!.includes(word), word);
  const bracket = onPhase({ ...base, gameType: 'bracket-battles', phase: 'MATCHUP', hostData: { prompt: 'P', answers: [{ answer: 'X' }, { answer: 'Y' }] } }, 'PREDICTION');
  assert.match(bracket.say!, /X… versus… Y/, 'Bracket still reads both');
});

test('the final results never name the winner before the drumroll', () => {
  const cue = onPhase({ ...base, gameType: 'quip-clash', phase: 'FINAL_RESULTS', hostData: {}, awards: [{ title: 'Crowd Pleaser', playerIds: ['p1'] }] }, 'ROUND_RESULTS');
  assert.ok(!cue.say?.includes('Ann'));
  assert.equal(cue.card, undefined, 'no title card over the awards');
  const drum = finalBeatCue({ kind: 'drumroll' });
  assert.equal(drum.sfx, 'drumroll');
  assert.equal(finalBeatCue({ kind: 'winner', names: ['Ann'] }).say, 'Ann!');
  assert.match(finalBeatCue({ kind: 'winner', names: ['Ann', 'Bo'] }).say!, /tie! Ann and Bo share the win/);
  assert.match(finalBeatCue({ kind: 'tier', place: 2, names: ['Bo', 'Cy'] }).say!, /Sharing second place: Bo and Cy/);
  assert.match(finalBeatCue({ kind: 'award', title: 'Crowd Pleaser', names: ['Ann'] }).say!, /Crowd Pleaser: Ann/);
});

// ─── Next game vote ────────────────────────────────────────────────────────────

test('the TV tallies the vote and offers to start the leader; phones mark their own pick', () => {
  const vote = { options: ['spyfall', 'wavelength', 'bluff-clash', 'quip-clash'], tally: { spyfall: 2, wavelength: 0, 'bluff-clash': 1, 'quip-clash': 1 }, total: 4, leader: 'spyfall' };
  const tv = renderToStaticMarkup(createElement(NextGameVoteTV, { vote, current: 'quip-clash', onStart: () => {} }));
  assert.match(tv, /Start Out of Place/);
  assert.match(tv, /Same again: Quip Clash/);
  assert.match(tv, /class="leading"/);
  const empty = renderToStaticMarkup(createElement(NextGameVoteTV, { vote: { ...vote, leader: null, total: 0 }, current: 'quip-clash', onStart: () => {} }));
  assert.match(empty, /disabled=""[^>]*>Waiting for votes/);
  const phone = renderToStaticMarkup(createElement(NextGameVotePhone, { vote: { ...vote, myVote: 'wavelength' }, current: 'quip-clash', onVote: () => {} }));
  assert.equal((phone.match(/aria-pressed="true"/g) || []).length, 1);
  assert.doesNotMatch(phone, /Start Out of Place/, 'only the VIP gets the start button');
});

// ─── Music ─────────────────────────────────────────────────────────────────────

test('every game has its own musical identity; the lobby keeps the room’s theme', () => {
  const seen = new Set<string>();
  for (const g of GAME_CATALOG) {
    const style = GAME_STYLES[g.id];
    assert.ok(style, `${g.id} has a style`);
    assert.equal(style.arp.length, 8);
    const signature = `${style.key}|${style.tempo}|${style.lead}|${style.arp.join(',')}|${style.drums}`;
    assert.ok(!seen.has(signature), `${g.id} sounds like another game`);
    seen.add(signature);
    assert.deepEqual(styleFor('play', g.id), style);
    assert.notDeepEqual(styleFor('lobby', g.id), style);
  }
});
