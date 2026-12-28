import test, { after, before, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { forgetSearches, heldSearches, searchMine } from '../lib/search-mine';
import { MINE_KINDS, spotId, spotIn, type MineKind } from '../lib/search-mine-kinds';
import { groupHits, searchDocs } from '../lib/search';

// Alice and Carol share a household; Bob has his own. Everything says "marker" and
// whose it is, so a leak shows up as another account's name in the results.

const root = process.cwd();
let dir = '';
const data = (...parts: string[]) => path.join(process.cwd(), '.data', ...parts);
const write = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value));
};
const T = '2026-03-04T15:00:00.000Z';
const MS = Date.parse(T);

async function seedAccount(id: string, NAME: string) {
  const m = `${NAME} marker`;
  await write(data('quick-notes', `${id}.json`), { notes: [{ id: `qn-${id}`, text: `${m} jot`, createdAt: T }] });
  await write(data('journal', `${id}.json`), { entries: { '2026-03-04': { text: `Dear diary, ${m} journal`, mood: null, updatedAt: T } } });
  await write(data('private-posts', id, 'posts.json'), [{ id: `post-${id}`, title: `${m} post`, description: '', markdown: 'words', updatedAt: T }]);
  await write(data('notes', id, 'library.json'), { seq: 1, items: {
    nb: { id: 'nb', kind: 'notebook', title: `${m} notebook`, updatedAt: MS, createdAt: MS },
    wl: { id: 'wl', kind: 'notebook', title: 'Work log', worklog: true, updatedAt: MS, createdAt: MS },
    bin: { id: 'bin', kind: 'notebook', title: `${m} binned`, trashedAt: MS, updatedAt: MS, createdAt: MS },
  } });
  await write(data('notes', id, 'books', 'nb', 'book.json'), { seq: 2, pageSeqs: { p1: 1 }, items: {
    p1: { id: 'p1', kind: 'page', order: 1, title: '', template: 'blank', updatedAt: MS, createdAt: MS },
    p2: { id: 'p2', kind: 'page', order: 2, title: `${m} gone`, deleted: true, updatedAt: MS, createdAt: MS },
  } });
  await write(data('notes', id, 'books', 'nb', 'pages', 'p1.json'), { seq: 1, items: { t: { id: 't', kind: 'text', text: `${m} typed`, updatedAt: MS } } });
  await write(data('notes', id, 'books', 'nb', 'inktext.json'), { seq: 1, items: { p1: { id: 'p1', updatedAt: MS, text: '', lines: [{ text: `${NAME} thermodynarnics`, box: [0, 0, 1, 1] }] } } });
  await write(data('notes', id, 'books', 'wl', 'book.json'), { seq: 2, pageSeqs: {}, items: {
    d1: { id: 'd1', kind: 'page', order: 1, day: '2026-03-02', template: 'worklog', updatedAt: MS, createdAt: MS },
    d2: { id: 'd2', kind: 'page', order: 2, day: '2026-03-02', template: 'worklog-more', updatedAt: MS, createdAt: MS },
  } });
  await write(data('notes', id, 'books', 'wl', 'inktext.json'), { seq: 1, items: { d2: { id: 'd2', updatedAt: MS, text: '', lines: [{ text: `${m} todo`, box: [0, 0, 1, 1] }] } } });
  await write(data('skills', id, 'skills.json'), {
    subjects: [{ id: `s-${id}`, name: `${m} subject`, topics: [{ id: 't', name: `${m} topic` }], resources: [{ id: 'r', title: `${m} resource`, kind: 'book' }], updatedAt: T }],
    inquiries: [{ id: `q-${id}`, question: `${m} question?`, status: 'open', updatedAt: T }],
  });
  await write(data('worklog', `${id}.json`), {
    ties: {}, notes: { a: { text: `${m} note`, date: '2026-03-03' } }, dropped: { b: { kind: 'todo', text: 'Book the van', note: `${m} reason`, at: MS, date: '2026-03-05' } },
    repeats: [{ id: 'r', text: `${m} training`, every: 'whenever', createdAt: MS }],
  });
  await write(data('habits', `${id}.json`), { habits: [{ id: `h-${id}`, name: `${m} habit`, createdOn: '2026-01-01' }], log: {} });
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'search-mine-'));
  process.chdir(dir);
  for (const [id, NAME] of [['alice', 'ALICE'], ['bob', 'BOB'], ['carol', 'CAROL']]) await seedAccount(id, NAME);
  await write(data('chores', 'households.json'), { households: [
    { id: 'home-shared', members: ['alice', 'carol'], invite: 'x', createdOn: '' }, { id: 'home-bob', members: ['bob'], invite: 'y', createdOn: '' },
  ] });
  await write(data('chores', 'home-shared.json'), { chores: [{ id: 'c1', name: 'HOUSEHOLD marker chore', createdOn: '2026-01-01', due: null }] });
  await write(data('chores', 'home-bob.json'), { chores: [{ id: 'c2', name: 'BOB marker chore', createdOn: '2026-01-01', due: null }] });
  await write(data('workouts', 'history.json'), { history: [
    { id: 'w1', userId: 'alice', timestamp: T, type: { name: 'ALICE marker workout' } }, { id: 'w2', userId: 'bob', timestamp: T, type: { name: 'BOB marker workout' } },
    { id: 'w3', timestamp: T, type: { name: 'NOBODY marker workout' } },
  ] });
  await write(data('workouts', 'workout_types.json'), { types: [{ ownerId: 'alice', name: 'ALICE marker type' }, { ownerId: 'bob', isPublic: true, name: 'BOB marker type' }] });
  await write(data('golf', 'rounds-index.json'), { rounds: [
    { id: 'g1', sport: 'disc', date: '2026-03-04', courseName: 'ALICE marker course', holes: 18, userIds: ['alice'], players: ['Alice'] },
    { id: 'g2', sport: 'disc', date: '2026-03-04', courseName: 'BOB marker course', holes: 18, userIds: ['bob'], players: ['Bob'] },
  ] });
  const recipe = (id: string, title: string, ownerId: string, hidden: boolean) => ({ id, slug: id, title, ownerId, private: hidden, summary: '', category: 'Dinner', servings: 2, tags: [], equipment: [], sections: [{ name: 'Main', steps: ['Boil [200 g | 200 g rutabaga]'] }], updatedAt: T, createdAt: T });
  await write(data('recipes', 'recipes.json'), { recipes: [recipe('r1', 'ALICE marker recipe', 'alice', true), recipe('r2', 'BOB marker recipe', 'bob', true), recipe('r3', 'PUBLIC marker recipe', 'bob', false)] });
});
beforeEach(forgetSearches);
after(async () => {
  process.chdir(root);
  await fs.rm(dir, { recursive: true, force: true });
});

