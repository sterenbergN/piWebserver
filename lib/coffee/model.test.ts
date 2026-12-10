import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  applyCoffeeAction, beanUsage, brewDefaults, brewRatio, cleanBrew, cleanRating, CoffeeInputError, daysOffRoast, emptyCoffee,
  extractionYield, formatDuration, formatRatio, grindNumber, grindStep, normalizeCoffee, parseDuration, presetDraft, shiftGrind,
  tasteSignal, type Brew, type CoffeeData,
} from './model';

const brew = (over: Partial<Brew> = {}): Brew => ({ id: 'b1', at: '2026-12-01T08:00:00.000Z', method: 'v60', dose: 15, water: 250, tasteNotes: [], ...over });

test('a brew is cleaned and clamped; it keeps every valid value, whatever the method', () => {
  const b = cleanBrew({
    id: 'b1', at: '2026-12-01T08:00:00Z', method: 'espresso', dose: '18.04', water: 36, waterTemp: 140, bloomWater: 40, bloomTime: 30,
    pours: 3, brewTime: 28, pressure: 9, rating: 4.3, tasteNotes: ['Sour!', 'sour', '  Chocolatey ', '', 7], notes: '  good  ', grindSetting: '  2.5  ',
  })!;
  assert.equal(b.dose, 18);
  assert.equal(b.waterTemp, 100, 'temperature clamps to boiling');
  // Which fields a method shows is the person's setting, so the form drops the hidden ones
  // (gear.test.ts) and the store keeps what it's given: changing a method never wipes old brews.
  assert.equal(b.bloomWater, 40);
  assert.equal(b.pours, 3);
  assert.equal(b.pressure, 9);
  assert.equal(b.rating, 4.5, 'ratings go in half steps');
  assert.deepEqual(b.tasteNotes, ['sour', 'chocolatey']);
  assert.equal(b.notes, 'good');
  assert.equal(b.grindSetting, '2.5');
  assert.equal(cleanBrew({ id: 'x', at: 'nope', method: 'v60', dose: 15, water: 250 }), null);
  assert.equal(cleanBrew({ id: 'x', at: '2026-12-01', method: 'kettle', dose: 15, water: 250 }), null);
  assert.equal(cleanBrew({ id: 'x', at: '2026-12-01', method: 'v60', dose: 0, water: 250 }), null);
  assert.equal(cleanBrew({ id: '../x', at: '2026-12-01', method: 'v60', dose: 15, water: 250 }), null);
});

test('ratings are half steps from 0.5 to 5; anything else is not rated yet', () => {
  assert.equal(cleanRating(3.74), 3.5);
  assert.equal(cleanRating(3.76), 4);
  assert.equal(cleanRating(9), 5);
  assert.equal(cleanRating(0), undefined);
  assert.equal(cleanRating(''), undefined);
  assert.equal(cleanRating('x'), undefined);
});

test('stored data is normalized: bad records dropped, duplicates once, brews newest first', () => {
  const data = normalizeCoffee({
    brews: [brew({ id: 'a', at: '2026-12-01T08:00:00Z' }), brew({ id: 'b', at: '2026-12-03T08:00:00Z' }), brew({ id: 'a' }), { junk: true }],
    equipment: [{ id: 'g', kind: 'grinder', name: 'Comandante', higherIsFiner: 'yes' }, { id: 'k', kind: 'toaster', name: 'x' }],
    beans: [{ id: 'e', name: ' Ethiopia  Guji ', roastDate: '2026-13-40' }],
    settings: { tempUnit: 'F' },
  });
  assert.deepEqual(data.brews.map((b) => b.id), ['b', 'a']);
  assert.equal(data.equipment.length, 1);
  assert.equal(data.equipment[0].higherIsFiner, undefined);
  assert.equal(data.beans[0].name, 'Ethiopia Guji');
  assert.equal(data.beans[0].roastDate, undefined, 'an impossible date is dropped');
  assert.equal(data.settings.tempUnit, 'F');
  assert.deepEqual(normalizeCoffee(null), emptyCoffee());
});

