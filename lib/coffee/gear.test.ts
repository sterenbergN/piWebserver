import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  applyCoffeeAction, brewDefaults, capacityProblem, cleanBean, cleanBrew, cleanEquipment, describeScale, emptyCoffee, filterForBrewer,
  configureMethods, filtersFor, formatGrind, grinderStep, grindNumber, grindSettings, hasField, methodInfo, methodList, normalizeCoffee, recipeOf,
  roastOf, roastText, shiftGrind, type CoffeeData,
} from './model';
import { brewFromForm, closePour, editPour, formFrom, formProblem, pourFields, pourLines, pourTargets, timerResult } from './form';
import { bestRecipes, pourSteps, ratioPoints } from './stats';
import { suggestNext } from './suggest';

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
  const espresso = formFrom({ method: 'espresso', dose: 18, water: 36 }, { id: 'e', at: new Date('2026-12-02T08:00:00Z'), unit: 'C' });
  assert.equal(brewFromForm({ ...espresso, rinsed: true }, 'C').rinsed, undefined, 'no paper filter to rinse');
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

test('pours can be changed, added and removed after the brew, in time order (TpeHN0H6)', () => {
  const log = [{ t: 40, g: 45 }, { t: 90, g: 150 }];
  assert.deepEqual(editPour(log, 1, '1:45', '160'), [{ t: 40, g: 45 }, { t: 105, g: 160 }], 'change a time and weight');
  assert.deepEqual(editPour(log, 2, '2:30', '250'), [...log, { t: 150, g: 250 }], 'add one at the end');
  assert.deepEqual(editPour(log, 2, '0:20', ''), [{ t: 20 }, ...log], 'an earlier one goes first, without a weight');
  assert.equal(editPour(log, 0, 'soon', '45'), log, 'a time that does not read changes nothing');
  assert.deepEqual(log, [{ t: 40, g: 45 }, { t: 90, g: 150 }], 'the old log is left alone');
  // Changing the log refills the bloom and the number of pours, as the timer does.
  assert.deepEqual(pourFields({ method: 'v60' }, [{ t: 35, g: 50 }, { t: 90 }, { t: 130 }]), {
    pourLog: [{ t: 35, g: 50 }, { t: 90 }, { t: 130 }], bloomTime: '35', bloomWater: '50', pours: '2',
  });
});

test('a café coffee keeps what is known and stays out of the recipe stats (MCP1Ot0Q)', () => {
  const at = new Date('2026-12-03T15:00:00Z');
  const form = { ...formFrom({ method: 'v60', dose: 15, water: 250, grinderId: 'comandante' }, { id: 'cafe1', at, unit: 'C' }), cafe: true, place: ' Blue Door ', rating: 4.5, tasteNotes: ['berry'] };
  assert.equal(formProblem({ ...form, dose: '', water: '' }), '', 'no weights needed');
  const raw = brewFromForm(form, 'C');
  assert.equal(raw.dose, undefined, 'the hidden recipe is not saved');
  assert.equal(raw.grinderId, undefined);
  const brew = cleanBrew(raw);
  assert.ok(brew, 'a café coffee without weights is kept');
  assert.deepEqual([brew.cafe, brew.place, brew.dose, brew.water, brew.rating], [true, 'Blue Door', 0, 0, 4.5]);
  assert.equal(cleanBrew({ ...raw, cafe: false }), null, 'a home brew still needs its weights');
  assert.equal(formFrom(brew, { id: 'x', at, unit: 'C' }).dose, '', 'an unknown dose reads as blank, not 0');

  const home = { id: 'home1', at: '2026-12-02T08:00:00.000Z', method: 'v60' as const, dose: 15, water: 250, tasteNotes: [], rating: 3 };
  const data = { ...emptyCoffee(), brews: [brew, home] };
  assert.equal(brewDefaults(data, { method: 'v60' }).dose, 15, 'the next brew follows the last home brew');
  assert.deepEqual(ratioPoints(data.brews).map((p) => p.id), ['home1']);
  assert.deepEqual(bestRecipes(data).map((r) => r.brew.id), ['home1']);
  assert.ok(suggestNext(data, { method: 'v60', now: at }).every((s) => !s.why.includes(' 0 g')));
});

