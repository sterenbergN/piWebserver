import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

// The service worker's side of notifications, run with stand-ins for the browser.

const ORIGIN = 'https://site.example';
type Handler = (event: Record<string, unknown>) => void;
type Client = { url: string; visibilityState: string; focus: () => Promise<Client>; navigate: (url: string) => Promise<Client | null> };

function worker(clients: Client[] = []) {
  const handlers = new Map<string, Handler>();
  const shown: { title: string; options: { data: { url: string }; tag: string } }[] = [];
  const opened: string[] = [];
  const badges: (number | null)[] = [];
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (name: string, fn: Handler) => handlers.set(name, fn),
    registration: { showNotification: async (title: string, options: never) => { shown.push({ title, options }); } },
    navigator: { setAppBadge: async (n: number) => { badges.push(n); }, clearAppBadge: async () => { badges.push(null); } },
    clients: { matchAll: async () => clients, openWindow: async (url: string) => { opened.push(url); } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf-8'), { self, URL, caches: {}, fetch: () => {}, console, Promise });
  const fire = async (name: string, event: Record<string, unknown>) => {
    let work: unknown;
    handlers.get(name)!({ ...event, waitUntil: (p: unknown) => { work = p; } });
    await work;
  };
  return {
    shown, opened, badges,
    push: (data: unknown) => fire('push', { data: { json: () => { if (data === undefined) throw new Error('not JSON'); return data; } } }),
    tap: (url: unknown) => fire('notificationclick', { notification: { close() {}, data: { url } } }),
  };
}

function page(url: string, visibilityState = 'hidden') {
  const did: string[] = [];
  const client: Client = { url, visibilityState, focus: async () => { did.push('focus'); return client; }, navigate: async (to) => { did.push(to); return client; } };
  return { client, did };
}

test('a push always shows something, and sets the number on the icon only when it has one', async () => {
  const w = worker();
  await w.push({ title: 'Chores', body: 'Bins', url: '/chores', tag: 'chores', badge: 3 });
  await w.push({ title: 'Rest’s up', tag: 'rest', url: '/workout/active' });
  await w.push({ title: 'Done', badge: 0 });
  await w.push(undefined);
  assert.equal(w.shown.length, 4);
  assert.equal(w.shown[0].options.tag, 'chores');
  assert.equal(w.shown[0].options.data.url, '/chores');
  assert.deepEqual(w.badges, [3, null]);
});

test('a tap opens only this site’s pages', async () => {
  for (const [address, goes] of [['/chores', '/chores'], ['https://evil.example/x', '/today'], ['//evil.example', '/today'], ['javascript:alert(1)', '/today'], [undefined, '/undefined']] as const) {
    const w = worker();
    await w.tap(address);
    if (address !== undefined) assert.deepEqual(w.opened, [`${ORIGIN}${goes}`], String(address));
    else assert.ok(w.opened[0].startsWith(ORIGIN));
  }
});

test('a tap uses the window that’s open, and leaves one already there as it is', async () => {
  const there = page(`${ORIGIN}/workout/active`);
  const other = page(`${ORIGIN}/recipes`, 'visible');
  const w = worker([other.client, there.client]);
  await w.tap('/workout/active');
  assert.deepEqual(there.did, ['focus']);
  assert.deepEqual(other.did, []);
  await w.tap('/chores');
  assert.deepEqual(other.did, ['focus', `${ORIGIN}/chores`]);
  assert.deepEqual(w.opened, []);
});
