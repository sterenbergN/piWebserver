import test from 'node:test';
import { strict as assert } from 'node:assert';
import { applyQuickNoteAction, BECAME_KINDS, normalizeQuickNotes, openNotes, QuickNoteInputError } from './quick-notes';
import { becamePath, choreFrom, dayNamed, dueWords, groceriesFrom, oneLine, TURNS } from './turn-into';

// 2026-12-22 is a Tuesday.
const TUE = '2026-12-22';
const due = (text: string, written = TUE) => dayNamed(text, written)?.due ?? null;
const left = (text: string) => dayNamed(text, TUE)?.text ?? text;

test('a day in a note, counted from when it was written', () => {
  assert.equal(due('call mom tomorrow'), '2026-12-23');
  assert.equal(due('Tonight: take the bins out'), TUE);
  assert.equal(due('the day after tomorrow, water the plants'), '2026-12-24');
  assert.equal(due('dentist Friday'), '2026-12-25');
  assert.equal(due('return the drill by thurs'), '2026-12-24');
  assert.equal(due('mow on Tuesday'), '2026-12-29', 'said on a Tuesday, it’s the next one');
  assert.equal(due('next Friday clean the garage'), '2027-01-01', 'next week’s');
  assert.equal(due('next friday', '2026-12-27'), '2027-01-01', 'from a Sunday');
  assert.equal(due('change the filter in 3 days'), '2026-12-25');
  assert.equal(due('descale it in a week'), '2026-12-29');
});

test('words that only look like a day aren’t one', () => {
  for (const text of ['walk the dog', 'ask about tomorrow’s meeting', "read Friday's email", 'sun cream', 'the cat sat down', 'wedge the door', 'what broke last friday', 'mon-key', 'paint in 12 colours']) {
    assert.equal(due(text), null, text);
  }
});

test('the day comes off either end, and stays in the middle', () => {
  assert.equal(left('call mom tomorrow'), 'call mom');
  assert.equal(left('take the bins out by Friday.'), 'take the bins out');
  assert.equal(left('Tomorrow: fix the tap'), 'fix the tap');
  assert.equal(left('ask if friday still works'), 'ask if friday still works');
  assert.equal(left('tomorrow'), 'tomorrow');
});

const note = (text: string, createdAt = `${TUE}T18:00:00`) => ({ text, createdAt: new Date(createdAt).toISOString() });

test('a chore: named, due and never in the past', () => {
  assert.deepEqual(choreFrom(note('wash the car tomorrow'), TUE), { name: 'Wash the car', due: '2026-12-23', notes: '' });
  assert.equal(choreFrom(note('wash the car'), TUE).due, null);
  // Written last week for "tomorrow": that's gone, so it's due now.
  assert.equal(choreFrom(note('wash the car tomorrow', '2026-12-14T18:00:00'), TUE).due, TUE);
  const weekly = choreFrom(note('bins out every thursday', '2026-12-01T18:00:00'), TUE);
  assert.deepEqual([weekly.name, weekly.due, weekly.repeat, weekly.fromDone], ['Bins out', '2026-12-24', { every: 1, unit: 'week' }, false]);
});

test('a chore from a long or many-line note keeps every word in its notes', () => {
  const lines = choreFrom(note('Fix the fence\nneeds two posts\nby Friday'), TUE);
  assert.deepEqual([lines.name, lines.due, lines.notes], ['Fix the fence', '2026-12-25', 'needs two posts\nby Friday']);
  const long = 'sort out the boxes in the garage and work out which of them can go to the charity shop this month';
  const cut = choreFrom(note(long), TUE);
  assert.ok(cut.name!.length <= 60 && cut.name!.endsWith('…') && !/\s…$/.test(cut.name!));
  assert.equal(cut.notes, long);
});

test('groceries: one a line, without "buy", bullets, headings or repeats', () => {
  assert.deepEqual(groceriesFrom('buy some milk'), ['milk']);
  assert.deepEqual(groceriesFrom('Groceries:\n- 2 lemons\n* eggs\n[ ] bread\neggs'), ['2 lemons', 'eggs', 'bread']);
  assert.deepEqual(groceriesFrom('need to get basil'), ['basil']);
  assert.deepEqual(groceriesFrom('buy'), ['buy']);
  assert.equal(oneLine('a\n b   c', 50), 'a b c');
});

test('every kind has a label and a place on this site', () => {
  assert.deepEqual(TURNS.map((t) => t.kind).sort(), [...BECAME_KINDS].sort());
  for (const kind of BECAME_KINDS) assert.match(becamePath(kind, 'abc'), /^\/[a-z]/);
  assert.equal(dueWords(TUE, TUE), 'today');
  assert.equal(dueWords('2026-12-23', TUE), 'tomorrow');
  assert.equal(dueWords('2026-12-25', TUE), 'Fri, Dec 25');
});

test('a note that became something is checked off with its link, and undo clears both', () => {
  const data = normalizeQuickNotes({ notes: [{ id: 'a', text: 'buy milk', createdAt: '2026-12-22T10:00:00Z' }] });
  const now = new Date('2026-12-22T11:00:00Z');
  const act = (action: Parameters<typeof applyQuickNoteAction>[1]) => applyQuickNoteAction(data, action, now, () => 'x');
  assert.throws(() => act({ type: 'became', id: 'a', became: { kind: 'chore', path: 'https://evil.example' } }), QuickNoteInputError);
  assert.throws(() => act({ type: 'became', id: 'a', became: { kind: 'rocket', path: '/x' } }), QuickNoteInputError);
  assert.equal(openNotes(data).length, 1, 'a refused change leaves the note as it was');
  act({ type: 'became', id: 'a', became: { kind: 'grocery', path: '/recipes?view=list' } });
  assert.equal(openNotes(data).length, 0);
  const stored = normalizeQuickNotes(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(stored.notes[0].became, { kind: 'grocery', path: '/recipes?view=list' });
  act({ type: 'done', ids: ['a'], done: false });
  assert.deepEqual(data.notes[0], { id: 'a', text: 'buy milk', createdAt: '2026-12-22T10:00:00.000Z' });
});
