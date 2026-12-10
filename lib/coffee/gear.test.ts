import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  applyCoffeeAction, brewDefaults, capacityProblem, cleanBean, cleanBrew, cleanEquipment, describeScale, emptyCoffee, filterForBrewer,
  filtersFor, formatGrind, grinderStep, grindNumber, grindSettings, recipeOf, shiftGrind, type CoffeeData,
} from './model';
import { brewFromForm, formFrom, pourLines, pourTargets, timerResult } from './form';
import { pourSteps } from './stats';

// Beans with best-by dates, price and tasting notes (MPV9HoWz); grinders with their own scale,
// hand or electric (1X-ZxySl); brewers with a cup range (72a4onaQ); filters tied to brewers
// (yYutbfVj); the water used (LggmlU1T); rinsing the filter (a8WSJEIv); a pour log (hjWIVjyY).

test('beans keep a best-by date, a price and the tasting notes from the bag', () => {
  const b = cleanBean({ id: 'b1', name: 'House blend', roaster: 'Store', bestBy: '2027-03-01', price: '12.999', tastingNotes: ['Cocoa', 'cocoa', ' Caramel '] })!;
  assert.equal(b.bestBy, '2027-03-01');
  assert.equal(b.price, 13);
  assert.deepEqual(b.tastingNotes, ['cocoa', 'caramel']);
  assert.equal(cleanBean({ id: 'b2', name: 'x', roaster: '', bestBy: 'soon', price: -3, tastingNotes: [] })!.bestBy, undefined);
  assert.equal(cleanBean({ id: 'b2', name: 'x', roaster: '', price: -3, tastingNotes: [] })!.price, undefined);
  assert.equal(cleanBean({ id: 'b2', name: 'x', roaster: '', tastingNotes: [] })!.tastingNotes, undefined, 'an empty list is not stored');
});

test('grind settings between the numbers: halves and quarters as decimals, thirds and sixths as fractions', () => {
  assert.equal(formatGrind(5, 1), '5');
  assert.equal(formatGrind(5.5, 2), '5.5');
  assert.equal(formatGrind(5.25, 4), '5.25');
  assert.equal(formatGrind(5.5, 4), '5.5');
  assert.equal(formatGrind(5 + 1 / 3, 3), '5⅓');
  assert.equal(formatGrind(5 + 2 / 3, 3), '5⅔');
  assert.equal(formatGrind(5 + 3 / 6, 6), '5.5', 'three sixths is a half');
  assert.equal(formatGrind(5 + 5 / 6, 6), '5⅚');
  assert.equal(grindNumber('5⅓'), 5.333);
  assert.equal(grindNumber('5 2/3 on the dial'), 5.667);
  assert.equal(grindNumber('24 clicks'), 24);
  assert.equal(grindNumber('2,5'), 2.5);
  assert.deepEqual(grindSettings({ min: 1, max: 2, marks: 3 }), ['1', '1⅓', '1⅔', '2']);
  assert.equal(grindSettings({ min: 0, max: 40, marks: 1 }).length, 41);
  assert.equal(describeScale({ min: 1, max: 11, marks: 3 }), '1–11, in thirds');
});

test('on a grinder with a scale, a step moves one mark and stays on the dial', () => {
  const thirds = { min: 1, max: 11, marks: 3 };
  assert.equal(shiftGrind('5⅓', 1 / 3, thirds), '5⅔');
  assert.equal(shiftGrind('5⅔', 1 / 3, thirds), '6');
  assert.equal(shiftGrind('1', -1 / 3, thirds), '1', 'not below the lowest setting');
  assert.equal(shiftGrind('11', 1, thirds), '11', 'nor above the highest');
  assert.equal(shiftGrind('setting 5.3', 0.4, thirds), 'setting 5⅔', 'snaps to the nearest mark, keeping words');
  assert.equal(shiftGrind('24 clicks', -2), '22 clicks', 'without a scale it works as before');
  assert.equal(grinderStep(24, { min: 0, max: 40, marks: 1 }), 2);
  assert.equal(grinderStep(5, thirds), 2 / 3, 'suggestions move whole marks');
});

