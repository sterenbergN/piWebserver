import test from 'node:test';
import { strict as assert } from 'node:assert';
import { allPlaces, atPlace, defaultPins, isCurrentItem, isStudyPath, matchNavItems, navGroups, orderRooms, pickSurprise, placesFor, scrollEdges } from '../components/nav-links';
import { GAMES } from './games/registry';
import { GAME_CATALOG } from './party/catalog';
import { addListItem, emptyKitchen, groceriesLeft, mealsToday } from './recipes/kitchen';
import { withoutBlogAlbums } from './site-content';

const items = navGroups(true).flatMap((g) => g.items);
const item = (href: string) => items.find((i) => i.href === href)!;
const current = (href: string, path: string, hash = '', search = '') => isCurrentItem(item(href), path, hash, items, search);

test('the most specific page in a section is the current one', () => {
  assert.ok(current('/workout/health', '/workout/health'));
  assert.ok(!current('/workout', '/workout/health'));
  assert.ok(current('/daily/leaderboard', '/daily/leaderboard'));
  assert.ok(!current('/daily', '/daily/leaderboard'));
  assert.ok(current('/journal', '/journal/posts/abc'));
  assert.ok(!current('/', '/journal'));
});

test('pages sharing a path are told apart by query or hash', () => {
  assert.ok(current('/recipes', '/recipes'));
  assert.ok(current('/recipes?view=list', '/recipes', '', 'view=list'));
  assert.ok(!current('/recipes', '/recipes', '', 'view=list'));
  assert.ok(current('/recipes?view=week', '/recipes', '', 'recipe=stew&view=week'));
  assert.ok(current('/tools#calculators', '/tools'));
  assert.ok(current('/tools#movies', '/tools', 'movies'));
  assert.ok(!current('/tools#calculators', '/tools', 'movies'));
});

