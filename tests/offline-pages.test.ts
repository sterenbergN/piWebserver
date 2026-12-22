import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

// The service worker keeping Today, Habits, Chores and the Journal, run with stand-ins for the browser.

const ORIGIN = 'https://site.example';
const PAGES = ['/today', '/habits', '/chores', '/journal'];
const href = (input: string | { url: string }) => new URL(typeof input === 'string' ? input : input.url, ORIGIN).href;

function worker(net: (path: string, init?: { credentials?: string }) => Response | Promise<Response>) {
  const boxes = new Map<string, Map<string, Response>>();
  const box = (name: string) => {
    if (!boxes.has(name)) boxes.set(name, new Map());
    const kept = boxes.get(name)!;
    const cache = {
      match: async (key: string) => kept.get(href(key))?.clone(),
      put: async (key: string, response: Response) => { kept.set(href(key), response); },
      add: async (key: string) => { const r = await fetch(key); if (!r.ok) throw new Error('add'); kept.set(href(key), r); },
      keys: async () => [...kept.keys()].map((url) => ({ url })),
      delete: async (key: { url: string }) => kept.delete(href(key)),
    };
    return cache;
  };
  const asked: { path: string; credentials?: string }[] = [];
  const fetch = async (input: string | { url: string }, init?: { credentials?: string }) => {
    const pathname = new URL(href(input)).pathname;
    asked.push({ path: pathname, credentials: init?.credentials });
    return net(pathname, init);
  };
  const handlers = new Map<string, (event: Record<string, unknown>) => void>();
  const self = { location: new URL(`${ORIGIN}/sw.js`), addEventListener: (name: string, fn: never) => handlers.set(name, fn), registration: {}, clients: {} };
  const caches = { open: async (name: string) => box(name), match: async () => undefined, keys: async () => [...boxes.keys()] };
  vm.runInNewContext(fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf-8'), { self, URL, caches, fetch, Response, Promise, Set, setTimeout: (fn: () => void) => { const t = setTimeout(fn, 20); return t; }, console });
  return {
    asked,
    kept: () => boxes.get('daily-v1') ?? new Map<string, Response>(),
    visit: async (page: string, code: string[]) => { let work: unknown; handlers.get('message')!({ data: { type: 'daily-offline', page, code }, waitUntil: (p: unknown) => { work = p; } }); await work; },
    open: async (page: string) => {
      let answer: Promise<Response> | undefined;
      handlers.get('fetch')!({ request: { method: 'GET', mode: 'navigate', url: ORIGIN + page }, respondWith: (p: Promise<Response>) => { answer = p; }, waitUntil: () => {} });
      return (await answer!).text();
    },
  };
}

/** A site whose pages greet whoever's cookie came along. */
const site = (build: string, missing: string[] = []) => (path: string, init?: { credentials?: string }) => {
  if (path.startsWith('/_next/')) return missing.includes(path) ? new Response('', { status: 404 }) : new Response('code');
  return new Response(`<p>${init?.credentials === 'omit' ? 'Sign in' : 'Hello Ann'} ${path}</p><script src="/_next/static/${build}${path}.js"></script>`);
};

test('one visit keeps all four pages with their code, as nobody’s page', async () => {
  const w = worker(site('a'));
  await w.visit('/habits', ['/_next/static/a/chart.js']);
  const kept = [...w.kept().keys()].map((url) => url.slice(ORIGIN.length));
  for (const page of PAGES) {
    assert.ok(kept.includes(page) && kept.includes(`/_next/static/a${page}.js`), page);
    assert.match(await w.kept().get(ORIGIN + page)!.clone().text(), /Sign in/);
  }
  assert.ok(kept.includes('/_next/static/a/chart.js'));
  // A second visit has nothing to fetch.
  const before = w.asked.length;
  await w.visit('/habits', ['/_next/static/a/chart.js']);
  assert.equal(w.asked.length, before);
});

test('opening a page with a connection gives their own, and never keeps it', async () => {
  let down: false | 'gone' | 'tunnel' | 'hangs' = false;
  const up = site('a');
  const w = worker((path, init) => {
    if (down === 'gone') throw new TypeError('offline');
    if (down === 'tunnel') return new Response('Bad gateway', { status: 502 });
    if (down === 'hangs') return new Promise<Response>(() => {});
    return up(path, init);
  });
  await w.visit('/today', []);
  assert.match(await w.open('/journal'), /Hello Ann/);
  for (const how of ['gone', 'tunnel', 'hangs'] as const) {
    down = how;
    assert.match(await w.open('/journal'), /Sign in \/journal/, how);
  }
});

test('an update that can’t be fetched whole leaves the page that works, and a whole one replaces it', async () => {
  let net = site('a');
  const w = worker((path, init) => net(path, init));
  await w.visit('/today', ['/_next/static/a/late.js']);
  net = site('b', ['/_next/static/b/chores.js', '/_next/static/a/late.js']);
  await w.visit('/today', ['/_next/static/b/late.js']);
  assert.match(await w.kept().get(`${ORIGIN}/chores`)!.clone().text(), /static\/a\/chores/);
  assert.ok(w.kept().has(`${ORIGIN}/_next/static/a/chores.js`));
  assert.match(await w.kept().get(`${ORIGIN}/today`)!.clone().text(), /static\/b\/today/);
  assert.ok(!w.kept().has(`${ORIGIN}/_next/static/a/today.js`));
});

test('with nothing kept, the notice names what works with no connection', async () => {
  const w = worker(() => { throw new TypeError('offline'); });
  for (const page of ['/habits', '/journal/posts', '/tools']) {
    const html = await w.open(page);
    for (const name of [...PAGES, '/workout', '/recipes', '/golf', '/notes', '/reader']) assert.ok(html.includes(`href="${name}"`), `${page}: ${name}`);
  }
});
