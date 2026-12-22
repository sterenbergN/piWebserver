import { strict as assert } from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AgendaItem } from '@/lib/agenda/agenda';
import { applyPatch, buildTicket } from '@/lib/tickets/tickets';
import { deviceIdOf, isPushEndpoint, readPushAddress } from './address';
import { changeSettings, deviceName, isQuiet, PUSH_KINDS, readSettings } from './kinds';
import { pushKeys, pushSubject } from './keys';
import { badgeCount, choresMessage, dinnerMessage, examsMessage, habitsMessage, pricesMessage, streakMessage } from './messages';
import { forgetRest, readRestUpdate, setRest } from './rest';
import { dueKinds, dueReplies, runReminders } from './schedule';
import { payloadOf, sendToAccount, sendWebPush, type PushMessage, type PushSender } from './send';
import { forgetReminders, releaseThisDevice, rememberThisDevice, thisDeviceId } from './this-device';
import { findFeed, newFeedAddress } from '@/lib/calendar/store';
import { addDevice, deletePushAccount, loadSettings, loadState, MAX_DEVICES, notePriceDrops, removeDeviceEverywhere, saveSettings, seeDevice, settingsFile } from './store';

const CHICAGO = 'America/Chicago';
const at = (iso: string) => new Date(iso);

/** A subscription like a browser's, with real-looking keys. */
function subscription(name: string, host = 'fcm.googleapis.com') {
  const ecdh = crypto.createECDH('prime256v1');
  return { endpoint: `https://${host}/fcm/send/${name}`, keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}

type Sent = { to: string; message: PushMessage; ttl: number };
function fakeSender(status: (endpoint: string) => number = () => 201) {
  const sent: Sent[] = [];
  const send: PushSender = async (to, message, { ttl }) => {
    const answer = status(to.endpoint);
    if (answer === 0) throw new Error('offline');
    if (answer < 300) sent.push({ to: to.endpoint.split('/').at(-1)!, message, ttl });
    return answer;
  };
  return { sent, send };
}

async function inTempDir(run: () => Promise<void>) {
  const before = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'push-'));
  process.chdir(dir);
  try { await run(); } finally { process.chdir(before); await fs.rm(dir, { recursive: true, force: true }); }
}
const write = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const accounts = (...ids: string[]) => write('.data/workouts/users.json', { users: ids.map((id) => ({ id, username: id })) });
/** An exam tomorrow, for the tests that run on 25 November. */
const exam = (id: string, title: string) => write(`.data/study/${id}/plan.json`, { deadlines: [{ id: `${id}-d`, title, dueOn: '2026-11-26', kind: 'exam' }] });
const until = async (done: () => boolean) => { for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10)); };

test('only the browsers’ own push services are taken, exactly as written', () => {
  for (const host of ['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com']) {
    assert.ok(readPushAddress(subscription('x', host)), host);
  }
  for (const url of [
    'http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://user:pw@fcm.googleapis.com/a', 'https://fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.example/a',
    'https://evil.example/fcm.googleapis.com', 'https://push.apple.com.evil.example/a', 'https://evilpush.apple.com/a', 'https://notify.windows.com/a', 'https://127.0.0.1/a', 'https://localhost/a',
    'https://fcm.googleapis.com/a#x', 'https://fcm.googleapis.com\\@evil.example/a', ' https://fcm.googleapis.com/a', `https://fcm.googleapis.com/${'a'.repeat(1100)}`, '', null, 5,
  ]) assert.equal(isPushEndpoint(url), false, String(url));
  const good = subscription('x');
  assert.equal(readPushAddress({ ...good, keys: { ...good.keys, auth: 'short' } }), null);
  assert.equal(readPushAddress({ ...good, keys: { ...good.keys, p256dh: Buffer.alloc(65, 1).toString('base64url') } }), null);
  assert.equal(readPushAddress({ endpoint: good.endpoint }), null);
});