test('grinders keep a scale and hand or electric; brewers a cup range; filters the brewers they fit', () => {
  const g = cleanEquipment({ id: 'g', kind: 'grinder', name: 'Ode', grindType: 'electric', scale: { min: '1', max: 11, marks: 3 } })!;
  assert.deepEqual(g.scale, { min: 1, max: 11, marks: 3 });
  assert.equal(g.grindType, 'electric');
  assert.equal(cleanEquipment({ id: 'g', kind: 'grinder', name: 'x', grindType: 'steam', scale: { min: 5, max: 2, marks: 7 } })!.scale, undefined, 'max must be above min');
  assert.equal(cleanEquipment({ id: 'g', kind: 'grinder', name: 'x', scale: { min: 0, max: 30, marks: 7 } })!.scale!.marks, 1, 'unknown marks fall back to whole numbers');
  assert.equal(cleanEquipment({ id: 'k', kind: 'kettle', name: 'x', scale: { min: 0, max: 30, marks: 1 }, grindType: 'hand' })!.scale, undefined, 'only grinders have a scale');
  assert.deepEqual(cleanEquipment({ id: 'v', kind: 'brewer', name: 'V60', cups: { min: 4, max: 1 } })!.cups, { min: 1, max: 4 });
  assert.deepEqual(cleanEquipment({ id: 'v', kind: 'brewer', name: 'V60', cups: { max: 2 } })!.cups, { min: 2, max: 2 });
  assert.deepEqual(cleanEquipment({ id: 'f', kind: 'filter', name: 'Papers', fits: ['v', 'v', '../x'] })!.fits, ['v']);
  assert.equal(cleanEquipment({ id: 'w', kind: 'water', name: 'Filtered tap' })!.kind, 'water');
});

test('the brew form warns when the water is outside what the brewer makes', () => {
  const v60 = { name: 'V60 02', cups: { min: 1, max: 4 } };
  assert.equal(capacityProblem(v60, 300, 'v60'), '');
  assert.match(capacityProblem(v60, 700, 'v60'), /up to 600 ml/);
  assert.match(capacityProblem(v60, 100, 'v60'), /from 150 ml/);
  assert.equal(capacityProblem(v60, 36, 'espresso'), '', 'espresso water is the yield');
  assert.equal(capacityProblem({ name: 'x' }, 900, 'v60'), '', 'no range, no warning');
});

function gear(): CoffeeData {
  const data = emptyCoffee();
  data.equipment.push(
    { id: 'v60', kind: 'brewer', name: 'V60', method: 'v60' },
    { id: 'chemex', kind: 'brewer', name: 'Chemex', method: 'chemex' },
    { id: 'p-v60', kind: 'filter', name: 'V60 papers', fits: ['v60'] },
    { id: 'p-chemex', kind: 'filter', name: 'Chemex papers', fits: ['chemex'] },
    { id: 'metal', kind: 'filter', name: 'Metal mesh' },
    { id: 'tap', kind: 'water', name: 'Filtered tap' },
    { id: 'acaia', kind: 'scale', name: 'Acaia Pearl' },
  );
  return data;
}

test('filters follow the brewer: only the ones that fit are offered, and the tied one is picked', () => {
  const data = gear();
  assert.deepEqual(filtersFor(data, 'v60').map((f) => f.id), ['p-v60', 'metal']);
  assert.deepEqual(filtersFor(data, 'chemex').map((f) => f.id), ['p-chemex', 'metal']);
  assert.equal(filterForBrewer(data, 'chemex', 'p-v60'), 'p-chemex', "V60 papers don't fit a Chemex");
  assert.equal(filterForBrewer(data, 'chemex', 'metal'), 'metal', 'an untied filter fits any brewer');
  assert.equal(filterForBrewer(data, undefined, undefined), undefined, 'no brewer and several filters: no guess');
  const draft = brewDefaults(data, { method: 'chemex' });
  assert.equal(draft.brewerId, 'chemex');
  assert.equal(draft.filterId, 'p-chemex');
  assert.equal(draft.waterId, 'tap', 'the only water is the one used');
  assert.equal(draft.scaleId, 'acaia', 'and the only scale (VMeRjoRW)');
  assert.equal(brewDefaults(data, { method: 'espresso' }).filterId, undefined, 'espresso has no paper filter');
});