test('beans keep a photo and the roast they look, beside the bag’s (axSvcDw0)', () => {
  const data: CoffeeData = { ...emptyCoffee(), beans: [] };
  applyCoffeeAction(data, { type: 'save-bean', bean: { id: 'bean1', name: 'House', roaster: 'X', roastLevel: 'medium', actualRoast: 'medium-dark', photo: 'photo1' } });
  assert.deepEqual([data.beans[0].roastLevel, data.beans[0].actualRoast, data.beans[0].photo], ['medium', 'medium-dark', 'photo1']);
  assert.equal(roastText(data.beans[0]), 'medium-dark (bag says medium)');
  assert.equal(roastText({ roastLevel: 'light', actualRoast: 'light' }), 'light');
  assert.equal(roastText({ actualRoast: 'dark' }), 'dark');
  assert.equal(roastOf(data.beans[0]), 'medium-dark');
  // A replaced or deleted bean photo is cleaned up, unless something still shows it.
  const swap = applyCoffeeAction(data, { type: 'save-bean', bean: { ...data.beans[0], photo: 'photo2' } });
  assert.deepEqual(swap.orphanedPhotos, ['photo1']);
  data.brews.push({ id: 'b1', at: '2026-12-01T08:00:00.000Z', method: 'v60', dose: 15, water: 250, tasteNotes: [], photo: 'photo2' });
  data.brews = [];
  assert.deepEqual(applyCoffeeAction(data, { type: 'remove-bean', id: 'bean1' }).orphanedPhotos, ['photo2']);
  // A brew photo stays while a bean shows the same picture.
  const shared: CoffeeData = { ...emptyCoffee(), beans: [{ id: 'bean2', name: 'B', roaster: '', photo: 'p3' }], brews: [{ id: 'b2', at: '2026-12-01T08:00:00.000Z', method: 'v60', dose: 15, water: 250, tasteNotes: [], photo: 'p3' }] };
  assert.deepEqual(applyCoffeeAction(shared, { type: 'remove-brew', id: 'b2' }).orphanedPhotos, []);
});