test('settings: few on to begin with, bad values fall back, changes only touch what they name', () => {
  const start = readSettings(null);
  assert.deepEqual(PUSH_KINDS.filter((k) => start.kinds[k].on), ['chores', 'exams', 'replies']);
  const changed = changeSettings(start, { kinds: { chores: { at: '06:15' }, habits: { on: true }, nope: { on: true } }, quiet: { to: '25:99' }, timeZone: 'Asia/Tokyo' });
  assert.deepEqual(changed.kinds.chores, { on: true, at: '06:15' });
  assert.equal(changed.kinds.habits.on, true);
  assert.equal(changed.quiet.to, '07:00');
  assert.equal(changed.timeZone, null, 'the zone isn’t one of the settings a change can carry');
  assert.equal(readSettings({ timeZone: 'Mars/Base' }).timeZone, null);
  assert.ok(isQuiet(23 * 60, start.quiet) && isQuiet(6 * 60, start.quiet) && !isQuiet(7 * 60, start.quiet) && !isQuiet(12 * 60, start.quiet));
  assert.ok(isQuiet(13 * 60, { on: true, from: '12:00', to: '14:00' }) && !isQuiet(15 * 60, { on: true, from: '12:00', to: '14:00' }));
  assert.equal(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X) Version/17 Safari/605', 5), 'iPad');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537 Edg/130'), 'Edge on Windows');
});

test('each person’s times are on their own clock, through daylight saving, and never over an hour late', () => {
  const on = (zone: string) => readSettings({ timeZone: zone });
  // 8:00 in Chicago is 13:00 UTC in summer time and 14:00 after the clocks go back.
  assert.deepEqual(dueKinds(on(CHICAGO), {}, at('2026-10-31T13:00:00Z')), { day: '2026-10-31', kinds: ['chores'] });
  assert.deepEqual(dueKinds(on(CHICAGO), {}, at('2026-11-02T13:00:00Z'))!.kinds, []);
  assert.deepEqual(dueKinds(on(CHICAGO), {}, at('2026-11-02T14:00:00Z')), { day: '2026-11-02', kinds: ['chores'] });
  // The same moment is another day in Tokyo.
  assert.deepEqual(dueKinds(on('Asia/Tokyo'), {}, at('2026-11-01T23:05:00Z')), { day: '2026-11-02', kinds: ['chores'] });
  assert.deepEqual(dueKinds(on(CHICAGO), {}, at('2026-11-02T14:59:00Z'))!.kinds, ['chores']);
  assert.deepEqual(dueKinds(on(CHICAGO), {}, at('2026-11-02T15:00:00Z'))!.kinds, ['exams'], 'an hour late is too late; the next one is on time');
  assert.deepEqual(dueKinds(on(CHICAGO), { chores: '2026-11-02' }, at('2026-11-02T14:10:00Z'))!.kinds, []);
  assert.deepEqual(dueKinds(on(CHICAGO), { chores: '2026-11-03' }, at('2026-11-02T14:10:00Z'))!.kinds, [], 'flying west doesn’t bring it again');
  assert.equal(dueKinds(readSettings({}), {}, at('2026-11-02T14:00:00Z')), null, 'nothing until the zone is known');
  const early = changeSettings(on(CHICAGO), { kinds: { chores: { at: '05:00' } } });
  assert.deepEqual(dueKinds(early, {}, at('2026-11-02T11:00:00Z'))!.kinds, [], 'quiet hours win');
  // 2:30 doesn't exist the night the clocks go forward: it comes at 3:00, once.
  const night = changeSettings(on(CHICAGO), { kinds: { chores: { at: '02:30' } }, quiet: { on: false } });
  assert.deepEqual(dueKinds(night, {}, at('2026-03-08T08:00:00Z'))!.kinds, ['chores']);
});

