import test from 'node:test';
import { strict as assert } from 'node:assert';
import { followForm, formFrom, typeInto, type BrewForm } from './form';
import { brewDefaults, normalizeCoffee, type CoffeeData } from './model';

// 3YjeqZ7F: "using the same grinder should default to last setting for that grinder, not just
// last grinder setting, same with water temp, should be based on brew type". Picking a grinder
// left the other grinder's number in the box, and once anything was typed, picking a method left
// the old method's temperature and recipe there.

const at = new Date(2026, 11, 22, 8, 0);
const data: CoffeeData = normalizeCoffee({
  equipment: [
    { id: 'c40', kind: 'grinder', name: 'C40' }, { id: 'ode', kind: 'grinder', name: 'Ode' }, { id: 'new', kind: 'grinder', name: 'New' },
    { id: 'v1', kind: 'brewer', name: 'V60 01', method: 'v60' }, { id: 'v2', kind: 'brewer', name: 'V60 02', method: 'v60' },
    { id: 'press', kind: 'brewer', name: 'Press', method: 'french-press' },
    { id: 'p1', kind: 'filter', name: '01 papers', fits: ['v1'] }, { id: 'p2', kind: 'filter', name: '02 papers', fits: ['v2'] },
  ],
  beans: [{ id: 'guji', name: 'Guji' }, { id: 'kenya', name: 'Kenya' }],
  brews: [
    { id: '1', at: '2026-12-10T08:00:00Z', method: 'french-press', brewerId: 'press', grinderId: 'ode', grindSetting: '9', dose: 30, water: 450, waterTemp: 90, beanId: 'guji' },
    { id: '2', at: '2026-12-11T08:00:00Z', method: 'v60', brewerId: 'v2', filterId: 'p2', grinderId: 'ode', grindSetting: '5', dose: 30, water: 480, waterTemp: 96, beanId: 'guji' },
    { id: '3', at: '2026-12-12T08:00:00Z', method: 'espresso', grinderId: 'c40', grindSetting: '8 clicks', dose: 18, water: 36, waterTemp: 93, beanId: 'kenya' },
    { id: '4', at: '2026-12-13T08:00:00Z', method: 'v60', brewerId: 'v1', filterId: 'p1', grinderId: 'c40', grindSetting: '24 clicks', dose: 15, water: 240, waterTemp: 94, beanId: 'kenya' },
  ].map((b) => ({ tasteNotes: [], ...b })),
});
const start = () => formFrom(brewDefaults(data), { id: 'n', at, unit: 'C' });
const pick = (form: BrewForm, what: Parameters<typeof followForm>[1]) => followForm(form, what, data, 'C');

test('picking a grinder brings that grinder’s last setting for this method', () => {
  const form = start();
  assert.deepEqual([form.grinderId, form.grindSetting], ['c40', '24 clicks']);
  const ode = pick(form, { grinderId: 'ode' });
  assert.deepEqual([ode.grinderId, ode.grindSetting], ['ode', '5'], 'its V60 setting, not the French press one');
  assert.deepEqual([ode.dose, ode.water, ode.temp], [form.dose, form.water, form.temp], 'the rest of the recipe stays');
  assert.equal(pick(ode, { grinderId: 'c40' }).grindSetting, '24 clicks', 'and back again');
  assert.equal(pick(form, { grinderId: 'new' }).grindSetting, '', 'a grinder never used says nothing');
});

test('a setting typed for one grinder doesn’t carry over to another', () => {
  assert.equal(pick(typeInto(start(), { grindSetting: '26 clicks' }), { grinderId: 'ode' }).grindSetting, '5');
  const none = typeInto({ ...start(), grinderId: '' }, { grindSetting: '6' });
  assert.equal(pick(none, { grinderId: 'ode' }).grindSetting, '6', 'typed before picking the grinder, it’s for that one');
});

test('the method’s own temperature and recipe follow, even after something was typed', () => {
  const press = pick(typeInto(start(), { drawdown: '0:30' }), { method: 'french-press' });
  assert.deepEqual([press.temp, press.dose, press.water, press.brewerId], ['90', '30', '450', 'press']);
  assert.deepEqual([press.grinderId, press.grindSetting], ['ode', '9']);
  assert.equal(press.drawdown, '0:30', 'what was typed stays');
  // A grinder picked by hand stays too, on its own nearest setting.
  const kept = pick(pick(start(), { grinderId: 'c40' }), { method: 'french-press' });
  assert.deepEqual([kept.grinderId, kept.grindSetting, kept.temp], ['c40', '24 clicks', '90']);
});

test('an amount typed by hand stays, and the rest keeps the new method’s ratio', () => {
  const press = pick(typeInto(start(), { dose: '20' }), { method: 'french-press' });
  assert.deepEqual([press.dose, press.water], ['20', '300']);
  const both = pick(typeInto(start(), { dose: '20', water: '310' }), { method: 'french-press' });
  assert.deepEqual([both.dose, both.water], ['20', '310']);
});

test('another brewer of the same method brings its own last recipe and filter', () => {
  const big = pick(start(), { brewerId: 'v2' });
  assert.deepEqual([big.method, big.brewerId, big.filterId, big.dose, big.water], ['v60', 'v2', 'p2', '30', '480']);
  const press = pick(start(), { brewerId: 'press' });
  assert.deepEqual([press.method, press.temp, press.grindSetting], ['french-press', '90', '9'], 'and picks its method');
  assert.equal(pick(big, { beanId: 'kenya' }).brewerId, 'v2', 'and stays when the beans change');
  const off = pick(start(), { brewerId: '' });
  assert.deepEqual([off.brewerId, off.dose, off.grindSetting], ['', '15', '24 clicks']);
});

test('a method not brewed yet takes the temperature of one that brews the same way, and a retired grinder’s number goes with it', () => {
  assert.equal(brewDefaults(data, { method: 'chemex' }).waterTemp, 94, 'the last pour over, not the preset 95');
  assert.equal(brewDefaults(data, { method: 'aeropress' }).waterTemp, 88, 'nothing like it: the preset');
  const retired = normalizeCoffee({
    ...data, equipment: data.equipment.filter((e) => e.id !== 'new').map((e) => (e.id === 'c40' ? { ...e, retired: true } : e)),
  });
  const draft = brewDefaults(retired, { method: 'v60', beanId: 'kenya' });
  assert.deepEqual([draft.grinderId, draft.grindSetting], ['ode', '5']);
});

test('a pick keeps the time, rating, notes and photo already on the form', () => {
  const form = { ...start(), rating: 4, tasteNotes: ['sweet'], notes: 'nice', photo: 'p', place: 'x', pourLog: [{ t: 30 }] };
  const next = pick(form, { method: 'french-press' });
  for (const key of ['id', 'at', 'rating', 'tasteNotes', 'notes', 'photo', 'place', 'pourLog'] as const) assert.deepEqual(next[key], form[key], key);
});
