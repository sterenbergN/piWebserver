import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJsonAtomic } from '@/lib/json-store';
import { addDays, weekStart } from '@/lib/habits/dates';
import { applyKitchenAction, buildWeekKitchenChoresPayloads, emptyKitchen, filterNewChores, normalizeKitchen, type KitchenAction, type KitchenState } from '@/lib/recipes/kitchen';
import { householdKitchenFile } from '@/lib/recipes/kitchen-store';
import { normalizeRecipe } from '@/lib/recipes/recipes';
import { applyChoreAction, emptyChoresData, normalizeChoresData, type ChoreAction, type ChoresData } from './chores';
import { choresFile } from './households';
import { changeChores, changeKitchen, settleMeals } from './meal-sync';
import { mealTicks } from './meals';

const TODAY = new Date().toISOString().slice(0, 10);
const WEEK = weekStart(TODAY);
const DAY = 2;
const home = { id: 'home-1', members: ['ann', 'bob'] };
const tacos = normalizeRecipe({ id: 'tacos', title: 'Tacos', servings: 4, sections: [{ name: 'Cook', steps: ['Brown [1 lb beef].'] }] } as any, undefined, 'tacos');

let n = 0;
const newId = () => `n${++n}`;

async function inKitchen(run: () => Promise<void>, plan: KitchenState['plans'] = { [WEEK]: [{ id: 'm1', recipeId: 'tacos', servings: 4, day: DAY }, { id: 'm2', recipeId: 'tacos', servings: 2, day: DAY + 1 }] }) {
  const cwd = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meals-'));
  process.chdir(dir);
  try {
    await writeJsonAtomic(path.join(dir, '.data', 'recipes', 'recipes.json'), { recipes: [tacos] });
    const kitchen = { ...emptyKitchen(), plans: plan };
    await writeJsonAtomic(householdKitchenFile(home.id), kitchen);
    for (const p of buildWeekKitchenChoresPayloads([tacos], kitchen, WEEK, TODAY)) await chore({ ...p, newId: `c-${p.chore.meal!.id}` });
    await run();
  } finally {
    process.chdir(cwd);
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const kitchenDo = (...actions: KitchenAction[]) => changeKitchen(home, { by: 'ann', date: TODAY }, (k) => actions.reduce((next, a) => normalizeKitchen(applyKitchenAction(next, a)), k));
const chore = (action: ChoreAction) => changeChores(home, TODAY, (data) => { applyChoreAction(data, action, TODAY, newId); });
const saved = async () => {
  const [kitchen, chores] = [await readJson<any>(householdKitchenFile(home.id), null), await readJson<any>(choresFile(home.id), null)];
  return {
    kitchen, chores,
    meal: (kitchen.plans[WEEK] ?? []).find((e: any) => e.id === 'm1'),
    chore: chores.chores.find((c: any) => c.id === 'c-m1'),
    log: chores.log.filter((e: any) => e.choreId === 'c-m1'),
  };
};
const COOK: KitchenAction = { type: 'cook', id: 'plan:m1', recipeId: 'tacos', servings: 4, used: [], entry: { week: WEEK, id: 'm1' } };
const UNCOOK: KitchenAction[] = [{ type: 'cook-undo', id: 'plan:m1' }, { type: 'plan-change', week: WEEK, ids: ['m1'], patch: { cooked: false } }];
const quietly = async <T>(run: () => Promise<T>) => {
  const log = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = log; }
};

test('ticking the meal does its chore, once, for whoever ticked it; undoing undoes both', () => inKitchen(async () => {
  assert.equal((await kitchenDo(COOK)).linked, true);
  let now = await saved();
  assert.equal(now.meal.cooked, true);
  assert.equal(now.chore.archivedOn, TODAY);
  assert.deepEqual(now.log.map((e: any) => [e.by, e.date]), [['ann', TODAY]]);
  assert.equal(now.kitchen.mealsWaiting, undefined);
  // The answer got lost and the phone sends it again.
  assert.equal((await kitchenDo(COOK)).linked, false);
  assert.equal((await saved()).log.length, 1);

  await kitchenDo(...UNCOOK);
  now = await saved();
  assert.deepEqual([!!now.meal.cooked, now.chore.archivedOn, now.log.length], [false, undefined, 0]);
  // The other dinner was never touched.
  assert.equal(now.chores.chores.find((c: any) => c.id === 'c-m2').archivedOn, undefined);
}));

test('doing the chore ticks the meal and takes what it used off the shelf; undoing undoes both', () => inKitchen(async () => {
  await kitchenDo({ type: 'pantry-set', key: 'beef', amount: { usQty: 2, usUnit: 'lb', metricQty: 900, metricUnit: 'g' } });
  const done: ChoreAction = { type: 'done', id: 'c-m1', date: TODAY, by: 'bob', entryId: 'e1' };
  assert.equal((await chore(done)).linked, true);
  let now = await saved();
  assert.equal(now.meal.cooked, true);
  assert.equal(now.kitchen.pantry.beef.amount.usQty, 1);
  assert.equal(now.chores.mealsWaiting, undefined);
  // Sent twice: still done once, and not refused as "already done".
  assert.equal((await chore(done)).linked, false);
  now = await saved();
  assert.equal(now.log.length, 1);
  assert.equal(now.kitchen.pantry.beef.amount.usQty, 1);
  // Ticked again on the plan from a page that hadn't heard: nothing more comes off the shelf.
  await kitchenDo(COOK);
  assert.equal((await saved()).log.length, 1);

  await chore({ type: 'undo', entryId: 'e1' });
  now = await saved();
  assert.deepEqual([!!now.meal.cooked, now.kitchen.pantry.beef.amount.usQty], [false, 2]);
}));

test('done from one side can be undone from the other', () => inKitchen(async () => {
  await kitchenDo(COOK);
  await chore({ type: 'undo', entryId: (await saved()).log[0].id });
  assert.equal(!!(await saved()).meal.cooked, false);
  await chore({ type: 'done', id: 'c-m1', date: TODAY, by: 'bob' });
  await kitchenDo(...UNCOOK);
  assert.equal((await saved()).chore.archivedOn, undefined);
}));

test('a stop between the two writes is finished the next time either is opened: from the plan', () => inKitchen(async () => {
  const file = choresFile(home.id);
  const good = await fs.readFile(file, 'utf-8');
  await fs.writeFile(file, '{ cut off');
  // The meal still saves, and remembers its chore is behind.
  await quietly(() => kitchenDo(COOK));
  await fs.writeFile(file, good);
  let now = await saved();
  assert.deepEqual([now.meal.cooked, now.chore.archivedOn, now.kitchen.mealsWaiting.length > 0], [true, undefined, true]);
  await settleMeals(home, TODAY);
  now = await saved();
  assert.deepEqual([now.chore.archivedOn, now.log.length, now.kitchen.mealsWaiting], [TODAY, 1, undefined]);
}));

test('a stop between the two writes is finished the next time either is changed: from the chores', () => inKitchen(async () => {
  const file = householdKitchenFile(home.id);
  const good = await fs.readFile(file, 'utf-8');
  await fs.writeFile(file, '{ cut off');
  await quietly(() => chore({ type: 'done', id: 'c-m1', date: TODAY, by: 'bob', entryId: 'e1' }));
  await fs.writeFile(file, good);
  assert.equal(!!(await saved()).meal.cooked, false);
  // The retry changes nothing itself, but finishes what was waiting.
  await chore({ type: 'done', id: 'c-m1', date: TODAY, by: 'bob', entryId: 'e1' });
  const now = await saved();
  assert.deepEqual([now.meal.cooked, now.log.length, now.chores.mealsWaiting], [true, 1, undefined]);
}));

test('a stop after both writes, before the note is cleared, does nothing twice', () => inKitchen(async () => {
  await kitchenDo(COOK);
  const before = await saved();
  await writeJsonAtomic(householdKitchenFile(home.id), { ...before.kitchen, mealsWaiting: [{ id: 'm1', date: TODAY, by: 'ann', cooked: true }] });
  await writeJsonAtomic(choresFile(home.id), { ...before.chores, mealsWaiting: [{ id: 'm1', week: WEEK, cooked: true }] });
  await settleMeals(home, TODAY);
  const after = await saved();
  assert.deepEqual([after.kitchen, after.chores], [before.kitchen, before.chores]);
}));

test('taking a meal off the plan takes its open chore, putting it back brings it back, moving it moves it', () => inKitchen(async () => {
  const entry = (await saved()).meal;
  await kitchenDo({ type: 'plan-remove', week: WEEK, id: 'm1' });
  assert.ok((await saved()).chore.archivedOn);
  assert.equal((await saved()).log.length, 0);
  await kitchenDo({ type: 'plan-add', week: WEEK, entry });
  assert.equal((await saved()).chore.archivedOn, undefined);
  // Sent again, or put back twice: still one meal.
  await kitchenDo({ type: 'plan-add', week: WEEK, entry });
  assert.equal((await saved()).kitchen.plans[WEEK].filter((e: any) => e.id === 'm1').length, 1);

  await kitchenDo({ type: 'plan-reorder', week: WEEK, entryId: 'm1', targetDay: 5 });
  assert.equal((await saved()).chore.due, addDays(WEEK, 5));
  await kitchenDo({ type: 'plan-reorder', week: WEEK, entryId: 'm1', targetDay: null });
  assert.deepEqual([(await saved()).chore.name, (await saved()).chore.due], ['🍱 Meal prep: Tacos', TODAY]);
  // A chore already done stays done when its meal goes.
  await kitchenDo(COOK);
  await kitchenDo({ type: 'plan-remove', week: WEEK, id: 'm1' });
  assert.equal((await saved()).log.length, 1);
}));

test('both sides at once end up agreeing, and neither waits on the other', () => inKitchen(async () => {
  await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2
    ? kitchenDo(...(i % 4 === 1 ? [COOK] : UNCOOK))
    : chore({ type: 'done', id: 'c-m2', date: TODAY, by: 'bob', entryId: 'same' }))));
  const now = await saved();
  assert.equal(!!now.meal.cooked, !!now.chore.archivedOn);
  assert.equal(now.kitchen.plans[WEEK].find((e: any) => e.id === 'm2').cooked, true);
}));