test('every page is listed once, and the buried ones can be found by name', () => {
  const hrefs = items.map((i) => i.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(matchNavItems(items, 'grocery')[0].href, '/recipes?view=list');
  assert.equal(matchNavItems(items, 'diary')[0].href, '/journal');
  assert.deepEqual(matchNavItems(items, '   '), []);
  assert.ok(!navGroups(false).flatMap((g) => g.items).some((i) => i.href === '/admin'));
});

test('every place is on the map once, and every game has its own way in', () => {
  const groups = navGroups(true);
  const hrefs = allPlaces(groups).map((p) => p.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const game of GAMES) assert.ok(hrefs.includes(`/game?game=${game.id}`), `${game.id} is in the arcade`);
  assert.equal(hrefs.filter((h) => h.startsWith('/game?')).length, GAMES.length);
  for (const game of GAME_CATALOG) assert.ok(hrefs.includes(`/party?tab=host&guide=${game.id}`), `${game.id} is at the party`);
  assert.equal(hrefs.filter((h) => h.includes('guide=')).length, GAME_CATALOG.length);
});

test('a game can be found by name, and the party is easy to find', () => {
  const places = allPlaces(navGroups(false));
  assert.equal(matchNavItems(places, 'snake')[0].href, '/game?game=snake');
  assert.equal(matchNavItems(places, 'party')[0].href, '/party');
  assert.equal(matchNavItems(places, 'mind meter')[0].href, '/party?tab=host&guide=wavelength');
});

test('your day comes first once signed in; a visitor starts with who this is', () => {
  const groups = navGroups(false);
  assert.equal(orderRooms(groups, true)[0].id, 'day');
  assert.equal(orderRooms(groups, false)[0].id, 'noah');
  assert.equal(orderRooms(groups, true).length, groups.length);
  assert.ok(orderRooms(groups, false).findIndex((r) => r.id === 'play') <= 1, 'party games stay near the top for a visitor');
});

test('Study is a space of its own for the account that lives there', () => {
  assert.ok(current('/study', '/study'));
  assert.ok(current('/study/tests', '/study/tests/abc'));
  assert.ok(!current('/study', '/study/tests/abc'), 'a test belongs to Practice tests, not PA Today');
  assert.ok(current('/study/anki', '/study/anki'));
  assert.ok(isStudyPath('/study/review'));
  assert.ok(!isStudyPath('/study-notes'));
  assert.ok(!isStudyPath('/today'));

  const groups = navGroups(false);
  assert.equal(orderRooms(groups, true, true)[0].id, 'study');
  assert.equal(orderRooms(groups, true, true)[1].id, 'day');
  assert.equal(orderRooms(groups, true)[0].id, 'day');
  assert.equal(orderRooms(groups, true, true).length, groups.length);

  const places = allPlaces(groups).map((p) => p.href);
  for (const pin of defaultPins(true, true)) assert.ok(places.includes(pin), pin);
  assert.equal(defaultPins(true, true)[0], '/study');
  assert.equal(defaultPins(true)[0], '/today');
  assert.equal(defaultPins(false, true)[0], '/blog', 'the setting means nothing signed out');
});

test('a surprise is somewhere new, and never where you are', () => {
  const places = allPlaces(navGroups(false)).slice(0, 3);
  const [a, b, c] = places.map((p) => p.href);
  assert.equal(pickSurprise(places, [a, b], undefined, () => 0).href, c);
  assert.equal(pickSurprise(places, [a, b, c], a, () => 0).href, b, 'seen it all: anywhere but here');
  assert.equal(pickSurprise(places, [], c, () => 0.99).href, b);
});

test('account-only places stay on the map but aren\'t a goal for a visitor', () => {
  const groups = navGroups(false);
  const visitor = placesFor(groups, false).map((p) => p.href);
  assert.ok(allPlaces(groups).some((p) => p.href === '/journal'));
  assert.ok(!visitor.includes('/journal'));
  assert.ok(placesFor(groups, true).some((p) => p.href === '/journal'));
});

test('a corner is only reached by its exact link', () => {
  const places = allPlaces(navGroups(false));
  const at = (href: string) => places.find((p) => p.href === href)!;
  assert.ok(atPlace(at('/habits#garden'), '/habits', 'garden'));
  assert.ok(!atPlace(at('/habits#garden'), '/habits', 'stats'));
  assert.ok(atPlace(at('/game?game=snake'), '/game', '', 'game=snake'));
  assert.ok(!atPlace(at('/game?game=snake'), '/game', '', 'game=flap'));
});

test('adding to the list skips what is already waiting there', () => {
  const once = addListItem(emptyKitchen(), '  Milk ');
  assert.deepEqual(once.listItems.map((i) => i.text), ['Milk']);
  assert.equal(addListItem(once, 'milk').listItems.length, 1);
  const bought = { ...once, got: [once.listItems[0].id] };
  assert.equal(addListItem(bought, 'milk').listItems.length, 2);
  assert.equal(groceriesLeft([], once, '2026-10-26'), 1);
  assert.equal(groceriesLeft([], bought, '2026-10-26'), 0);
});

test('today\'s meals come from the right day of the week', () => {
  const recipe = { id: 'r1', title: 'Stew', servings: 2, sections: [] } as never;
  const kitchen = { ...emptyKitchen(), plans: { '2026-10-26': [
    { id: 'a', recipeId: 'r1', servings: 2, day: 4 },
    { id: 'b', recipeId: 'r1', servings: 2, day: 0 },
    { id: 'c', recipeId: 'r1', servings: 2, day: null },
    { id: 'd', recipeId: 'gone', servings: 2, day: 4 },
  ] } };
  const meals = mealsToday([recipe], kitchen, '2026-10-30');
  assert.equal(meals.week, '2026-10-26');
  assert.deepEqual(meals.tonight.map((m) => m.entry.id), ['a']);
  assert.deepEqual(meals.prep.map((m) => m.entry.id), ['c']);
});

test('the old album of blog pictures stays out of the gallery, and other albums stay in', () => {
  const albums = [{ id: 'general' }, { id: 'blog-post-images' }, { id: 'trip' }];
  assert.deepEqual(withoutBlogAlbums(albums).map((a) => a.id), ['general', 'trip']);
});

test('My day is what you do each day, and the Desk is what you sit down to', () => {
  const room = (id: string) => navGroups(true).find((g) => g.id === id)!.items.map((i) => i.href);
  assert.deepEqual(room('day'), ['/today', '/daily', '/habits', '/chores', '/journal', '/quick-notes', '/daily/leaderboard']);
  assert.deepEqual(room('desk'), ['/notes', '/worklog', '/reader', '/skills', '/wishlist']);
  assert.ok(room('workshop').includes('/tools#convert'));
  assert.ok(!room('night').includes('/tools#convert'));
  // Calculators still answer for /tools with no hash, now the converter shares their room.
  assert.ok(current('/tools#calculators', '/tools'));
  assert.ok(current('/tools#convert', '/tools', 'convert'));
});

test('no place was lost in the move: pins, docks and found lists go by these addresses', () => {
  const places = new Set(allPlaces(navGroups(true)).map((p) => p.href));
  for (const href of [
    '/today', '/daily', '/skills', '/habits', '/chores', '/journal', '/reader', '/notes', '/worklog', '/quick-notes', '/wishlist', '/daily/leaderboard',
    '/habits#garden', '/habits#stats', '/daily#practice', '/daily#archive', '/daily#stats', '/skills/review', '/chores#garden', '/chores#home', '/journal/posts',
    '/tools#calculators', '/tools#movies', '/tools#food', '/tools#convert',
  ]) assert.ok(places.has(href), href);
});

test('every room has its place in the order, and a new one goes last', () => {
  const groups = navGroups(false);
  for (const signedIn of [true, false]) {
    const ids = orderRooms([{ ...groups[0], id: 'brand-new' }, ...groups], signedIn).map((g) => g.id);
    assert.equal(ids[ids.length - 1], 'brand-new');
    assert.notEqual(ids[ids.length - 2], 'desk');
    assert.equal(ids.indexOf('desk'), ids.indexOf('day') + 1);
  }
});

test('a sideways bar says which way there is more', () => {
  assert.deepEqual(scrollEdges({ scrollLeft: 0, clientWidth: 390, scrollWidth: 390 }), { left: false, right: false });
  assert.deepEqual(scrollEdges({ scrollLeft: 0, clientWidth: 390, scrollWidth: 770 }), { left: false, right: true });
  assert.deepEqual(scrollEdges({ scrollLeft: 100, clientWidth: 390, scrollWidth: 770 }), { left: true, right: true });
  assert.deepEqual(scrollEdges({ scrollLeft: 379.5, clientWidth: 390, scrollWidth: 770 }), { left: true, right: false });
});
