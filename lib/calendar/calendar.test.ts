import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AgendaItem } from '@/lib/agenda/agenda';
import { localMoment, momentOf } from '@/lib/agenda/zone';
import { parseIcal } from '@/lib/study/ical';
import { readChoices } from './choices';
import { buildFeed, toEvents } from './feed';
import { foldLine, writeCalendar } from './ics';
import { chooseFeedParts, deleteFeed, findFeed, newFeedAddress, readFeed, turnFeedOff } from './store';

const NOW = new Date('2026-11-25T18:00:00Z');
const item = (over: Partial<AgendaItem>): AgendaItem => ({ id: 'chore:a:2026-11-25', kind: 'chore', title: 'Vacuum', day: '2026-11-25', allDay: true, href: '/chores', done: false, ...over });
const where = { userId: 'me', today: '2026-11-25', timeZone: 'America/Chicago', origin: 'https://site.example' };

async function inTempDir(run: (dir: string) => Promise<void>) {
  const before = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'calendar-'));
  process.chdir(dir);
  try { await run(dir); } finally { process.chdir(before); await fs.rm(dir, { recursive: true, force: true }); }
}

test('a calendar reads back as it went in: awkward characters, long lines, all-day and timed', () => {
  const title = 'Pharm; final, part 2 \\ «é» 🧪 '.repeat(6).trim();
  const text = writeCalendar({ name: 'My days', now: NOW, events: [
    { uid: 'one@x', title, day: '2026-11-30', description: 'First line\nSecond, line' },
    { uid: 'two@x', title: 'Practical', day: '2026-12-01', start: momentOf('2026-12-01', 9 * 60 + 30, 'America/Chicago') },
  ] });
  const lines = text.split('\r\n');
  assert.equal(lines.at(-1), '');
  assert.ok(!text.replaceAll('\r\n', '').includes('\n'), 'every line ends the way the format says');
  for (const line of lines) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(!text.includes('\uFFFD'));
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20261130') && lines.includes('DTEND;VALUE=DATE:20261201'));
  assert.ok(lines.includes('DTSTART:20261201T153000Z') && lines.includes('DTSTAMP:20261125T180000Z'));
  const back = parseIcal(text, 'America/Chicago');
  assert.equal(back.length, 2);
  assert.equal(back.find((e) => e.uid === 'one@x')!.title, title);
  assert.equal(back.find((e) => e.uid === 'one@x')!.on, '2026-11-30');
  assert.equal(back.find((e) => e.uid === 'two@x')!.on, '2026-12-01');
});

test('a title can’t add lines of its own', () => {
  const text = writeCalendar({ name: 'x', now: NOW, events: [{ uid: 'a', title: 'Bins\r\nEND:VEVENT\r\nBEGIN:VEVENT', day: '2026-11-30' }] });
  assert.equal(text.match(/^BEGIN:VEVENT/gm)!.length, 1);
  assert.equal(foldLine('a'.repeat(75)), 'a'.repeat(75));
});

test('a clock time is the same on the wall either side of a clock change', () => {
  for (const day of ['2026-03-07', '2026-03-08', '2026-03-09', '2026-10-31', '2026-11-01', '2026-11-02']) {
    for (const zone of ['America/Chicago', 'Australia/Sydney', 'Asia/Kolkata', 'UTC']) {
      assert.deepEqual(localMoment(momentOf(day, 9 * 60, zone), zone), { day, minutes: 540 }, `${day} ${zone}`);
    }
  }
});

