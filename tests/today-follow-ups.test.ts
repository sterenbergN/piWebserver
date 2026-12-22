import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import { loadAgenda } from '../lib/agenda/load';
import { addDays } from '../lib/habits/dates';
import { openFollowUps, updateTalk } from '../lib/journal/journal';
import { readJournal } from '../lib/journal/store';
import { followUpsCard, FOLLOW_UPS_SHOWN } from '../lib/today-cards';
import { loadSummary } from '../lib/today-summary';
import { data, enterSeededSite, TODAY, ZONE } from './today-seed';

// Read before the test moves to a folder of its own.
const cards = readFileSync('app/today/DayCards.tsx', 'utf-8');
let leave = async () => {};
before(async () => { ({ leave } = await enterSeededSite()); });
after(() => leave());

const followUps = async () => {
  const { parts } = await loadSummary('alice', { view: 'today', today: TODAY, timeZone: ZONE });
  assert.ok(parts.followUps?.ok);
  return followUpsCard(parts.followUps.data.todo);
};

test('three are shown and the rest counted; ticking one brings up the next, and undo puts it back', async () => {
  const start = await followUps();
  assert.equal(start.total, 4);
  assert.deepEqual(start.shown.map((f) => f.text), ['ALICE call the dentist', 'ALICE book flights', 'ALICE reply to the letter']);
  assert.equal(start.shown.length, FOLLOW_UPS_SHOWN);

  // The tick goes by the journal's own action, which answers with what's left.
  const journal = await readJournal('alice');
  const { date, talkId, index } = start.shown[0];
  updateTalk(journal, date, talkId, { followUp: index, done: true }, new Date().toISOString());
  await fs.writeFile(data('journal', 'alice.json'), JSON.stringify(journal));
  const next = await followUps();
  assert.deepEqual(next, followUpsCard(openFollowUps(journal, TODAY)));
  assert.deepEqual([next.total, next.shown[2].text], [3, 'ALICE water the fern']);

  updateTalk(journal, date, talkId, { followUp: index, done: false }, new Date().toISOString());
  await fs.writeFile(data('journal', 'alice.json'), JSON.stringify(journal));
  assert.deepEqual(await followUps(), start);
});

test('they stay out of the agenda, which feeds the calendar and notifications', async () => {
  const agenda = await loadAgenda('alice', { from: addDays(TODAY, -7), to: addDays(TODAY, 30), today: TODAY, timeZone: ZONE, overdue: true });
  assert.ok(agenda.items.length);
  assert.doesNotMatch(JSON.stringify(agenda), /dentist|flights|diary/);
});

test('the card ticks through the journal, with an undo, and opens the day', () => {
  assert.match(cards, /tickFollowUp\(f\.date, f\.talkId, f\.index, done, f\.text\)/);
  assert.match(cards, /label: 'Undo', run: \(\) => mark\(f, false\)/);
  assert.match(cards, /\/journal\?date=\$\{f\.date\}/);
});
