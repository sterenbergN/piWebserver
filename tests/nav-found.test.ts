import test from 'node:test';
import { strict as assert } from 'node:assert';
import { countVisit, readUsage, usualPlaces, type NavUsage } from '../lib/nav-usage';
import { countPlace, markFound, readVisits, rememberPage } from '../components/useNavPins';

// Minimal localStorage for node (the helpers read it when called, not on import).
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }).localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
};

/** What the navbar does on each page: note it as recent, then tick off the places it is. */
function visit(href: string, places: string[] = [href]) {
  rememberPage(href);
  return markFound(places);
}

test('places stay found after they drop out of the recent pages', () => {
  store.clear();
  // A device from before there was a found list: only recent pages.
  store.set('nav:recent', JSON.stringify(['/blog']));
  for (const page of ['/workout/health', '/today', '/recipes', '/journal', '/notes', '/reader', '/golf', '/habits']) visit(page);
  // A corner (not a page, so never "recent") is a new place...
  assert.deepEqual(visit('/workout/health', ['/workout/health', '/workout/health?tab=plan']).fresh, ['/workout/health?tab=plan']);
  // ...and going back to pages that have since left the last six recent ones is not.
  assert.deepEqual(visit('/today').fresh, []);
  assert.deepEqual(visit('/blog').fresh, []);
  assert.deepEqual(visit('/workout/health', ['/workout/health', '/workout/health?tab=plan']).fresh, []);
});

test('a brand-new device starts its found list on the first page', () => {
  store.clear();
  assert.deepEqual(visit('/blog').fresh, []);
  assert.deepEqual(JSON.parse(store.get('nav:found') ?? 'null'), ['/blog']);
  assert.deepEqual(visit('/gallery').fresh, ['/gallery']);
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 21, 12);
const visits = (list: [href: string, daysAgo: number][]) =>
  list.sort((a, b) => b[1] - a[1]).reduce<NavUsage>((u, [href, ago]) => countVisit(u, href, NOW - ago * DAY), {});
const all = () => true;

test('your usual waits until there is a pattern, then puts the most used first', () => {
  assert.deepEqual(usualPlaces(visits([['/today', 1], ['/today', 2], ['/today', 3]]), NOW, all), [], 'one place is no pattern');
  const usage = visits([1, 2, 3, 4].flatMap((d): [string, number][] => [['/today', d], ['/workout', d + 0.1], ...(d < 4 ? [['/recipes', d + 0.2] as [string, number]] : [])]));
  assert.deepEqual(usualPlaces(usage, NOW, all).slice(2), ['/recipes']);
  assert.equal(usualPlaces(usage, NOW, all, 2).length, 2);
  assert.deepEqual(usualPlaces(usage, NOW, (h) => h !== '/recipes'), [], 'a place you can’t open doesn’t count towards it');
});

test('an old habit fades, and one page left open or reloaded is one visit', () => {
  const old = visits([90, 91, 92, 93, 94, 95].flatMap((d): [string, number][] => [['/golf', d], ['/cad', d + 0.1], ['/stats', d + 0.2]]));
  assert.deepEqual(usualPlaces(old, NOW, all), []);
  const once = countVisit({}, '/today', NOW);
  assert.equal(countVisit(once, '/today', NOW + 60_000), once);
  assert.ok(countVisit(once, '/today', NOW + DAY)['/today'].score > 1.9);
  assert.ok(countVisit(countVisit(once, '/daily', NOW + 1000), '/today', NOW + 2000)['/today'].score > 1.9, 'coming back from elsewhere counts');
});

test('the counts stay small, and survive a broken store', () => {
  let usage: NavUsage = {};
  for (let i = 0; i < 100; i++) usage = countVisit(usage, `/p${i}`, NOW + i * 1000);
  assert.equal(Object.keys(usage).length, 40);
  assert.ok(usage['/p99'], 'the newest always gets in');
  assert.deepEqual(readUsage('not json'), {});
  assert.deepEqual(readUsage('{"/a":{"score":"x","at":1},"b":{"score":1,"at":1},"/c":null,"/d":{"score":1,"at":1}}'), { '/d': { score: 1, at: 1 } });
  store.clear();
  countPlace('/today', NOW);
  countPlace('/daily', NOW + 1);
  assert.deepEqual(Object.keys(readVisits()).sort(), ['/daily', '/today']);
});