test('events keep their ids, two people’s never clash, and gift ideas and past ticks are handled', () => {
  const items = [
    item({}), item({ id: 'chore-done:1', title: 'Bins', day: '2026-11-20', done: true, who: 'Sam' }),
    item({ id: 'wishlist:z', kind: 'wishlist', title: 'Surprise for Sam', private: true }),
    item({ id: 'exam:1', kind: 'exam', title: 'Pharm', day: '2026-11-01', done: true, href: '/study/plan' }),
    item({ id: 'habit:a:2026-11-25', kind: 'habit', title: 'Read' }), item({ id: 'habit:b:2026-11-25', kind: 'habit', title: 'Walk' }),
    item({ id: 'habit:a:2026-11-24', kind: 'habit', title: 'Read', day: '2026-11-24' }),
    item({ id: 'habit:a:2027-02-24', kind: 'habit', title: 'Read', day: '2027-02-24' }),
  ];
  const events = toEvents(items, where);
  assert.deepEqual(events.map((e) => e.title).sort(), ['✅ Read, Walk', '✓ Bins (Sam)', '📝 Pharm', '🧹 Vacuum'].sort());
  assert.deepEqual(toEvents(items, where).map((e) => e.uid), events.map((e) => e.uid));
  assert.equal(new Set(events.map((e) => e.uid)).size, events.length);
  const theirs = new Set(toEvents(items, { ...where, userId: 'you' }).map((e) => e.uid));
  assert.ok(events.every((e) => !theirs.has(e.uid)));
  assert.equal(events[0].url, 'https://site.example/study/plan');
});

test('an address finds only its own account, and stops when replaced, turned off or deleted', () => inTempDir(async () => {
  const mine = (await newFeedAddress('me')).token!;
  const yours = (await newFeedAddress('you')).token!;
  assert.ok(mine.length >= 43 && mine !== yours);
  assert.equal((await findFeed(mine))!.userId, 'me');
  assert.equal((await findFeed(yours))!.userId, 'you');
  for (const wrong of ['', 'x', `${mine}x`, mine.slice(0, -1), '../you', 'A'.repeat(43)]) assert.equal(await findFeed(wrong), null);

  // Choosing what's in it leaves the address alone; another account's damaged file is no obstacle.
  assert.equal((await chooseFeedParts('me', { habits: true, meals: false, junk: 1 })).token, mine);
  assert.deepEqual((await readFeed('me')).include, { chores: true, meals: false, exams: true, wishlist: true, habits: true });
  await fs.writeFile('.data/calendar/broken.json', '{');
  const second = (await newFeedAddress('me')).token!;
  assert.equal(await findFeed(mine), null);
  assert.equal((await findFeed(second))!.userId, 'me');
  await turnFeedOff('me');
  assert.equal(await findFeed(second), null);
  assert.equal((await readFeed('me')).include.habits, true, 'the choices are kept for next time');
  await deleteFeed('you');
  assert.equal(await findFeed(yours), null);
  assert.deepEqual(readChoices('nonsense'), { chores: true, meals: true, exams: true, wishlist: true, habits: false });
}));

test('a feed holds one account’s days, inside the window, and says nothing rather than something with gaps', () => inTempDir(async () => {
  const plan = (name: string) => JSON.stringify({ deadlines: [
    { id: `${name}1`, title: `${name} exam`, dueOn: '2026-12-10', kind: 'exam' }, { id: `${name}2`, title: `${name} far`, dueOn: '2027-09-01', kind: 'exam' }, { id: `${name}3`, title: `${name} old`, dueOn: '2026-09-01', kind: 'exam' },
  ] });
  for (const id of ['me', 'you']) {
    await fs.mkdir(`.data/study/${id}`, { recursive: true });
    await fs.writeFile(`.data/study/${id}/plan.json`, plan(id));
  }
  const options = { include: readChoices({}), timeZone: 'America/Chicago', origin: 'https://site.example', now: NOW };
  const text = (await buildFeed('me', options))!;
  const titles = parseIcal(text, 'America/Chicago').map((e) => e.title);
  assert.equal(titles.length, 1, titles.join());
  assert.ok(titles[0].includes('me exam') && !text.includes('you'));
  assert.equal(parseIcal((await buildFeed('me', { ...options, include: readChoices({ exams: false }) }))!).length, 0);
  await fs.writeFile('.data/study/me/plan.json', '{ broken');
  assert.equal(await buildFeed('me', options), null);
}));