test('saving, rating and removing brews; photos left unused are reported for deletion', () => {
  const data = emptyCoffee();
  applyCoffeeAction(data, { type: 'save-brew', brew: brew({ id: 'a', photo: 'p1' }) });
  applyCoffeeAction(data, { type: 'save-brew', brew: brew({ id: 'b', at: '2026-12-02T08:00:00Z', photo: 'p1' }) });
  assert.deepEqual(data.brews.map((b) => b.id), ['b', 'a']);
  applyCoffeeAction(data, { type: 'rate-brew', id: 'a', rating: 4, tasteNotes: ['Sweet'] });
  assert.equal(data.brews[1].rating, 4);
  assert.deepEqual(data.brews[1].tasteNotes, ['sweet']);
  applyCoffeeAction(data, { type: 'rate-brew', id: 'a', rating: 0 });
  assert.equal(data.brews[1].rating, undefined, 'a rating can be cleared');
  // p1 is still on brew b, so removing a keeps it.
  assert.deepEqual(applyCoffeeAction(data, { type: 'remove-brew', id: 'a' }).orphanedPhotos, []);
  assert.deepEqual(applyCoffeeAction(data, { type: 'save-brew', brew: brew({ id: 'b', at: '2026-12-02T08:00:00Z', photo: 'p2' }) }).orphanedPhotos, ['p1']);
  assert.deepEqual(applyCoffeeAction(data, { type: 'remove-brew', id: 'b' }).orphanedPhotos, ['p2']);
  assert.throws(() => applyCoffeeAction(data, { type: 'save-brew', brew: { id: 'c', method: 'v60' } }), CoffeeInputError);
  assert.throws(() => applyCoffeeAction(data, { type: 'rate-brew', id: 'gone', rating: 3 }), CoffeeInputError);
  assert.throws(() => applyCoffeeAction(data, { type: 'nope' } as never), CoffeeInputError);
});

test('gear and beans used by a brew are put away, not deleted', () => {
  const data = emptyCoffee();
  applyCoffeeAction(data, { type: 'save-equipment', item: { id: 'g', kind: 'grinder', name: 'C40' } });
  applyCoffeeAction(data, { type: 'save-equipment', item: { id: 'k', kind: 'kettle', name: 'Stagg' } });
  applyCoffeeAction(data, { type: 'save-bean', bean: { id: 'e', name: 'Guji', roaster: 'Onyx' } });
  applyCoffeeAction(data, { type: 'save-brew', brew: brew({ grinderId: 'g', beanId: 'e' }) });
  applyCoffeeAction(data, { type: 'remove-equipment', id: 'g' });
  applyCoffeeAction(data, { type: 'remove-equipment', id: 'k' });
  applyCoffeeAction(data, { type: 'remove-bean', id: 'e' });
  assert.deepEqual(data.equipment.map((e) => [e.id, e.retired]), [['g', true]]);
  assert.equal(data.beans[0].finished, true);
  assert.throws(() => applyCoffeeAction(data, { type: 'save-equipment', item: { id: 'x', kind: 'grinder', name: '  ' } }), CoffeeInputError);
});

test('ratio, extraction yield and days off roast', () => {
  assert.equal(brewRatio({ dose: 15, water: 250 }), 16.7);
  assert.equal(formatRatio(16), '1:16.0');
  assert.equal(formatRatio(0), '—');
  assert.equal(extractionYield({ method: 'v60', dose: 15, water: 250, tds: 1.35 }), 19.8);
  assert.equal(extractionYield({ method: 'espresso', dose: 18, water: 36, tds: 10 }), 20);
  assert.equal(extractionYield({ method: 'v60', dose: 15, water: 250 }), undefined);
  assert.equal(daysOffRoast({ at: new Date(2026, 11, 10, 8).toISOString() }, { roastDate: '2026-12-01' }), 9);
  assert.equal(daysOffRoast({ at: new Date(2026, 11, 10, 8).toISOString() }, { roastDate: '2026-12-20' }), undefined);
  assert.equal(daysOffRoast({ at: new Date(2026, 11, 10).toISOString() }, {}), undefined);
});

test('grind settings: the number in them, a sensible step, and moving it', () => {
  assert.equal(grindNumber('24 clicks'), 24);
  assert.equal(grindNumber('2,5'), 2.5);
  assert.equal(grindNumber('medium-fine'), undefined);
  assert.equal(grindStep(24), 2);
  assert.equal(grindStep(6), 0.5);
  assert.equal(grindStep(2.5), 0.2);
  assert.equal(shiftGrind('24 clicks', -2), '22 clicks');
  assert.equal(shiftGrind('2.5', 0.2), '2.7');
  assert.equal(shiftGrind('1', -2), '0', 'never below zero');
  assert.equal(shiftGrind('fine', 1), 'fine');
});

