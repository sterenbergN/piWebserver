import assert from 'node:assert/strict';
import test from 'node:test';

// The page's side of the queue (components/offline/outbox.ts), with stand-ins for the browser.

const map = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => map.get(k) ?? null,
  setItem: (k: string, v: string) => { map.set(k, v); },
  removeItem: (k: string) => { map.delete(k); },
  key: (i: number) => [...map.keys()][i] ?? null,
  get length() { return map.size; },
};
const window = new EventTarget();
const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const net = { up: true, tries: 0, signedIn: 'ann' as string | null, sent: [] as { method?: string; keepalive?: boolean; body: Record<string, any> }[] };
const fetch = async (_url: string, init: RequestInit = {}) => {
  net.tries++;
  if (!net.up) throw new TypeError('offline');
  if (!net.signedIn) return Response.json({ success: false }, { status: 401 });
  if (!init.body) return Response.json({ success: true, account: net.signedIn, data: { habits: [], log: {} } });
  const body = JSON.parse(String(init.body));
  if (body.account !== net.signedIn) return Response.json({ success: false }, { status: 401 });
  net.sent.push({ method: init.method, keepalive: init.keepalive, body });
  return Response.json({ success: true, data: { habits: [], log: {} }, summary: null });
};
for (const [name, value] of Object.entries({ localStorage, window, document, fetch, navigator: {} })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  assert.fail(`never happened: ${what}`);
};
const waiting = () => [...map.keys()].filter((k) => k.startsWith('offline:out:')).length;
const tick = { lane: 'habits' as const, day: '2026-12-20', body: { action: { type: 'log', habitId: 'h', date: '2026-12-20', value: 1 } } };

test('the queue on a page: kept with no signal, sent when it’s back, asked about before signing out', async () => {
  const o = await import('@/components/offline/outbox');
  const { nextWrite } = await import('@/lib/journal/device');

  assert.ok(await o.load('/api/habits'));
  assert.equal(o.account(), 'ann');

  // With no signal it stays, and says so to whoever asks.
  net.up = false;
  o.add(tick);
  await o.flush();
  assert.equal(waiting(), 1);
  // Several asking at once is one more try, not each starting the next for ever.
  net.tries = 0;
  await Promise.all([o.flush(), o.flush(true), o.flush(), o.flush(true)]);
  assert.ok(net.tries <= 3, `${net.tries} tries`);
  assert.equal(await o.load('/api/habits'), null);

  // Back: it goes by itself, as of the day it was made.
  let told = 0;
  const off = o.onLane('habits', () => { told++; });
  net.up = true;
  window.dispatchEvent(new Event('online'));
  await until('sent once online', () => waiting() === 0);
  off();
  assert.ok(told > 0);
  assert.deepEqual([net.sent.length, net.sent[0].body.madeOn, net.sent[0].body.account], [1, '2026-12-20', 'ann']);

  // Writing waits for a pause, but goes at once when the page is put away.
  const write = (text: string) => o.rewrite('entry:2026-12-20', (before) => nextWrite(before, '2026-12-20', { text }, '', '2026-12-20', Date.now() + 3_000));
  write('Dear');
  write('Dear diary');
  await o.flush();
  assert.equal(net.sent.length, 1);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  await until('sent on leaving', () => waiting() === 0);
  assert.deepEqual([net.sent[1].method, net.sent[1].keepalive, net.sent[1].body.text], ['PUT', true, 'Dear diary']);
  document.visibilityState = 'visible';

  // Signing out: nothing waiting, nothing asked. Something waiting: they decide, and it stays if they stay.
  const asked: string[] = [];
  const ask = (answer: boolean) => async (q: { title: string }) => { asked.push(q.title); return answer; };
  assert.equal(await o.readyToLeave(ask(false)), true);
  assert.deepEqual(asked, []);
  net.up = false;
  o.add(tick);
  write('Private');
  assert.equal(await o.readyToLeave(ask(false)), false);
  assert.deepEqual(asked, ['2 changes haven’t been sent']);
  assert.equal(waiting(), 2);

  // The sign-in ran out: the queue waits for them, and what was kept to look at goes.
  net.up = true;
  net.signedIn = null;
  assert.equal(await o.load('/api/habits'), 'signed-out');
  assert.equal(waiting(), 2);
  assert.ok(![...map.keys()].some((k) => k.startsWith('offline:known:')));
  assert.equal(o.known('habits'), null);

  // Someone else signs in: still kept, still not sent or shown.
  net.signedIn = 'sam';
  await o.load('/api/habits');
  await o.flush();
  assert.deepEqual([net.sent.length, waiting(), o.changesHere().length], [2, 2, 0]);

  net.signedIn = 'ann';
  net.up = true;
  await o.load('/api/habits');
  await until('the rest sent', () => net.sent.length >= 3);
  o.forgetAccount();
  assert.deepEqual([...map.keys()].filter((k) => k.startsWith('offline:') && !k.startsWith('offline:lease')), []);
  await o.flush();
});