test('your own methods, and changes to the built-in ones (NW4PTxTI, _zHvBVAV)', () => {
  const data = gear();
  const at = new Date('2026-12-04T08:00:00Z');
  // Siphon and the Hario Switch come built in.
  assert.equal(methodInfo('siphon').label, 'Siphon');
  assert.ok(methodInfo('switch').fields.includes('drawdown'));
  // A drip machine has a setting rather than a kettle, scale or temperature.
  assert.deepEqual([hasField('drip', 'kettle'), hasField('drip', 'temp'), hasField('drip', 'setting')], [false, false, true]);
  assert.deepEqual(methodInfo('drip').settings, ['Normal', 'Bold']);

  // One's own method: a name, how it brews, and the fields it asks for.
  applyCoffeeAction(data, { type: 'save-method', method: { id: 'm-fpfilter', label: '  French press, then filtered ', kind: 'immersion', fields: ['grind', 'kettle', 'filter', 'bogus', 'temp'] } });
  assert.deepEqual(data.methods, [{ id: 'm-fpfilter', label: 'French press, then filtered', kind: 'immersion', fields: ['grind', 'kettle', 'filter', 'temp'] }]);
  const own = methodInfo('m-fpfilter', data.methods);
  assert.deepEqual([own.label, own.own, own.timeLabel, own.preset.dose], ['French press, then filtered', true, 'Steep time', 20], 'ranges and preset from the kind it brews like');
  assert.ok(methodList({ list: data.methods }).some((m) => m.id === 'm-fpfilter'));
  assert.equal(methodList({ list: data.methods }).at(-1)!.id, 'other', 'Other stays last');
  assert.throws(() => applyCoffeeAction(data, { type: 'save-method', method: { id: 'm-nameless', kind: 'immersion' } }), /needs a name/);
  assert.throws(() => applyCoffeeAction(data, { type: 'save-method', method: { id: 'kettle', label: 'X' } }), /needs a name/, 'not a method id');

  // A brew of it is kept; the form saves only what the method shows.
  configureMethods(data.methods);
  try {
    const form = { ...formFrom({ method: 'm-fpfilter', dose: 30, water: 500 }, { id: 'b9', at, unit: 'C' }), scaleId: 'acaia', temp: '95', bloomWater: '60' };
    const raw = brewFromForm(form, 'C');
    assert.deepEqual([raw.scaleId, raw.waterTemp, raw.bloomWater], [undefined, 95, undefined], 'no scale or bloom on this method');
    applyCoffeeAction(data, { type: 'save-brew', brew: raw });
    assert.equal(data.brews[0].method, 'm-fpfilter');
    // A drip brew keeps its machine setting.
    const drip = brewFromForm({ ...formFrom({ method: 'drip', dose: 55, water: 1000 }, { id: 'd1', at, unit: 'C' }), setting: 'Bold', temp: '93' }, 'C');
    assert.deepEqual([drip.setting, drip.waterTemp], ['Bold', undefined]);
    assert.equal(cleanBrew(drip)!.setting, 'Bold');

    // Changing a built-in: drip gets a temperature back; its settings are the person's.
    applyCoffeeAction(data, { type: 'save-method', method: { id: 'drip', fields: ['grind', 'filter', 'setting', 'temp'], settings: ['Light', 'Bold', 'Bold'] } });
    configureMethods(data.methods);
    assert.ok(hasField('drip', 'temp'));
    assert.deepEqual(methodInfo('drip').settings, ['Light', 'Bold']);
    // Resetting puts it back.
    applyCoffeeAction(data, { type: 'remove-method', id: 'drip' });
    configureMethods(data.methods);
    assert.equal(hasField('drip', 'temp'), false);

    // A used method of one's own is hidden, not deleted; an unused one goes.
    applyCoffeeAction(data, { type: 'remove-method', id: 'm-fpfilter' });
    assert.equal(data.methods.find((m) => m.id === 'm-fpfilter')?.hidden, true);
    assert.ok(!methodList({ list: data.methods }).some((m) => m.id === 'm-fpfilter'));
    assert.ok(methodList({ list: data.methods, hidden: true }).some((m) => m.id === 'm-fpfilter'));
    applyCoffeeAction(data, { type: 'save-method', method: { id: 'm-unused', label: 'Unused' } });
    applyCoffeeAction(data, { type: 'remove-method', id: 'm-unused' });
    assert.ok(!data.methods.some((m) => m.id === 'm-unused'));
  } finally {
    configureMethods([]);
  }
  // Stored data keeps the methods, and a brewer can be one of one's own.
  const stored = normalizeCoffee(JSON.parse(JSON.stringify({ ...data, equipment: [{ id: 'pot', kind: 'brewer', name: 'Pot', method: 'm-fpfilter' }] })));
  assert.equal(stored.methods.length, 1);
  assert.equal(stored.equipment[0].method, 'm-fpfilter');
});

