import test from 'node:test';
import { strict as assert } from 'node:assert';
import { hallBeat, hallRecords, hallView, headToHeads, lobbyHall, nightOf, placePoints, seasonLabel, seasonOf, standings, type HallResult } from './hall';
import type { GameType } from './types';

let n = 0;
/** A game: names in finishing order with their place; lower-case names are guests. */
const game = (at: Date, players: [string, number, number?][], type: GameType = 'quip-clash'): HallResult => ({
  id: `g${n++}`, at: at.getTime(), game: type, awards: [],
  players: players.map(([who, place, points]) => ({ ...(who === who.toLowerCase() ? { guest: who } : { id: who }), place, points: points ?? 100 - place })),
});
const day = (d: number, h = 20) => new Date(2026, 10, d, h);

test('seasons are calendar quarters by local time, to the minute', () => {
  assert.equal(seasonOf(new Date(2026, 8, 30, 23, 59, 59).getTime()), '2026-Q3');
  assert.equal(seasonOf(new Date(2026, 9, 1, 0, 0).getTime()), '2026-Q4');
  assert.equal(seasonOf(new Date(2026, 11, 31, 23, 59, 59).getTime()), '2026-Q4');
  assert.equal(seasonOf(new Date(2027, 0, 1, 0, 0).getTime()), '2027-Q1');
  assert.equal(seasonLabel('2026-Q4'), 'Oct to Dec 2026');
});

test('a party that runs past midnight is one night', () => {
  assert.equal(nightOf(new Date(2026, 10, 7, 23).getTime()), '2026-11-07');
  assert.equal(nightOf(new Date(2026, 10, 8, 2).getTime()), '2026-11-07');
  assert.equal(nightOf(new Date(2026, 10, 8, 5).getTime()), '2026-11-08');
  assert.equal(nightOf(new Date(2027, 0, 1, 1).getTime()), '2026-12-31');
});

test('a place is worth one point plus one for everyone below it', () => {
  const four = [1, 2, 2, 4].map((place) => ({ place }));
  assert.deepEqual([1, 2, 4].map((p) => placePoints(four, p)), [4, 2, 1]);
  assert.equal(placePoints([{ place: 1 }, { place: 1 }], 1), 1, 'all tied: a point each for playing');
});

test('standings: accounts only, a guest still counts as someone beaten, and ties share a place', () => {
  const table = standings([
    game(day(1), [['Ana', 1], ['Ben', 2], ['cy', 3]]), // 3, 2
    game(day(2), [['Ben', 1], ['Ana', 2]]), // 2, 1
    game(day(3), [['Dee', 1], ['cy', 2], ['eve', 3]]), // 3
  ]);
  assert.deepEqual(table.map((r) => [r.id, r.points, r.place]), [['Ana', 4, 1], ['Ben', 4, 1], ['Dee', 3, 3]]);
  assert.deepEqual(table.map((r) => r.wins), [1, 1, 1]);
  assert.equal(standings([game(day(1), [['Ana', 1], ['Ben', 1]])])[0].wins, 0, 'a game everyone ties has no winner');
});

test('head to head counts who finished above whom, per game too', () => {
  const [pair, ...rest] = headToHeads([
    game(day(1), [['Ben', 1], ['cy', 2], ['Ana', 3]]),
    game(day(2), [['Ana', 1], ['Ben', 2]], 'kart-clash'),
    game(day(3), [['Ana', 1], ['Ben', 1], ['cy', 3]]),
  ]);
  assert.equal(rest.length, 0);
  assert.deepEqual([pair.a, pair.b, pair.games, pair.aWins, pair.bWins, pair.ties], ['Ana', 'Ben', 3, 1, 1, 1]);
  assert.deepEqual(pair.byGame, [{ game: 'quip-clash', aWins: 0, bWins: 1, ties: 1 }, { game: 'kart-clash', aWins: 1, bWins: 0, ties: 0 }]);
});

