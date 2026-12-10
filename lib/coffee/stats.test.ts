import test from 'node:test';
import { strict as assert } from 'node:assert';
import { normalizeCoffee, type Brew } from './model';
import {
  averageBy, bestBrew, bestRecipes, brewStreak, brewsPerWeek, freshnessRatings, grindPoints, overview, ratingByBin, ratioPoints, tasteTrends,
} from './stats';

const at = (y: number, m: number, d: number, h = 8) => new Date(y, m - 1, d, h).toISOString();
const brew = (over: Partial<Brew>): Brew => ({ id: Math.random().toString(36).slice(2, 10), at: at(2026, 12, 1), method: 'v60', dose: 15, water: 250, tasteNotes: [], ...over });

test('averages by group count every brew but only rated ones move the average', () => {
  const brews = [brew({ beanId: 'a', rating: 4 }), brew({ beanId: 'a', rating: 3 }), brew({ beanId: 'a' }), brew({ beanId: 'b', rating: 5 }), brew({})];
  const out = averageBy(brews, (b) => b.beanId);
  assert.deepEqual(out.map((a) => [a.key, a.count, a.rated, a.avg]), [['a', 3, 2, 3.5], ['b', 1, 1, 5]]);
});

test('the best brew is the highest rated, ties going to the newest', () => {
  const old = brew({ id: 'old', at: at(2026, 11, 1), rating: 4.5 });
  const recent = brew({ id: 'new', at: at(2026, 12, 1), rating: 4.5 });
  assert.equal(bestBrew([old, recent, brew({ rating: 3 })])?.id, 'new');
  assert.equal(bestBrew([brew({})]), undefined);
  const data = normalizeCoffee({ brews: [old, recent, { ...brew({ id: 'chem', method: 'chemex', rating: 5, dose: 30, water: 500 }) }] });
  assert.deepEqual(bestRecipes(data).map((r) => [r.method, r.brew.id, r.count]), [['chemex', 'chem', 1], ['v60', 'new', 2]]);
});

test('brews per week line up with Monday-start weeks, oldest first', () => {
  const now = new Date(2026, 11, 10, 12); // Thursday 10 Dec
  const brews = [brew({ at: at(2026, 12, 7), rating: 4 }), brew({ at: at(2026, 12, 9), rating: 3 }), brew({ at: at(2026, 12, 6) })];
  const weeks = brewsPerWeek(brews, now, 3);
  assert.deepEqual(weeks.map((w) => [w.week, w.count, w.avg]), [['2026-11-23', 0, undefined], ['2026-11-30', 1, undefined], ['2026-12-07', 2, 3.5]]);
});

test('the streak counts days in a row, allowing today not to have a brew yet', () => {
  const now = new Date(2026, 11, 10, 7);
  const brews = [brew({ at: at(2026, 12, 9) }), brew({ at: at(2026, 12, 8) }), brew({ at: at(2026, 12, 8, 15) }), brew({ at: at(2026, 12, 6) })];
  assert.equal(brewStreak(brews, now), 2);
  assert.equal(brewStreak([...brews, brew({ at: at(2026, 12, 10, 6) })], now), 3);
  assert.equal(brewStreak([brew({ at: at(2026, 12, 7) })], now), 0);
});

test('chart points and bins only use rated brews with a value', () => {
  const brews = [brew({ rating: 4, grindSetting: '22 clicks' }), brew({ rating: 3, grindSetting: 'fine', water: 240 }), brew({ grindSetting: '20' })];
  assert.deepEqual(ratioPoints(brews).map((p) => [p.x, p.y]), [[16.7, 4], [16, 3]]);
  assert.deepEqual(grindPoints(brews).map((p) => [p.x, p.y]), [[22, 4]]);
  assert.deepEqual(ratingByBin(brews, (b) => b.water / b.dose, 0.5), [{ value: 16, count: 1, avg: 3 }, { value: 16.5, count: 1, avg: 4 }]);
});

test('freshness buckets use each bean’s roast date', () => {
  const data = normalizeCoffee({
    beans: [{ id: 'e', name: 'Guji', roastDate: '2026-12-01' }, { id: 'n', name: 'No date' }],
    brews: [
      { ...brew({ id: 'a', beanId: 'e', at: at(2026, 12, 4), rating: 3 }) },
      { ...brew({ id: 'b', beanId: 'e', at: at(2026, 12, 10), rating: 5 }) },
      { ...brew({ id: 'c', beanId: 'n', rating: 1 }) },
    ],
  });
  const buckets = freshnessRatings(data);
  assert.deepEqual(buckets.slice(0, 2).map((b) => [b.count, b.avg]), [[1, 3], [1, 5]]);
  assert.equal(buckets.reduce((s, b) => s + b.count, 0), 2);
});

test('taste trends count each note, recent ones, and the ratings they came with', () => {
  const now = new Date(2026, 11, 10);
  const brews = [
    brew({ at: at(2026, 12, 9), tasteNotes: ['sweet', 'fruity'], rating: 5 }),
    brew({ at: at(2026, 12, 1), tasteNotes: ['sweet'], rating: 4 }),
    brew({ at: at(2026, 10, 1), tasteNotes: ['bitter'], rating: 2 }),
  ];
  assert.deepEqual(tasteTrends(brews, now), [
    { tag: 'sweet', count: 2, recent: 2, avg: 4.5 },
    { tag: 'bitter', count: 1, recent: 0, avg: 2 },
    { tag: 'fruity', count: 1, recent: 1, avg: 5 },
  ]);
});

test('the overview picks a favourite bean only once it has two rated brews', () => {
  const now = new Date(2026, 11, 10, 12);
  const data = normalizeCoffee({
    beans: [{ id: 'e', name: 'Guji' }, { id: 'k', name: 'Kenya' }],
    brews: [
      brew({ id: '1', beanId: 'e', rating: 4, at: at(2026, 12, 9) }), brew({ id: '2', beanId: 'e', rating: 5, at: at(2026, 12, 10) }),
      brew({ id: '3', beanId: 'k', rating: 5, at: at(2026, 12, 1), method: 'chemex' }), brew({ id: '4', at: at(2026, 12, 8) }),
    ],
  });
  const o = overview(data, now);
  assert.equal(o.total, 4);
  assert.equal(o.rated, 3);
  assert.equal(o.unrated, 1);
  assert.equal(o.avg, 4.7);
  assert.equal(o.thisWeek, 3);
  assert.equal(o.streak, 3);
  assert.equal(o.favouriteBean?.bean.id, 'e');
  assert.equal(o.favouriteMethod?.method, 'v60');
  assert.equal(o.coffeeGrams, 60);
});