test('a brew keeps the water, whether the filter was rinsed, and its pours', () => {
  const b = cleanBrew({
    id: 'b1', at: '2026-12-01T08:00:00Z', method: 'v60', dose: 15, water: 250, waterId: 'tap', rinsed: true,
    pourLog: [{ t: 95, g: 150 }, { t: 40, g: '50' }, { t: 'x' }, { t: 150, g: 0 }], tasteNotes: [],
  })!;
  assert.equal(b.waterId, 'tap');
  assert.equal(b.rinsed, true);
  assert.deepEqual(b.pourLog, [{ t: 40, g: 50 }, { t: 95, g: 150 }, { t: 150 }]);
  assert.equal(cleanBrew({ id: 'e', at: '2026-12-01T08:00:00Z', method: 'espresso', dose: 18, water: 36, rinsed: true, tasteNotes: [] })!.rinsed, undefined, 'no paper filter to rinse');
  // Brewing it again starts a fresh pour log, with the old one as the guide.
  const again = formFrom(recipeOf(b), { id: 'n', at: new Date('2026-12-02T08:00:00Z'), unit: 'C' });
  assert.deepEqual(again.pourLog, []);
  assert.deepEqual(again.pourPlan, b.pourLog);
  assert.equal(again.rinsed, true);
  assert.equal(brewFromForm(again, 'C').pourLog, undefined);
  // Editing keeps it.
  assert.deepEqual(formFrom(b, { id: 'b1', at: new Date(), unit: 'C' }).pourLog, b.pourLog);
});

test('a brew keeps the scale it was weighed on, and that scale is put away rather than deleted', () => {
  const data = gear();
  applyCoffeeAction(data, { type: 'save-brew', brew: { id: 'b1', at: '2026-12-01T08:00:00Z', method: 'v60', dose: 15, water: 250, scaleId: 'acaia', tasteNotes: [] } });
  assert.equal(data.brews[0].scaleId, 'acaia');
  assert.equal(recipeOf(data.brews[0]).scaleId, 'acaia', 'brewing it again keeps the scale');
  applyCoffeeAction(data, { type: 'remove-equipment', id: 'acaia' });
  assert.equal(data.equipment.find((e) => e.id === 'acaia')?.retired, true);
});

test('water that a brew used is put away, not deleted', () => {
  const data = gear();
  applyCoffeeAction(data, { type: 'save-brew', brew: { id: 'b1', at: '2026-12-01T08:00:00Z', method: 'v60', dose: 15, water: 250, waterId: 'tap', tasteNotes: [] } });
  applyCoffeeAction(data, { type: 'remove-equipment', id: 'tap' });
  assert.equal(data.equipment.find((e) => e.id === 'tap')?.retired, true);
});