test('ticket news waits out the quiet hours, and old news isn’t announced', () => {
  const settings = readSettings({ timeZone: CHICAGO });
  const news = (iso: string) => [{ userId: 'me', at: iso }];
  assert.equal(dueReplies(news('2026-11-24T18:00:00.000Z'), settings, '', at('2026-11-24T18:01:00Z')).length, 1);
  assert.equal(dueReplies(news('2026-11-24T18:00:00.000Z'), settings, '2026-11-24T18:00:00.000Z', at('2026-11-24T18:02:00Z')).length, 0);
  assert.equal(dueReplies(news('2026-11-24T18:00:00.000Z'), settings, '', at('2026-11-24T19:30:00Z')).length, 0, 'over an hour ago');
  const overnight = news('2026-11-24T08:00:00.000Z'); // 2 in the morning
  assert.equal(dueReplies(overnight, settings, '', at('2026-11-24T08:01:00Z')).length, 0);
  assert.equal(dueReplies(overnight, settings, '', at('2026-11-24T13:01:00Z')).length, 1);
});

const item = (over: Partial<AgendaItem>): AgendaItem => ({ id: 'x', kind: 'chore', title: 'Vacuum', day: '2026-11-25', allDay: true, href: '/chores', done: false, ...over });

test('messages say what’s open, stay discreet, and are nothing when there’s nothing', () => {
  const today = '2026-11-25';
  const chores = [item({}), item({ title: 'Bins', day: '2026-11-23' }), item({ title: 'Mop', done: true }), item({ title: 'Dust', day: '2026-11-26' })];
  assert.deepEqual([choresMessage(chores, today)!.title, choresMessage(chores, today)!.body], ['2 chores for today', 'Vacuum, Bins (2 days late)']);
  assert.equal(choresMessage([item({ done: true })], today), null);
  const exams = [item({ kind: 'exam', title: 'Pharm', day: '2026-11-26' }), item({ kind: 'deadline', title: 'Essay', day: '2026-11-28' }), item({ kind: 'exam', title: 'Later', day: '2026-11-27' })];
  assert.equal(examsMessage(exams, today)!.body, 'Pharm tomorrow, Essay in 3 days');
  assert.equal(examsMessage([exams[2]], today), null);
  assert.equal(dinnerMessage([item({ kind: 'meal', title: 'Stew', done: true })], today), null);
  const habits = habitsMessage([item({ kind: 'habit', title: 'Take my tablets' }), item({ kind: 'habit', title: 'Read', done: true })], today)!;
  assert.equal(habits.title, '1 habit left today');
  assert.ok(!JSON.stringify(habits).includes('tablets'), 'habits are counted, never named');
  assert.equal(streakMessage({ current: 4, doneToday: true }, true), null);
  assert.equal(streakMessage({ current: 0, doneToday: false }, true), null);
  assert.equal(streakMessage({ current: 4, doneToday: false }, false), null);
  assert.equal(streakMessage({ current: 4, doneToday: false }, true)!.title, 'Keep your 4-day streak');
  assert.equal(pricesMessage([{ title: 'Lamp', from: 40, to: 30, currency: 'USD', at: '' }])!.body, 'Lamp: $40.00 → $30.00');
  assert.equal(badgeCount([...chores, item({ kind: 'meal', title: 'Stew' }), item({ kind: 'exam' })], today), 2);
  assert.ok(payloadOf({ title: 'x'.repeat(5000), body: 'ü'.repeat(5000), url: '/', tag: 't' }).length < 600);
});

test('keys are made once, and messages come from the site, never a person', () => inTempDir(async () => {
  const [a, b] = await Promise.all([pushKeys(), pushKeys()]);
  assert.deepEqual(a, b);
  assert.deepEqual(await pushKeys(), a);
  if (process.platform !== 'win32') assert.equal((await fs.stat('.data/push/keys.json')).mode & 0o777, 0o600);
  assert.equal(pushSubject('https://home.example/x'), 'https://home.example');
  for (const other of [undefined, '', 'mailto:someone@example.com', 'http://home.example']) assert.equal(pushSubject(other ?? ''), 'https://noahstuf.com');
}));