const kinds = (groups: Awaited<ReturnType<typeof searchMine>>) => groups.map((g) => g.kind).sort();
const urls = (groups: Awaited<ReturnType<typeof searchMine>>) => groups.flatMap((g) => g.hits.map((h) => h.url));

test('finds this account’s own things, each with where to open it', async () => {
  const groups = await searchMine('alice', 'marker', 20);
  for (const kind of ['jot', 'journal', 'private-post', 'notebook', 'worklog', 'skill', 'lookup', 'habit', 'chore', 'workout', 'golf', 'recipe'] satisfies MineKind[]) {
    assert.ok(kinds(groups).includes(kind), `${kind} is found`);
  }
  const all = urls(groups);
  for (const url of [
    '/quick-notes#at-qn-alice', '/journal?date=2026-03-04', '/journal/posts/post-alice', '/notes?notebook=nb', '/notes?notebook=nb&page=p1', '/worklog?date=2026-03-02', '/worklog?date=2026-03-03', '/worklog?date=2026-03-05', '/worklog',
    '/skills/s-alice', '/skills/s-alice?tab=topics', '/skills/s-alice#r-r', '/skills?view=inquiries&lookup=q-alice', '/habits#at-h-alice', '/chores#at-c1',
    '/workout/analytics?tab=history#at-w1', '/golf#round/g1', '/recipes?recipe=r1',
  ]) assert.ok(all.includes(url), url);
  // In the bin or deleted: not found.
  assert.ok(!JSON.stringify(groups).includes('binned') && !JSON.stringify(groups).includes('gone'));
  const journal = groups.find((g) => g.kind === 'journal')!.hits[0];
  assert.match(journal.snippet!, /ALICE marker journal/);
});

test('one account never sees another’s things, except what their household shares', async () => {
  // Both searched, one after the other and at once, with everything already in memory.
  await Promise.all(['alice', 'bob', 'carol'].map((id) => searchMine(id, 'marker', 50)));
  const [alice, bob, carol] = await Promise.all(['alice', 'bob', 'carol'].map(async (id) => JSON.stringify(await searchMine(id, 'marker', 50))));
  assert.ok(alice.includes('ALICE') && !/BOB|CAROL|NOBODY|PUBLIC/.test(alice));
  assert.ok(bob.includes('BOB') && !/ALICE|CAROL|HOUSEHOLD|NOBODY|PUBLIC/.test(bob));
  assert.ok(carol.includes('CAROL') && !/ALICE|BOB|NOBODY|PUBLIC/.test(carol));
  assert.ok(alice.includes('HOUSEHOLD') && carol.includes('HOUSEHOLD'));
  assert.deepEqual(await searchMine('dave', 'marker'), []);
  await assert.rejects(searchMine('../alice', 'marker'));
});

test('a private recipe is found by what goes in it, by the person who made it only', async () => {
  assert.deepEqual(urls(await searchMine('alice', 'rutabaga')), ['/recipes?recipe=r1']);
  assert.deepEqual(urls(await searchMine('bob', 'rutabaga')), ['/recipes?recipe=r2']);
  assert.deepEqual(await searchMine('carol', 'rutabaga'), []);
});

