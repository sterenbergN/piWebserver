import test from 'node:test';
import { strict as assert } from 'node:assert';
import { brewFromForm, formFrom, formProblem, formRatio, toLocalInput } from './form';
import { cleanBrew, presetDraft, type Brew } from './model';

test('a saved brew round-trips through the form unchanged', () => {
  const brew: Brew = {
    id: 'b1', at: new Date(2026, 11, 10, 8, 15).toISOString(), method: 'v60', grinderId: 'g', beanId: 'e', grindSetting: '22 clicks',
    dose: 15, water: 250, waterTemp: 94, bloomWater: 40, bloomTime: 45, pours: 3, brewTime: 185, drawdown: 30, tds: 1.35,
    rating: 4.5, tasteNotes: ['sweet'], notes: 'nice', photo: 'p1',
  };
  const form = formFrom(brew, { id: 'other', at: new Date(), unit: 'C' });
  assert.equal(form.id, 'b1');
  assert.equal(form.brewTime, '3:05');
  assert.equal(form.at, '2026-12-10T08:15');
  assert.deepEqual(cleanBrew(brewFromForm(form, 'C')), brew);
});

test('°F is shown and read back as °C', () => {
  const form = formFrom(presetDraft('v60'), { id: 'n', at: new Date(2026, 0, 1), unit: 'F' });
  assert.equal(form.temp, '201');
  assert.equal(form.id, 'n');
  assert.equal(form.rating, undefined);
  assert.equal(brewFromForm({ ...form, temp: '200' }, 'F').waterTemp, 93.5);
});

test('cold brew times are hours in the form', () => {
  const form = formFrom(presetDraft('cold-brew'), { id: 'n', at: new Date(), unit: 'C' });
  assert.equal(form.brewTime, '16');
  assert.equal(brewFromForm({ ...form, brewTime: '18' }, 'C').brewTime, 18 * 3600);
});

test('the form says what is missing, and shows the ratio as it is typed', () => {
  const form = formFrom(presetDraft('espresso'), { id: 'n', at: new Date(), unit: 'C' });
  assert.equal(formProblem(form), '');
  assert.equal(formProblem({ ...form, dose: '' }), 'Add how much coffee went in.');
  assert.equal(formProblem({ ...form, water: '0' }), 'Add the yield.');
  assert.equal(formRatio({ dose: '18', water: '36' }), 2);
  assert.equal(formRatio({ dose: '', water: '36' }), 0);
  assert.equal(toLocalInput(new Date(2026, 1, 3, 4, 5)), '2026-02-03T04:05');
});