// The first to ask made the file and then filled it, so another could find it empty and put its own keys
// over it. It happened about 1 time in 17; a slow disk makes it every time.
test('however many ask for the keys at once, they all get the same ones', (t) => inTempDir(async () => {
  const write = fs.writeFile;
  t.mock.method(fs, 'writeFile', async (file: string, data: string, options?: object) => {
    await write(file, '', options);
    await new Promise((r) => setTimeout(r, 20));
    await write(file, data);
  });
  const all = await Promise.all(Array.from({ length: 6 }, async (_, i) => { await new Promise((r) => setTimeout(r, i * 4)); return pushKeys(); }));
  assert.equal(new Set(all.map((k) => k.publicKey)).size, 1);
  assert.deepEqual(await pushKeys(), all[0]);
  assert.deepEqual(await fs.readdir('.data/push'), ['keys.json'], 'nothing left beside it');
}));

test('devices: a limit, one account at a time, a renewed address, and really gone when removed', () => inTempDir(async () => {
  const phone = subscription('phone');
  const id = (await addDevice('me', phone, '  My\nphone ')).id;
  assert.equal(id, deviceIdOf(phone.endpoint));
  await addDevice('me', phone, 'My phone');
  assert.equal((await loadState('me')).devices.length, 1);
  // Someone else turns it on: it's theirs now.
  await addDevice('you', phone, 'Phone');
  assert.equal((await loadState('me')).devices.length, 0);
  assert.equal(await seeDevice('me', phone, id), null);

  // The browser renewed its address: the cookie says which device it was.
  const renewed = subscription('phone-2');
  const seen = await seeDevice('you', renewed, id);
  assert.equal(seen!.id, deviceIdOf(renewed.endpoint));
  assert.deepEqual((await loadState('you')).devices.map((d) => d.endpoint), [renewed.endpoint]);
  assert.equal(await seeDevice('you', subscription('stranger'), undefined), null);

  // Signed out.
  await fs.writeFile('.data/push/users/broken.json', '{');
  await removeDeviceEverywhere(seen!.id);
  assert.equal((await loadState('you')).devices.length, 0);

  for (let i = 0; i < MAX_DEVICES; i++) await addDevice('me', subscription(`d${i}`), 'D');
  await assert.rejects(() => addDevice('me', subscription('one-more'), 'D'), /devices already/);
  await assert.rejects(() => addDevice('me', { endpoint: 'https://evil.example/x', keys: phone.keys }, 'D'));
  await assert.rejects(() => loadState('../you'));
  await deletePushAccount('me');
  assert.equal((await loadState('me')).devices.length, 0);
}));

test('a device the push service has dropped is forgotten; a passing failure isn’t', () => inTempDir(async () => {
  for (const name of ['ok', 'gone', 'busy', 'offline']) await addDevice('me', subscription(name), name);
  const { send } = fakeSender((e) => (e.endsWith('gone') ? 410 : e.endsWith('busy') ? 503 : e.endsWith('offline') ? 0 : 201));
  const result = await sendToAccount('me', { title: 'a', body: 'b', url: '/', tag: 't' }, { ttl: 60 }, send);
  assert.deepEqual(result, { sent: 1, gone: 1, failed: 2 });
  assert.deepEqual((await loadState('me')).devices.map((d) => d.name).sort(), ['busy', 'offline', 'ok']);
}));