// VjgW5586: the timer marks when each pour starts as well as when it stops, so the log
// shows the time spent pouring and the rest between pours.
test('a pour keeps when it started as well as when it stopped (VjgW5586)', () => {
  // The first pour begins with the clock; a start can't fall before the last pour stopped or after this one.
  let log = closePour([], 0, 12, 50);
  log = closePour(log, 40, 55);
  log = closePour(log, 30, 90, 250);
  log = closePour(log, 200, 120);
  assert.deepEqual(log, [{ start: 0, t: 12, g: 50 }, { start: 40, t: 55 }, { start: 55, t: 90, g: 250 }, { start: 120, t: 120 }]);
  assert.deepEqual(closePour([{ t: 30 }], null, 60), [{ t: 30 }, { t: 60 }], 'no start known');

  // Stored and cleaned with the brew; a start after the stop is dropped.
  const b = cleanBrew({ id: 'p1', at: new Date().toISOString(), method: 'v60', dose: 15, water: 250, tasteNotes: [], pourLog: [{ start: 0, t: 12, g: 50 }, { start: 99, t: 60 }, { start: '45', t: 80 }] });
  assert.deepEqual(b?.pourLog, [{ start: 0, t: 12, g: 50 }, { t: 60 }, { start: 45, t: 80 }]);

  // The bloom lasts until the next pour begins, not until the bloom pour stopped.
  assert.equal(pourFields({ method: 'v60' }, [{ start: 0, t: 12, g: 50 }, { start: 45, t: 70 }]).bloomTime, '45');
  assert.equal(pourFields({ method: 'v60' }, [{ t: 40, g: 50 }, { t: 90 }]).bloomTime, '40', 'older logs as before');

  // The log line says how long each pour took and how long it sat before it.
  assert.deepEqual(pourLines({ method: 'v60', pourLog: [{ start: 0, t: 12, g: 50 }, { start: 45, t: 70, g: 150 }, { t: 100 }] }), [
    { label: 'Bloom', at: '0:00–0:12', takes: '12s', grams: '50 g', pouring: '12s' },
    { label: 'Pour 1', at: '0:45–1:10', takes: '58s', grams: '150 g', pouring: '25s', rested: '33s' },
    { label: 'Pour 2', at: '1:40', takes: '30s' },
  ]);

  // Changing a pour's end afterwards keeps its start while it still comes first.
  assert.deepEqual(editPour([{ start: 45, t: 70 }], 0, '1:20', ''), [{ start: 45, t: 80 }]);
  assert.deepEqual(editPour([{ start: 45, t: 70 }], 0, '0:30', ''), [{ t: 30 }]);

  // Next time, the guided brew shows when each pour started last time, and stats average the pouring.
  const again = formFrom({ method: 'v60', dose: 15, water: 250, pourLog: [{ start: 0, t: 12, g: 50 }, { start: 45, t: 70, g: 250 }] }, { id: 'n', at: new Date(), unit: 'C' });
  assert.deepEqual(pourTargets(again).map((p) => p.start), [0, 45]);
  const at = new Date().toISOString();
  const { steps } = pourSteps([
    { id: 'a', at, method: 'v60', dose: 15, water: 250, tasteNotes: [], pourLog: [{ start: 0, t: 10 }, { start: 40, t: 70 }] },
    { id: 'b', at, method: 'v60', dose: 15, water: 250, tasteNotes: [], pourLog: [{ start: 0, t: 14 }, { t: 80 }] },
  ], 'v60');
  assert.deepEqual(steps.map((s) => s.pouring), [12, 30]);
});

// eiCaroqK: the starts were saved, but the log, the brew's own sheet and Stats only showed the stops.
test('when each pour started and stopped shows in the stats, and can be changed afterwards (eiCaroqK)', () => {
  const at = new Date().toISOString();
  const brews = [
    { id: 'a', at, method: 'v60' as const, dose: 15, water: 250, rating: 4.5, tasteNotes: [], pourLog: [{ start: 0, t: 10, g: 50 }, { start: 40, t: 70, g: 250 }] },
    { id: 'b', at, method: 'v60' as const, dose: 15, water: 250, tasteNotes: [], pourLog: [{ start: 0, t: 14, g: 50 }, { start: 50, t: 74, g: 250 }] },
  ];
  const step = { label: 'Pour 1', count: 2, startsAt: 45, endsAt: 72, takes: 60, pouring: 27, rest: 33, grams: 250, bestEndsAt: 70 };
  assert.deepEqual(pourSteps(brews, 'v60').steps[1], step);
  assert.equal(pourSteps(brews, 'v60').steps[0].rest, undefined, 'nothing to rest from before the first pour');
  // A brew from before the timer marked starts would put the average stop out of step with the start.
  const old = { id: 'c', at, method: 'v60' as const, dose: 15, water: 250, tasteNotes: [], pourLog: [{ t: 40 }, { t: 200 }] };
  assert.deepEqual(pourSteps([...brews, old], 'v60').steps[1], { ...step, count: 3 });

  const log = [{ start: 0, t: 12, g: 50 }, { t: 70, g: 150 }];
  assert.deepEqual(editPour(log, 1, '1:10', '150', '0:45'), [log[0], { t: 70, g: 150, start: 45 }], 'a start added by hand');
  assert.deepEqual(editPour(log, 0, '0:12', '50', ''), [{ t: 12, g: 50 }, log[1]], 'and taken off');
  assert.equal(editPour(log, 1, '1:10', '150', '1:20'), log, 'a start after the stop is ignored');
  assert.equal(editPour(log, 1, '1:10', '150', 'soon'), log);
});
