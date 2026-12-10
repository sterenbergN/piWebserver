import test from 'node:test';
import { strict as assert } from 'node:assert';
import { normalizeCoffee, type Brew } from './model';
import { suggestNext } from './suggest';

const now = new Date(2026, 11, 10, 9);
let n = 0;
const brew = (over: Partial<Brew>): Brew => ({ id: `b${++n}`, at: new Date(2026, 11, 9, 8, -n).toISOString(), method: 'v60', dose: 15, water: 240, grindSetting: '24 clicks', grinderId: 'g', waterTemp: 94, bloomWater: 40, bloomTime: 40, brewTime: 180, tasteNotes: [], ...over });
const dataWith = (brews: Brew[], extra: Record<string, unknown> = {}) => normalizeCoffee({ equipment: [{ id: 'g', kind: 'grinder', name: 'C40' }], beans: [{ id: 'e', name: 'Guji' }], brews, ...extra });

test('with nothing logged it offers a starting recipe', () => {
  const s = suggestNext(dataWith([]), { method: 'chemex', now });
  assert.equal(s.length, 1);
  assert.equal(s[0].id, 'start');
  assert.match(s[0].why, /30 g of coffee to 500 g of water/);
});

test('sour means grind finer, with a concrete step, even before there is enough data', () => {
  const s = suggestNext(dataWith([brew({ tasteNotes: ['sour', 'thin'], rating: 2.5 })]), { method: 'v60', now });
  const fix = s.find((x) => x.id === 'under')!;
  assert.equal(fix.tone, 'fix');
  assert.equal(fix.draft?.grindSetting, '22 clicks');
  assert.match(fix.why, /sour/);
  assert.match(fix.why, /hotter \(94°C → 96°C\)/);
  const weak = s.find((x) => x.id === 'weak')!;
  assert.equal(weak.draft?.water, 225, '1:16.0 becomes 1:15.0');
  assert.ok(s.some((x) => x.id === 'more-data'), 'says there is not enough data to compare yet');
  assert.ok(s.findIndex((x) => x.tone === 'fix') < s.findIndex((x) => x.id === 'more-data'), 'fixes come first');
});

test('bitter means coarser, and the grinder’s direction is respected', () => {
  const data = dataWith([brew({ tasteNotes: ['bitter'], rating: 2 })], { equipment: [{ id: 'g', kind: 'grinder', name: 'Ode', higherIsFiner: true }] });
  const fix = suggestNext(data, { method: 'v60', now }).find((x) => x.id === 'over')!;
  assert.equal(fix.draft?.grindSetting, '22 clicks', 'on a grinder where higher is finer, coarser is lower');
});

test('suggested temperatures and ratios stay in the method’s range', () => {
  const s = suggestNext(dataWith([brew({ tasteNotes: ['sour'], waterTemp: 100, grindSetting: 'fine' })]), { method: 'v60', now });
  const fix = s.find((x) => x.id === 'under')!;
  assert.doesNotMatch(fix.why, /102/);
  assert.equal(fix.draft?.waterTemp, 100);
  const esp = suggestNext(dataWith([brew({ method: 'espresso', dose: 18, water: 54, tasteNotes: ['heavy'], grindSetting: '3' })]), { method: 'espresso', now });
  assert.equal(esp.find((x) => x.id === 'strong'), undefined, 'already at the top of the espresso range (1:3)');
});

test('espresso advice talks about the shot, not bloom or water temperature steps', () => {
  const s = suggestNext(dataWith([brew({ method: 'espresso', dose: 18, water: 36, brewTime: 20, tasteNotes: ['sour'], grindSetting: '2.5' })]), { method: 'espresso', now });
  const fix = s.find((x) => x.id === 'under')!;
  assert.equal(fix.draft?.grindSetting, '2.3');
  assert.match(fix.why, /longer shot \(36 g → 41 g out\)/);
  assert.ok(!s.some((x) => x.id === 'bloom'));
});

test('with enough rated brews it points back to the best one and to where ratings cluster', () => {
  const brews = [
    brew({ rating: 3, water: 270 }), // newest: 1:18
    brew({ rating: 4.5, water: 240, grindSetting: '22 clicks' }),
    brew({ rating: 4.5, water: 240 }),
    brew({ rating: 3, water: 270 }),
    brew({ rating: 2.5, water: 270 }),
  ];
  const s = suggestNext(dataWith(brews), { method: 'v60', beanId: undefined, now });
  const best = s.find((x) => x.id === 'best')!;
  assert.equal(best.draft?.grindSetting, '22 clicks', 'the newest of the top-rated brews');
  const ratio = s.find((x) => x.id === 'cluster-ratio')!;
  assert.match(ratio.title, /1:16\.0/);
  assert.equal(ratio.draft?.water, 240);
  assert.ok(!s.some((x) => x.id === 'more-data'));
});

test('three great brews in a row: dialed in', () => {
  const s = suggestNext(dataWith([brew({ rating: 5 }), brew({ rating: 4.5 }), brew({ rating: 5 })]), { method: 'v60', now });
  assert.ok(s.some((x) => x.id === 'dialed' && x.tone === 'good'));
});

test('freshness and a weak bloom get a note', () => {
  const data = dataWith([brew({ beanId: 'e', bloomWater: 15 })], { beans: [{ id: 'e', name: 'Guji', roastDate: '2026-12-08' }] });
  const s = suggestNext(data, { method: 'v60', beanId: 'e', now, limit: 10 });
  assert.ok(s.some((x) => x.id === 'fresh'));
  assert.equal(s.find((x) => x.id === 'bloom')?.draft?.bloomWater, 38);
});

test('a brew time far outside the method’s range is pointed out', () => {
  const s = suggestNext(dataWith([brew({ brewTime: 400 })]), { method: 'v60', now });
  assert.match(s.find((x) => x.id === 'time-range')!.title, /6:40 is long/);
});