test('a round of reminders: once a day, each to their own phones, whatever else is broken', () => inTempDir(async () => {
  await accounts('me', 'you', 'broken');
  for (const id of ['me', 'you', 'broken', 'deleted']) {
    await exam(id, `${id} exam`);
    await addDevice(id, subscription(`${id}-phone`), 'Phone');
    await saveSettings(id, null, id === 'you' ? 'America/New_York' : CHICAGO);
  }
  await fs.writeFile(settingsFile('broken'), '{ nope');
  const { sent, send } = fakeSender();
  // 9:00 in New York.
  await runReminders({ now: at('2026-11-25T14:00:00Z'), send });
  assert.deepEqual(sent.map((s) => [s.to, s.message.title]), [['you-phone', 'you exam: tomorrow']]);
  // 9:20 in Chicago (and too late, or done, everywhere else). A restart in between changes nothing: it's all on disk.
  await runReminders({ now: at('2026-11-25T15:20:00Z'), send });
  await runReminders({ now: at('2026-11-25T15:21:00Z'), send });
  assert.deepEqual(sent.map((s) => s.to), ['you-phone', 'me-phone']);
  assert.ok(sent.every((s) => s.ttl <= 3600));
  // Off all morning: nothing old comes out.
  await runReminders({ now: at('2026-11-25T21:00:00Z'), send });
  assert.equal(sent.length, 2);
}));

test('no internet: tried again until it’s an hour late, then let go', () => inTempDir(async () => {
  await accounts('me');
  await exam('me', 'Pharm');
  await addDevice('me', subscription('phone'), 'Phone');
  await saveSettings('me', null, CHICAGO);
  let online = false;
  const { sent, send } = fakeSender(() => (online ? 201 : 0));
  await runReminders({ now: at('2026-11-25T15:00:00Z'), send });
  assert.equal((await loadState('me')).sent.exams, undefined);
  online = true;
  await runReminders({ now: at('2026-11-25T15:01:00Z'), send });
  await runReminders({ now: at('2026-11-25T15:02:00Z'), send });
  assert.equal(sent.length, 1);
}));

test('price drops are kept only for those who asked, and go out once, together', () => inTempDir(async () => {
  await accounts('me', 'you');
  for (const id of ['me', 'you']) { await addDevice(id, subscription(`${id}-phone`), 'Phone'); await saveSettings(id, null, CHICAGO); }
  await saveSettings('me', { kinds: { prices: { on: true } } });
  const now = at('2026-11-25T10:00:00Z');
  for (const id of ['me', 'you']) await notePriceDrops(id, [{ title: 'Lamp', from: 40, to: 30, currency: 'USD' }, { title: 'Rug', from: 90, to: 70, currency: 'USD' }], now);
  assert.equal((await loadState('you')).drops.length, 0);
  const { sent, send } = fakeSender();
  await runReminders({ now: at('2026-11-25T18:00:00Z'), send });
  await runReminders({ now: at('2026-11-26T18:00:00Z'), send });
  assert.deepEqual(sent.map((s) => [s.to, s.message.title]), [['me-phone', '2 price drops on your wishlist']]);
}));

test('a reply to a ticket is announced to the person who sent it, without its words', () => inTempDir(async () => {
  await accounts('me', 'you');
  await addDevice('me', subscription('me-phone'), 'Phone', at('2026-11-25T10:00:00Z'));
  await addDevice('you', subscription('you-phone'), 'Phone', at('2026-11-25T10:00:00Z'));
  const ticket = buildTicket({ kind: 'bug', message: 'It broke' }, { userId: 'me', username: 'me' }, { id: 'ticket-one-ticket-one', now: at('2026-11-24T18:00:00Z') });
  applyPatch(ticket, { reply: 'SECRET answer' }, at('2026-11-25T18:00:00Z'));
  await write('.data/tickets/tickets.json', { tickets: [ticket] });
  const { sent, send } = fakeSender();
  await runReminders({ now: at('2026-11-25T18:01:00Z'), send });
  await runReminders({ now: at('2026-11-25T18:02:00Z'), send });
  assert.deepEqual(sent.map((s) => s.to), ['me-phone']);
  assert.ok(!JSON.stringify(sent).includes('SECRET'));
}));