test('chores from before this, and other chores, are left alone', () => inKitchen(async () => {
  await chore({ type: 'save', chore: { name: '🍳 Cook: Tacos', due: addDays(WEEK, DAY), repeat: null }, newId: 'old' });
  await kitchenDo(COOK);
  assert.equal((await saved()).chores.chores.find((c: any) => c.id === 'old').archivedOn, undefined);
  assert.equal((await chore({ type: 'done', id: 'old', date: TODAY })).linked, false);
  // Editing a meal's chore keeps the link; making it repeat drops it.
  await chore({ type: 'save', chore: { id: 'c-m2', name: 'Taco night', repeat: null } });
  assert.deepEqual((await saved()).chores.chores.find((c: any) => c.id === 'c-m2').meal, { week: WEEK, id: 'm2' });
  await chore({ type: 'save', chore: { id: 'c-m2', name: 'Taco night', repeat: { every: 1, unit: 'week' } } });
  assert.equal((await saved()).chores.chores.find((c: any) => c.id === 'c-m2').meal, undefined);
}));

test('a meal whose chore was renamed isn’t given a second one', () => {
  const kitchen = { ...emptyKitchen(), plans: { [WEEK]: [{ id: 'm1', recipeId: 'tacos', servings: 4, day: DAY }] } };
  const [payload] = buildWeekKitchenChoresPayloads([tacos], kitchen, WEEK, TODAY);
  const open = { name: 'Taco night', due: TODAY, meal: { week: WEEK, id: 'm1' } };
  assert.equal(filterNewChores([payload], [open]).length, 0);
  assert.equal(filterNewChores([payload], [{ ...open, archivedOn: TODAY }]).length, 1);
});

// One-offs stay after they're done. Past 160 the list was cut on loading, which dropped the newest chores.
test('a long history of finished chores doesn’t push new ones out', () => {
  const data: ChoresData = emptyChoresData();
  for (let i = 0; i < 200; i++) {
    applyChoreAction(data, { type: 'save', chore: { name: `Job ${i}`, repeat: null }, newId: `j${i}` }, TODAY, newId);
    applyChoreAction(data, { type: 'done', id: `j${i}`, date: TODAY }, TODAY, newId);
  }
  applyChoreAction(data, { type: 'save', chore: { name: 'Newest' }, newId: 'newest' }, TODAY, newId);
  const loaded = normalizeChoresData(JSON.parse(JSON.stringify(data)), TODAY);
  assert.equal(loaded.chores.length, 201);
  assert.equal(loaded.log.length, 200);
  assert.deepEqual(mealTicks(loaded, loaded), []);
});
