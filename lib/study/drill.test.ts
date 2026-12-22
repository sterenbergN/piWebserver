import test from 'node:test';
import assert from 'node:assert/strict';
import { addCards, editCard, initDrillQueue, newDeck, type CardDeck, type DrillGrade } from './cards';
import { drillCounts, dueFirst, markCard, saveMarks, unmarkCard, type CardDrill } from './drill';
import { emptyPlan } from './plan';
import { emptyPractice, normalizePractice } from './practice';
import { emptyProgress, emptyTests } from './study';
import { STUDY_XP, studyXp } from './xp';

const TODAY = '2026-12-01';
const deckOf = (n: number): CardDeck => {
  const deck = newDeck({ title: 'Heart' }, 'd1', '2026-11-01T00:00:00Z');
  addCards(deck, Array.from({ length: n }, (_, i) => ({ kind: 'basic' as const, front: `Question ${i}?`, back: `Answer ${i}`, topic: 'Heart' })));
  return deck;
};
const xpOf = (data = emptyPractice()) => studyXp(emptyTests(), emptyProgress(), emptyPlan(), data);

test('right answers widen the gap, day by day, and a miss starts it over', () => {
  let drill: CardDrill | undefined;
  const days: string[] = [];
  let on = TODAY;
  for (let i = 0; i < 6; i++) {
    drill = markCard(drill, `m${i}`, 'good', on);
    days.push(drill.dueOn);
    on = drill.dueOn;
  }
  // 1, 3, 7, 14, 30 days, then every 30.
  assert.deepEqual(days, ['2026-12-02', '2026-12-05', '2026-12-12', '2026-12-26', '2027-01-25', '2027-02-24']);
  assert.equal(markCard(drill, 'x', 'hard', on).box, 4, 'hard stays where it is');
  assert.deepEqual([markCard(drill, 'x', 'again', '2027-02-24').box, markCard(drill, 'x', 'again', '2027-02-24').dueOn], [0, '2027-02-25']);
  assert.equal(markCard(undefined, 'x', 'easy', TODAY).dueOn, '2026-12-04', 'easy skips ahead one');
});

test('a second go the same day doesn’t push a card out, and “again” that day still counts', () => {
  const once = markCard(undefined, 'a', 'good', TODAY);
  assert.equal(markCard(once, 'b', 'good', TODAY).dueOn, once.dueOn);
  const known = { ...markCard(undefined, 'a', 'good', '2026-11-20'), box: 3 };
  const missed = markCard(markCard(known, 'b', 'again', TODAY), 'c', 'good', TODAY);
  assert.deepEqual([missed.box, missed.dueOn, missed.grade], [0, '2026-12-02', 'good']);
});

test('undoing a mis-tap puts the card back as it was', () => {
  const known = { ...markCard(undefined, 'a', 'good', '2026-11-20'), box: 3, dueOn: TODAY };
  const slip = markCard(known, 'b', 'again', TODAY);
  const undone = unmarkCard(slip, 'b')!;
  assert.deepEqual([undone.box, undone.dueOn, undone.grade, undone.on], [3, TODAY, 'good', '2026-11-20']);
  assert.equal(markCard(undone, 'c', 'good', TODAY).box, 4);
  assert.equal(unmarkCard(markCard(undefined, 'a', 'again', TODAY), 'a'), undefined);
  // Only one of the day's marks taken back: the other still stands.
  assert.equal(unmarkCard(markCard(markCard(known, 'b', 'again', TODAY), 'c', 'good', TODAY), 'b')!.box, 4);
});

test('a save sent twice changes nothing, and undo takes its XP back', () => {
  const data = emptyPractice();
  const deck = deckOf(3);
  const [a, b] = deck.cards;
  const marks = [{ id: 'm1', cardId: a.id, grade: 'again' as DrillGrade }, { id: 'm2', cardId: b.id, grade: 'good' as DrillGrade }, { id: 'm3', cardId: a.id, grade: 'good' as DrillGrade }];
  assert.equal(saveMarks(data, deck, marks, TODAY), true);
  const saved = structuredClone(deck);
  saveMarks(data, deck, marks, TODAY);
  assert.deepEqual(deck, saved);
  assert.deepEqual(data.drilled, { [TODAY]: 2 });

  assert.equal(saveMarks(data, deck, [{ id: 'm2', cardId: b.id, undo: true }], TODAY), false);
  assert.deepEqual(data.drilled, { [TODAY]: 1 });
  assert.equal(b.drill, undefined);
  // The next day counts on its own, and leaves this one alone.
  saveMarks(data, deck, [{ id: 'm4', cardId: a.id, grade: 'good' }], '2026-12-02');
  assert.deepEqual(data.drilled, { [TODAY]: 1, '2026-12-02': 1 });
  // Undone after midnight, that comes off the day it went on.
  saveMarks(data, deck, [{ id: 'm4', cardId: a.id, undo: true }], '2026-12-03');
  assert.equal(data.drilled['2026-12-02'], 0);
  assert.equal(a.drill?.dueOn, '2026-12-02');
  // Nonsense is skipped.
  saveMarks(data, deck, [null, 4, { id: '../x', cardId: a.id, grade: 'good' }, { id: 'ok', cardId: 'gone', grade: 'good' }, { id: 'ok', cardId: a.id, grade: 'perfect' }], TODAY);
  assert.deepEqual(data.drilled, { [TODAY]: 1, '2026-12-02': 0 });
});

test('drilling earns a little XP, up to a daily limit', () => {
  const data = emptyPractice();
  data.drilled = { [TODAY]: 4, '2026-12-02': 200 };
  assert.equal(xpOf(data), 4 * STUDY_XP.drilledCard + STUDY_XP.drilledDayCap);
  assert.equal(xpOf(normalizePractice(JSON.parse(JSON.stringify(data)))), xpOf(data));
  // Files from before drills were kept.
  assert.equal(xpOf(normalizePractice({ cardDecks: [] })), 0);
});

test('due first: the longest overdue, then new to drilling, then the rest', () => {
  const deck = deckOf(5);
  const [a, b, c, d] = deck.cards;
  const at = (dueOn: string): CardDrill => ({ box: 1, dueOn, grade: 'good', on: '2026-11-20', marks: [] });
  a.drill = at('2026-12-09');
  b.drill = at(TODAY);
  c.drill = at('2026-11-28');
  const order = [c, b, d, deck.cards[4], a].map((x) => x.id);
  assert.deepEqual(dueFirst(deck.cards, TODAY).map((x) => x.id), order);
  assert.deepEqual(initDrillQueue(deck.cards, { scope: 'due', today: TODAY }).queue, order);
  assert.deepEqual(drillCounts(deck.cards, TODAY), { due: 2, undrilled: 2 });
  // Rewording a card keeps its place.
  editCard(b, { front: 'Reworded?', back: 'Yes' });
  assert.equal(b.drill?.dueOn, TODAY);
});
