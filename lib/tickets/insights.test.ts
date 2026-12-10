import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, buildTicket, linkTickets, type Ticket } from './tickets';
import { areaOf, areaTiles, countBy, layoutGraph, needsReason, ticketGraph, timeToClose, weeklyFlow, type Place } from './insights';

const who = { userId: 'u1', username: 'noah' };
const mk = (id: string, path: string, at: string, kind = 'bug') =>
  buildTicket({ kind, message: `ticket ${id}`, context: { path } }, who, { id, now: new Date(at) });
const places: Place[] = [
  { href: '/recipes', label: 'Recipes', icon: '🍳' },
  { href: '/recipes?view=list', label: 'Grocery list', icon: '🛒' },
  { href: '/study', label: 'PA Study', icon: '🩺' },
  { href: '/study/tests', label: 'Practice tests', icon: '📝' },
  { href: '/workout', label: 'Workout', icon: '🏋️' },
];

test('a ticket belongs to the app its page is in', () => {
  assert.equal(areaOf(mk('a', '/recipes?view=list', '2026-12-01T00:00:00Z'), places).label, 'Recipes');
  assert.equal(areaOf(mk('b', '/study/tests/2eUBc6vyHIyl', '2026-12-01T00:00:00Z'), places).label, 'PA Study');
  assert.equal(areaOf(mk('c', '/workout/active?gym=x', '2026-12-01T00:00:00Z'), places).id, '/workout');
  assert.equal(areaOf(mk('d', '/', '2026-12-01T00:00:00Z'), places).label, 'Home');
  assert.deepEqual(areaOf(mk('e', '/party/admin', '2026-12-01T00:00:00Z'), places), { id: '/party', label: 'Party', icon: '📄' });
  const site = { ...mk('f', '/', '2026-12-01T00:00:00Z'), auto: { source: 'server' } } as unknown as Ticket;
  assert.equal(areaOf(site, places).id, 'site');
  assert.equal(areaOf(mk('g', '/api/recipes/kitchen', '2026-12-01T00:00:00Z'), places).label, 'Recipes', 'an API counts as its app');
  assert.equal(areaOf(mk('h', '/api/backups', '2026-12-01T00:00:00Z'), places).id, 'site', 'an API no app owns is behind the scenes');
});

test('weekly flow counts filed, closed, and what was still open at each week’s end', () => {
  const a = mk('a', '/recipes', '2026-11-24T10:00:00Z'); // Tue, week of 23 Nov
  const b = mk('b', '/study', '2026-11-25T10:00:00Z');
  const c = mk('c', '/study', '2026-12-08T10:00:00Z'); // week of 7 Dec
  applyPatch(a, { status: 'done' }, new Date('2026-12-02T10:00:00Z')); // closed in week of 30 Nov
  const flow = weeklyFlow([a, b, c], new Date('2026-12-10T12:00:00Z'), 3);
  assert.deepEqual(flow, [
    { week: '2026-11-23', filed: 2, closed: 0, open: 2 },
    { week: '2026-11-30', filed: 0, closed: 1, open: 1 },
    { week: '2026-12-07', filed: 1, closed: 0, open: 2 },
  ]);
});

test('time to close is the median days to done, by kind; won’t fix is left out', () => {
  const a = mk('a', '/recipes', '2026-12-01T00:00:00Z');
  const b = mk('b', '/recipes', '2026-12-01T00:00:00Z');
  const c = mk('c', '/recipes', '2026-12-01T00:00:00Z', 'idea');
  const d = mk('d', '/recipes', '2026-12-01T00:00:00Z');
  applyPatch(a, { status: 'done' }, new Date('2026-12-02T00:00:00Z'));
  applyPatch(b, { status: 'done' }, new Date('2026-12-04T00:00:00Z'));
  applyPatch(c, { status: 'done' }, new Date('2026-12-11T00:00:00Z'));
  applyPatch(d, { status: 'wontfix' }, new Date('2026-12-30T00:00:00Z'));
  const times = timeToClose([a, b, c, d]);
  assert.equal(times.overall, 3);
  assert.deepEqual(times.byKind, [{ kind: 'bug', closed: 2, medianDays: 2 }, { kind: 'idea', closed: 1, medianDays: 10 }]);
  assert.deepEqual(countBy([a, b, c, d], (t) => t.kind), [{ key: 'bug', count: 3 }, { key: 'idea', count: 1 }]);
});

test('tiles put the apps with the most still open first', () => {
  const a = mk('a', '/recipes', '2026-12-01T00:00:00Z');
  const b = mk('b', '/recipes?view=week', '2026-12-02T00:00:00Z', 'idea');
  const c = mk('c', '/study', '2026-12-03T00:00:00Z');
  const d = mk('d', '/study/add', '2026-12-04T00:00:00Z');
  const e = mk('e', '/study', '2026-12-05T00:00:00Z');
  applyPatch(a, { status: 'done' }, new Date('2026-12-06T00:00:00Z'));
  applyPatch(c, { status: 'done' }, new Date('2026-12-06T00:00:00Z'));
  applyPatch(d, { status: 'in_progress' }, new Date('2026-12-06T00:00:00Z'));
  const tiles = areaTiles([a, b, c, d, e], places);
  assert.deepEqual(tiles.map((t) => [t.label, t.total, t.open, t.inProgress, t.done, t.bugs]), [['PA Study', 3, 1, 1, 1, 3], ['Recipes', 2, 1, 0, 1, 1]]);
  assert.equal(tiles[0].lastAt, e.createdAt);
});

test('the graph draws each linked pair once, and lays it out the same way every time inside the box', () => {
  const a = mk('a', '/recipes', '2026-12-01T00:00:00Z');
  const b = mk('b', '/recipes', '2026-12-02T00:00:00Z');
  const c = mk('c', '/study', '2026-12-03T00:00:00Z');
  const d = mk('d', '/study', '2026-12-04T00:00:00Z');
  linkTickets([a, b, c, d], a.id, b.id, 'related', 'admin', new Date());
  linkTickets([a, b, c, d], c.id, d.id, 'duplicate_of', 'admin', new Date());
  const graph = ticketGraph([a, b, c, d], places);
  assert.deepEqual(graph.edges, [{ a: 'a', b: 'b', duplicate: false }, { a: 'c', b: 'd', duplicate: true }]);
  assert.deepEqual(graph.nodes.map((n) => n.degree), [1, 1, 1, 1]);

  const size = { width: 400, height: 300 };
  const one = layoutGraph(graph.nodes, graph.edges, size);
  const two = layoutGraph(graph.nodes, graph.edges, size);
  assert.deepEqual(one, two, 'repeatable');
  for (const n of one.nodes) assert.ok(n.x >= 0 && n.x <= 400 && n.y >= 0 && n.y <= 300, `${n.id} inside`);
  const at = (id: string) => one.nodes.find((n) => n.id === id)!;
  const dist = (p: string, q: string) => Math.hypot(at(p).x - at(q).x, at(p).y - at(q).y);
  assert.ok(dist('a', 'b') < dist('a', 'c'), 'linked tickets in one app sit closer than ones in another app');
  assert.equal(one.clusters.length, 2);
});

test('dragging a closed ticket back to open or in progress needs a reason', () => {
  assert.equal(needsReason('done', 'open'), true);
  assert.equal(needsReason('wontfix', 'in_progress'), true);
  assert.equal(needsReason('open', 'done'), false);
  assert.equal(needsReason('done', 'wontfix'), false);
});
