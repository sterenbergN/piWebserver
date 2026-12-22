import test from 'node:test';
import assert from 'node:assert/strict';
import { cookedOffer, eatenOn, loggedFrom } from './cooked';
import { applyLogAction, emptyFoodData, normalizeFoodData, type LogAction } from './log';

const DAY = '2026-12-16'; // a Wednesday
const WEEK = '2026-12-14';
const NOW = new Date('2026-12-16T19:00:00Z');
const tacos = { id: 'tacos', title: 'Tacos', emoji: '🌮', servings: 4, category: 'dinner', kcal: 520 };
const item = { foodId: 'recipe:tacos', servingId: 's', amount: 1, snapshot: { name: 'Tacos', source: 'recipe' as const, servingLabel: '1 serving', nutrients: { kcal: 520, protein: 30, carbs: 40, fat: 20 } } };
const logIt = (over: Partial<Extract<LogAction, { type: 'recipe' }>> = {}): LogAction => ({ type: 'recipe', date: DAY, meal: 'dinner', item, plan: 'm1', ...over });
let n = 0;
const apply = (data: ReturnType<typeof emptyFoodData>, action: LogAction) => applyLogAction(data, action, NOW, () => `e${++n}`);
const quick = (date: string): LogAction => ({ type: 'quick', date, meal: 'lunch', nutrients: { kcal: 300 } });
const cook = { plan: 'm1', date: DAY, servings: 2, householdSize: 2 };

test('only offered to people who’ve logged food lately', () => {
  const data = emptyFoodData();
  assert.equal(cookedOffer(data, tacos, cook), null);
  apply(data, quick('2026-08-01'));
  assert.equal(cookedOffer(data, tacos, cook), null);
  apply(data, quick('2026-12-01'));
  const offer = cookedOffer(data, tacos, cook)!;
  assert.deepEqual([offer.meal, offer.share, offer.logged], ['dinner', 1, null]);
});

test('a planned meal is logged once, whatever day it’s tried on, until that’s undone', () => {
  const data = emptyFoodData();
  const [first] = apply(data, logIt());
  // The answer got lost and it's sent again; then ticked again the next day.
  assert.equal(apply(data, logIt())[0].id, first.id);
  assert.equal(apply(data, logIt({ date: '2026-12-17', item: { ...item, amount: 2 } }))[0].id, first.id);
  assert.deepEqual(Object.keys(data.days), [DAY]);
  assert.equal(data.days[DAY].length, 1);
  // Remembered through a save.
  const saved = normalizeFoodData(JSON.parse(JSON.stringify(data)));
  assert.equal(loggedFrom(saved, 'm1')?.entry.id, first.id);
  assert.equal(cookedOffer(saved, tacos, cook)?.logged?.id, first.id);

  apply(saved, { type: 'remove', date: DAY, ids: [first.id] });
  assert.equal(loggedFrom(saved, 'm1'), null);
  assert.notEqual(apply(saved, logIt())[0].id, first.id);
});

test('seconds, other meals and copies are logged as usual', () => {
  const data = emptyFoodData();
  apply(data, logIt());
  apply(data, logIt({ plan: undefined }));
  apply(data, logIt({ plan: 'm2' }));
  assert.equal(data.days[DAY].length, 3);
  const copies = apply(data, { type: 'copy-meal', fromDate: DAY, fromMeal: 'dinner', date: '2026-12-17', meal: 'lunch' });
  assert.deepEqual(copies.map((e) => e.plan), [undefined, undefined, undefined]);
  // A made-up id isn't kept.
  assert.equal(apply(data, logIt({ plan: '../x' }))[0].plan, undefined);
});

test('it goes on the day the meal was planned for, never a day still to come', () => {
  assert.equal(eatenOn(WEEK, 0, DAY), '2026-12-14');
  assert.equal(eatenOn(WEEK, 2, DAY), DAY);
  assert.equal(eatenOn(WEEK, 5, DAY), DAY);
  assert.equal(eatenOn(WEEK, null, DAY), DAY);
});