test('times are read the ways people type them', () => {
  assert.equal(parseDuration('3:30'), 210);
  assert.equal(parseDuration('210'), 210);
  assert.equal(parseDuration('3m30s'), 210);
  assert.equal(parseDuration('3 min'), 180);
  assert.equal(parseDuration('45s'), 45);
  assert.equal(parseDuration('16h'), 57600);
  assert.equal(parseDuration('16', true), 57600, 'a bare number is hours for cold brew');
  assert.equal(parseDuration('1:02:00'), 3720);
  assert.equal(parseDuration(''), undefined);
  assert.equal(parseDuration('soon'), undefined);
  assert.equal(formatDuration(185), '3:05');
  assert.equal(formatDuration(57600, true), '16 h');
  assert.equal(formatDuration(undefined), '—');
});

test('taste notes map to what they say about the brew', () => {
  assert.equal(tasteSignal('sour'), 'under');
  assert.equal(tasteSignal('acidic'), 'under');
  assert.equal(tasteSignal('bitter'), 'over');
  assert.equal(tasteSignal('watery'), 'weak');
  assert.equal(tasteSignal('muddy'), 'strong');
  assert.equal(tasteSignal('sweet'), 'good');
  assert.equal(tasteSignal('blueberry'), 'flavor');
});

test('a new brew starts from the last one of that bean and method, skipping gear put away', () => {
  const data: CoffeeData = normalizeCoffee({
    equipment: [
      { id: 'g1', kind: 'grinder', name: 'C40' }, { id: 'g2', kind: 'grinder', name: 'Old', retired: true },
      { id: 'v', kind: 'brewer', name: 'Hario V60', method: 'v60' }, { id: 'c', kind: 'brewer', name: 'Chemex 6', method: 'chemex' },
    ],
    beans: [{ id: 'e', name: 'Guji' }, { id: 'k', name: 'Kenya' }, { id: 'f', name: 'Done', finished: true }],
    brews: [
      brew({ id: '1', at: '2026-12-01T08:00:00Z', beanId: 'e', grindSetting: '22', grinderId: 'g1', dose: 15 }),
      brew({ id: '2', at: '2026-12-02T08:00:00Z', beanId: 'k', grindSetting: '24', grinderId: 'g2', dose: 16 }),
      brew({ id: '3', at: '2026-12-03T08:00:00Z', method: 'chemex', beanId: 'f', dose: 30, water: 500 }),
    ],
  });
  const guji = brewDefaults(data, { method: 'v60', beanId: 'e' });
  assert.equal(guji.grindSetting, '22');
  assert.equal(guji.grinderId, 'g1');
  assert.equal(guji.brewerId, 'v', 'the brewer for the method is picked');
  const kenya = brewDefaults(data, { method: 'v60', beanId: 'k' });
  assert.equal(kenya.dose, 16);
  assert.equal(kenya.grinderId, 'g1', 'a retired grinder is swapped for the only one left');
  const latest = brewDefaults(data);
  assert.equal(latest.method, 'chemex');
  assert.equal(latest.beanId, undefined, 'finished beans are not picked');
  const fresh = brewDefaults(data, { method: 'espresso' });
  assert.deepEqual([fresh.dose, fresh.water, fresh.bloomTime], [18, 36, undefined]);
  assert.equal(presetDraft('v60').bloomWater, 38);
});

test('the only open bag and the only grinder are picked for a first brew', () => {
  const data = normalizeCoffee({ equipment: [{ id: 'g', kind: 'grinder', name: 'C40' }], beans: [{ id: 'e', name: 'Guji' }, { id: 'f', name: 'Done', finished: true }] });
  const draft = brewDefaults(data, { method: 'v60' });
  assert.equal(draft.beanId, 'e');
  assert.equal(draft.grinderId, 'g');
  assert.equal(brewDefaults(normalizeCoffee({ beans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })).beanId, undefined, 'two open bags: the person picks');
});

test('a bag shows what is left', () => {
  const data = normalizeCoffee({ beans: [{ id: 'e', name: 'Guji', bagGrams: 250 }], brews: [brew({ beanId: 'e' }), brew({ id: 'b2', beanId: 'e', dose: 20 })] });
  assert.deepEqual(beanUsage(data, data.beans[0]), { used: 35, brews: 2, left: 215 });
});