test('rest timer: sent when it ends off screen, not when it’s called off, on screen, or from an old request', () => inTempDir(async () => {
  await addDevice('me', subscription('phone'), 'Phone');
  const laptop = (await addDevice('me', subscription('laptop'), 'Laptop')).id;
  const { sent, send } = fakeSender();
  const rest = (seq: number, over: object = {}) => setRest('me', { page: 'p1', seq, ...over }, laptop, send);
  const settle = () => new Promise((r) => setTimeout(r, 120));

  rest(1, { inMs: 5 });
  await settle();
  assert.equal(sent.length, 0, 'not turned on');
  await saveSettings('me', { kinds: { rest: { on: true } } });

  rest(2, { inMs: 5, visible: true });
  await settle();
  rest(3, { inMs: 40 });
  rest(4); // skipped
  rest(3, { inMs: 5 }); // turned up late
  await settle();
  assert.equal(sent.length, 0);

  rest(5, { inMs: 40 });
  setRest('me', { page: 'old-page', seq: 99 }, laptop, send); // a page that's gone can't call it off
  await until(() => sent.length > 0);
  assert.deepEqual(sent.map((s) => [s.to, s.message.tag]), [['laptop', 'rest']], 'only the device they’re training with');
  rest(6, { inMs: 30 });
  forgetRest('me');
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(readRestUpdate({ page: 'x', seq: 1, inMs: 99 * 60_000 })!.inMs, undefined);
  assert.equal(readRestUpdate({ page: '../x', seq: 1 }), null);
  assert.equal((await loadSettings('me')).kinds.rest.on, true);
}));

test('what goes to the push service is encrypted, signed, and never follows a redirect', () => inTempDir(async () => {
  const real = globalThis.fetch;
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/' } }); }) as typeof fetch;
  try {
    const to = subscription('phone');
    assert.equal(await sendWebPush(to, { title: 'Bins today', body: '', url: '/chores', tag: 'chores' }, { ttl: 60, urgent: true }), 302);
    await assert.rejects(() => sendWebPush({ ...to, endpoint: 'https://evil.example/a' }, { title: '', body: '', url: '/', tag: '' }, { ttl: 60 }));
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    const headers = init.headers as Record<string, string>;
    assert.equal(url, to.endpoint);
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal);
    assert.equal(headers.TTL, '60');
    assert.equal(headers.Urgency, 'high');
    assert.ok(!Buffer.from(init.body as Uint8Array).toString('latin1').includes('Bins'));
    const claims = JSON.parse(Buffer.from(/t=[\w-]+\.([\w-]+)\./.exec(headers.Authorization)![1], 'base64url').toString());
    assert.match(claims.sub, /^https:/);
    assert.equal(claims.aud, 'https://fcm.googleapis.com');
  } finally {
    globalThis.fetch = real;
  }
}));

test('signing out, someone else signing in, and deleting an account all stop a device', () => inTempDir(async () => {
  const kept = new Map<string, string>();
  const jar = { get: (name: string) => (kept.has(name) ? { name, value: kept.get(name)! } : undefined), set: (name: string, value: string) => { kept.set(name, value); }, delete: (name: string) => { kept.delete(name); } } as unknown as Parameters<typeof releaseThisDevice>[0];
  const turnOnAs = async (userId: string) => rememberThisDevice(jar, (await addDevice(userId, subscription('phone'), 'Phone')).id);
  const count = async (userId: string) => (await loadState(userId)).devices.length;

  await turnOnAs('me');
  await addDevice('me', subscription('laptop'), 'Laptop');
  await releaseThisDevice(jar, 'me');
  assert.equal(await count('me'), 2, 'signing in again as the same person changes nothing');
  await releaseThisDevice(jar, 'you');
  assert.deepEqual((await loadState('me')).devices.map((d) => d.name), ['Laptop']);
  await turnOnAs('you');
  await releaseThisDevice(jar);
  assert.equal(await count('you'), 0);
  assert.equal(thisDeviceId(jar), undefined);

  const { token } = await newFeedAddress('me');
  await saveSettings('me', null, CHICAGO);
  await forgetReminders('me');
  assert.equal(await count('me'), 0);
  assert.equal(await findFeed(token!), null);
  assert.equal((await loadSettings('me')).timeZone, null);
  await forgetReminders('never-had-any');
}));