test('records: the longest run, the longest night, and the biggest win at each game', () => {
  const records = hallRecords([
    game(day(1, 20), [['Ana', 1, 50], ['Ben', 2, 20]]),
    game(day(1, 21), [['Ana', 1, 9], ['Ben', 1, 9]]), // all tied: no end to the run
    game(day(1, 22), [['Ana', 1, 60], ['Ben', 2, 10]]),
    game(day(2), [['Ben', 1, 70], ['Ana', 2, 20]]), // equals the 50: Ana keeps it
    game(day(3), [['cy', 1, 900], ['Ben', 2, 0]]), // a guest holds no records
    game(day(4), [['Ben', 1, 5], ['Ana', 2, 1]], 'kart-clash'),
  ]);
  assert.deepEqual([records.run!.id, records.run!.value], ['Ana', 2]);
  assert.deepEqual(records.night, { ids: ['Ana', 'Ben'], value: 3, night: '2026-11-01' });
  assert.deepEqual(records.margins.map((m) => [m.game, m.id, m.value]), [['quip-clash', 'Ana', 50], ['kart-clash', 'Ben', 4]]);
});

test('the final show’s extra beat: a new leader, then records, and nothing when nothing changed', () => {
  const beat = (before: HallResult[], last: HallResult) => hallBeat(before, last, last.players.map((_, i) => `seat${i}`));
  const first = game(day(1), [['Ana', 1, 50], ['Ben', 2, 40]]);
  assert.deepEqual(beat([], first), { kind: 'lead', playerIds: ['seat0'], value: 0 });
  const again = game(day(2), [['Ana', 1, 45], ['Ben', 2, 40]]);
  assert.equal(beat([first], again), null, 'still the leader, no record');
  const big = game(day(2), [['Ana', 1, 90], ['Ben', 2, 40]]);
  assert.deepEqual(beat([first], big), { kind: 'margin', playerIds: ['seat0'], value: 50 });
  const third = game(day(3), [['Ana', 1, 41], ['Ben', 2, 40]]);
  assert.deepEqual(beat([first, again], third), { kind: 'run', playerIds: ['seat0'], value: 3 });
  assert.equal(beat([first, again, third], game(day(4), [['Ana', 1, 41], ['Ben', 2, 40]])), null, 'the same run, longer: said once');
  assert.deepEqual(beat([first], game(day(2), [['Ben', 1, 41], ['Ana', 2, 40]])), null, 'level at the top: nobody leads yet');
  // Last season's points don't hold the lead in a new one.
  assert.equal(beat([first, again], game(new Date(2027, 0, 1), [['Ben', 1, 41], ['Ana', 2, 40]]))!.kind, 'lead');
});

test('the lobby line: this season’s leader, or last season’s champion, and the last night’s winner', () => {
  const list = [game(day(1), [['Ana', 1], ['Ben', 2]]), game(day(1, 22), [['Ana', 1], ['Ben', 2]]), game(day(5), [['Ben', 1], ['Ana', 2]])];
  const name = (id: string) => id;
  assert.deepEqual(lobbyHall(list, name, day(9).getTime()), { season: { label: 'Season leader', names: 'Ana' }, night: { names: 'Ben' } });
  assert.deepEqual(lobbyHall(list, name, day(5, 23).getTime())!.night, { names: 'Ana' }, 'tonight isn’t the last night');
  assert.equal(lobbyHall(list, name, new Date(2027, 0, 2).getTime())!.season!.label, 'Last season’s champion');
  assert.equal(lobbyHall([], name, 0), null);
});

test('the page lists past seasons, the current one even while empty, and guests only in results', () => {
  const view = hallView([game(day(1), [['Ana', 1], ['cy', 2]])], new Map([['Ana', 'Ana P']]), 'Ana', new Date(2027, 0, 2).getTime());
  assert.deepEqual(view.seasons.map((s) => [s.key, s.current, s.games]), [['2027-Q1', true, 0], ['2026-Q4', false, 1]]);
  assert.deepEqual(view.people, [{ name: 'Ana P', you: true }]);
  assert.deepEqual(view.recent[0].players.map((p) => [p.name, p.guest ?? false]), [['Ana P', false], ['cy', true]]);
});