test('leaving a household ends its chores in search at once', async () => {
  assert.ok(kinds(await searchMine('carol', 'marker')).includes('chore'));
  const file = data('chores', 'households.json');
  const before = await fs.readFile(file, 'utf-8');
  await write(file, { households: [{ id: 'home-shared', members: ['alice'], invite: 'x', createdOn: '' }] });
  try {
    assert.ok(!kinds(await searchMine('carol', 'marker')).includes('chore'));
  } finally { await fs.writeFile(file, before); }
});

test('the owner’s wishlist never says what others claimed or gave', async () => {
  await write(data('wishlist', 'lists', 'alice.json'), { lists: [{ id: 'l1', name: 'Birthday', kind: 'mine', items: [{ id: 'i1', title: 'Telescope', addedAt: T }], received: [{ id: 'x', title: 'Teapot', givers: ['SECRET Bob'] }] }] });
  await write(data('wishlist', 'claims', 'alice.json'), { claims: { i1: [{ name: 'SECRET Bob', by: 'bob' }] } });
  const files = JSON.stringify(await searchMine('alice', 'telescope', 20));
  assert.ok(!files.includes('SECRET'));
  assert.deepEqual(await searchMine('alice', 'secret'), []);
  const source = readFileSync(path.join(root, 'lib/search-mine.ts'), 'utf-8');
  assert.ok(!/claimsFile|\.received|givers/.test(source), 'claims are never read');
});

test('words read from handwriting are found even when a letter was misread', async () => {
  const groups = await searchMine('alice', 'thermodynamics');
  assert.deepEqual(urls(groups), ['/notes?notebook=nb&page=p1']);
});

test('a change shows in the next search, and nothing is read again without one', async () => {
  const file = data('quick-notes', 'alice.json');
  assert.deepEqual(await searchMine('alice', 'walrus'), []);
  await write(file, { notes: [{ id: 'new', text: 'Feed the walrus', createdAt: T }, { id: 'qn-alice', text: 'ALICE marker jot', createdAt: T }] });
  assert.deepEqual(urls(await searchMine('alice', 'walrus')), ['/quick-notes#at-new']);
});

test('one damaged file leaves the rest searchable', async () => {
  const file = data('habits', 'alice.json');
  const before = await fs.readFile(file, 'utf-8');
  const said: string[] = [];
  const log = console.error;
  console.error = (...args: unknown[]) => { said.push(args.map(String).join(' ')); };
  try {
    await fs.writeFile(file, '{"habits": [{"name": "SECRET');
    const found = kinds(await searchMine('alice', 'marker'));
    assert.ok(found.includes('journal') && !found.includes('habit'));
    // What someone looked for, and what's in their files, stays out of the logs.
    assert.ok(said.length && !/marker|SECRET/.test(said.join('\n')));
  } finally { console.error = log; await fs.writeFile(file, before); }
});

test('what’s held in memory is kept apart by account, and only for a few accounts', async () => {
  for (const id of ['alice', 'bob', 'carol', 'dave', 'erin', 'frank', 'gina']) await searchMine(id, 'marker');
  assert.ok(heldSearches().length <= 5);
  assert.ok(!heldSearches().some((h) => h.userId === 'alice'));
});

test('private things stay out of the shared index, and the query out of addresses', () => {
  const shared = readFileSync(path.join(root, 'app/api/search/route.ts'), 'utf-8');
  assert.ok(!shared.includes('search-mine'));
  const mine = readFileSync(path.join(root, 'app/api/search/mine/route.ts'), 'utf-8');
  assert.match(mine, /requireWorkoutUserId\(\)/);
  assert.match(mine, /private, no-store/);
  assert.ok(!/export async function GET/.test(mine));
});

test('results are grouped with the best kind first and say how many there were', () => {
  const docs = [...Array.from({ length: 7 }, (_, i) => ({ kind: 'a', title: `Entry ${i}`, url: `/${i}`, body: 'pear', at: `2026-01-0${i + 1}` })), { kind: 'b', title: 'Pear', url: '/pear' }];
  const groups = groupHits(searchDocs(docs, 'pear', 50), 5);
  assert.deepEqual(groups.map((g) => [g.kind, g.hits.length, g.total]), [['b', 1, 1], ['a', 5, 7]]);
  assert.equal(groups[1].hits[0].title, 'Entry 6', 'the latest first');
  assert.ok(!('body' in groups[1].hits[0]));
});

test('an address can point at one thing on a page', () => {
  assert.equal(spotIn(`#${spotId('ab-1')}`), 'ab-1');
  assert.equal(spotIn(`#gear&${spotId('x')}`), 'x');
  assert.equal(spotIn('#gear'), null);
  assert.equal(spotIn('#round/at-x'), null);
  assert.ok(Object.values(MINE_KINDS).every((k) => k.label && k.icon));
});
