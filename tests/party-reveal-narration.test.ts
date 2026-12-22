import test from 'node:test';
import { strict as assert } from 'node:assert';
import { onPhase } from '../components/party/HostShow';

// The staged reveals (Wave 2) land a result on a beat. The narrator used to say the result the
// moment the results screen appeared, giving the reveal away. Each results screen now opens
// with a teaser and names the outcome in a `later` line timed to its beat.

const players = {
  p1: { id: 'p1', name: 'Ann', score: 0, avatarColor: '#fff' },
  p2: { id: 'p2', name: 'Bo', score: 0, avatarColor: '#fff' },
  p3: { id: 'p3', name: 'Cy', score: 0, avatarColor: '#fff' },
};
const room = (gameType: string, phase: string, hostData: Record<string, unknown>) =>
  ({ players, playerOrder: ['p1', 'p2', 'p3'], gameType, phase, hostData }) as Parameters<typeof onPhase>[0];

const cases: { name: string; state: Parameters<typeof onPhase>[0]; secret: string; at?: number }[] = [
  { name: 'Quip head-to-head', state: room('quip-clash', 'ROUND_RESULTS', { tally: { p1: 2, p2: 0 }, revealTimeline: [300, 960, 2060, 2760] }), secret: 'Ann', at: 2060 },
  { name: 'Quip clean sweep', state: room('quip-clash', 'ROUND_RESULTS', { tally: { p1: 2, p2: 0 }, quipLash: 'p1', revealTimeline: [300, 960, 2060, 2760, 3460] }), secret: 'Ann', at: 3460 },
  { name: 'Quip forfeit', state: room('quip-clash', 'ROUND_RESULTS', { tally: { p1: 1, p2: 0 }, revealTimeline: [300, 1100, 1800] }), secret: 'Ann', at: 1100 },
  { name: 'Quip Final Round', state: room('quip-clash', 'FINAL_ROUND_RESULTS', { winners: ['p2'], revealTimeline: [400, 1200, 2000] }), secret: 'Bo', at: 2000 },
  { name: 'The Faker', state: room('the-faker', 'RESULTS', { fakerId: 'p3', fakerCaught: true, revealMs: 3500 }), secret: 'Cy', at: 3500 },
  { name: 'Flock Odd Duck', state: room('herd-mentality', 'ROUND_RESULTS', { newPinkCowId: 'p2', revealMs: 6000 }), secret: 'Bo', at: 6000 },
  { name: 'Mind Meter verdict', state: room('wavelength', 'ROUND_RESULTS', { teamZone: 0, heroes: [], results: { p1: {}, p2: {} } }), secret: 'Bullseye' },
  { name: 'Mind Meter hero', state: room('wavelength', 'ROUND_RESULTS', { teamZone: 3, heroes: ['p2'], results: { p1: {}, p2: {} } }), secret: 'Bo' },
  { name: 'Killing Floor', state: room('trivia-death', 'KILLING_FLOOR_RESULTS', { dead: ['p3'], survived: ['p1'] }), secret: 'Cy' },
  { name: 'Bluff truth', state: room('bluff-clash', 'ROUND_RESULTS', { truth: 'emus', revealTimeline: [500, 1600, 2250, 3350, 4450, 5400] }), secret: 'emus', at: 3350 },
  { name: 'Bracket match', state: room('bracket-battles', 'MATCH_RESULT', { winner: { answer: 'Glitter' }, revealTimeline: [300, 960, 2060, 2760] }), secret: 'Glitter', at: 2060 },
  { name: 'Bracket champion', state: room('bracket-battles', 'CHAMPION', { champion: { answer: 'Glitter' }, championAuthor: 'p1', revealTimeline: [300, 2300, 3600, 4600, 5130] }), secret: 'Glitter', at: 2300 },
  { name: 'Emoji phrase', state: room('emoji-telephone', 'REVEAL', { reveal: { phrase: 'Free Willy' }, revealTimeline: [500, 1300, 2100, 3100] }), secret: 'Free Willy', at: 2100 },
];

for (const c of cases) {
  test(`${c.name}: the result isn't said as the screen appears, only on its beat`, () => {
    const cue = onPhase(c.state, 'VOTING');
    assert.ok(!(cue.say || '').includes(c.secret), `opening line gives it away: ${cue.say}`);
    assert.ok(!(cue.card?.subtitle || '').includes(c.secret), 'the title card gives it away');
    const beat = (cue.later || []).find((l) => (l.say || '').includes(c.secret));
    assert.ok(beat, `nobody ever says ${c.secret}`);
    if (c.at !== undefined) assert.equal(beat.at, c.at);
    assert.ok(beat.at > 0);
  });
}

test('the escalation moments are announced', () => {
  assert.match(onPhase(room('quip-clash', 'PROMPTING', { finalRound: true, multiplier: 3, round: 3 }), 'ROUND_RESULTS').card?.title || '', /Final Round/);
  assert.match(onPhase(room('quip-clash', 'PROMPTING', { multiplier: 2, round: 2 }), 'ROUND_RESULTS').say || '', /double/);
  assert.match(onPhase(room('bluff-clash', 'BLUFFING', { finalFib: true, multiplier: 3, round: 5 }), 'ROUND_RESULTS').say || '', /triple/);
  assert.match(onPhase(room('wavelength', 'DIALING', { multiplier: 2, round: 3, clue: 'tea' }), 'ROUND_RESULTS').card?.subtitle || '', /Double/);
  assert.match(onPhase(room('bracket-battles', 'MATCHUP', { isFinal: true, answers: [{ answer: 'X' }, { answer: 'Y' }] }), 'MATCH_RESULT').card?.title || '', /Final/);
  assert.match(onPhase(room('trivia-death', 'QUESTION', { stake: 700, question: 'Q?' }), 'QUESTION_RESULTS').say || '', /^For 700 dollars: Q\?/);
});

test('the score strip never catches up during render (a reveal sets its hold in an effect, after the strip renders)', async () => {
  // No DOM renderer here, so this reads the source: every setShown in ScoreTicker must be deferred.
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../components/party/HostShow.tsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('export function ScoreTicker'));
  const calls = [...body.matchAll(/setShown\(/g)].map((m) => body.slice(Math.max(0, m.index! - 40), m.index!));
  assert.ok(calls.length > 0);
  for (const before of calls) assert.match(before, /setTimeout\(\(\) => $/, `setShown outside a timer: …${before}`);
});

test('a phone keeps its old score until the TV has landed the result', async () => {
  const { revealHoldMs } = await import('../components/party/show/reveal');
  assert.equal(revealHoldMs({ revealMs: 4200 }), 4200);
  assert.equal(revealHoldMs({ revealTimeline: [0, 900, 2600] }), 2600, 'the last beat is the points');
  assert.equal(revealHoldMs({}), 0, 'an ordinary screen has nothing to wait for');
  assert.equal(revealHoldMs(null), 0);
  // The header read the new score straight from the room, so it jumped before the TV said why.
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../app/party/player/[roomCode]/[playerId]/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /player-header-score">[^\n]*<HeldScore /);
});