test('pour stats: when each step ends, how long it takes, the weight, and the best brews (zkNyrWeY)', () => {
  const at = '2026-12-01T08:00:00.000Z';
  const brews = [
    { id: 'a', at, method: 'v60' as const, dose: 15, water: 250, tasteNotes: [], rating: 4.5, pourLog: [{ t: 40, g: 45 }, { t: 90, g: 150 }, { t: 130, g: 250 }] },
    { id: 'b', at, method: 'v60' as const, dose: 15, water: 250, tasteNotes: [], rating: 3, pourLog: [{ t: 50, g: 45 }, { t: 110, g: 160 }] },
    { id: 'c', at, method: 'v60' as const, dose: 15, water: 250, tasteNotes: [] },
    { id: 'd', at, method: 'chemex' as const, dose: 30, water: 500, tasteNotes: [], pourLog: [{ t: 60 }] },
  ];
  const { brews: n, steps } = pourSteps(brews, 'v60');
  assert.equal(n, 2, 'only brews with timed pours, of this method');
  assert.deepEqual(steps.map((s) => s.label), ['Bloom', 'Pour 1', 'Pour 2']);
  assert.deepEqual(steps[0], { label: 'Bloom', count: 2, endsAt: 45, takes: 45, grams: 45, bestEndsAt: 40 });
  assert.deepEqual(steps[1], { label: 'Pour 1', count: 2, endsAt: 100, takes: 55, grams: 155, bestEndsAt: 90 });
  assert.equal(steps[2].count, 1);
  assert.equal(steps[2].takes, 40);
  assert.deepEqual(pourSteps(brews, 'espresso'), { brews: 0, steps: [] });
});

test('the guided brew aims at last time’s pours, or the recipe split evenly after the bloom', () => {
  const at = new Date('2026-12-02T08:00:00Z');
  const fresh = formFrom({ method: 'v60', dose: 15, water: 250, bloomWater: 40, pours: 3 }, { id: 'n', at, unit: 'C' });
  assert.deepEqual(pourTargets(fresh), [
    { label: 'Bloom', g: 40 }, { label: 'Pour 1', g: 110 }, { label: 'Pour 2', g: 180 }, { label: 'Pour 3', g: 250 },
  ]);
  const again = formFrom({ method: 'v60', dose: 15, water: 250, pourLog: [{ t: 40, g: 45 }, { t: 100, g: 250 }] }, { id: 'n', at, unit: 'C' });
  assert.deepEqual(pourTargets(again), [{ label: 'Bloom', g: 45, t: 40 }, { label: 'Pour 1', g: 250, t: 100 }]);
  assert.deepEqual(pourTargets(formFrom({ method: 'espresso', dose: 18, water: 36 }, { id: 'n', at, unit: 'C' })), [], 'no pours for espresso');
  assert.deepEqual(pourTargets(formFrom({ method: 'french-press', dose: 30, water: 500 }, { id: 'n', at, unit: 'C' })), [{ label: 'Pour 1', g: 500 }]);
});

test('stopping the timer fills the time, the bloom and the number of pours', () => {
  assert.deepEqual(timerResult({ method: 'v60' }, 185, [{ t: 40, g: 45 }, { t: 95, g: 150 }, { t: 130, g: 250 }]), {
    brewTime: '3:05', pourLog: [{ t: 40, g: 45 }, { t: 95, g: 150 }, { t: 130, g: 250 }], bloomTime: '40', bloomWater: '45', pours: '2',
  });
  assert.deepEqual(timerResult({ method: 'v60' }, 60, [{ t: 30 }]), { brewTime: '1:00', pourLog: [{ t: 30 }], pours: '1' }, 'one mark is a pour, not a bloom');
  assert.deepEqual(timerResult({ method: 'french-press' }, 240, []), { brewTime: '4:00', pourLog: [] });
});

test('the brew log lists each pour: when it ended, how long it took and the weight (iTTtPcXw)', () => {
  assert.deepEqual(pourLines({ method: 'v60', pourLog: [{ t: 40, g: 45 }, { t: 90, g: 150 }, { t: 135 }] }), [
    { label: 'Bloom', at: '0:40', takes: '40s', grams: '45 g' },
    { label: 'Pour 1', at: '1:30', takes: '50s', grams: '150 g' },
    { label: 'Pour 2', at: '2:15', takes: '45s' },
  ]);
  assert.deepEqual(pourLines({ method: 'v60' }), []);
  assert.deepEqual(pourLines({ method: 'french-press', pourLog: [{ t: 30, g: 500 }] }).map((p) => p.label), ['Pour 1']);
});
