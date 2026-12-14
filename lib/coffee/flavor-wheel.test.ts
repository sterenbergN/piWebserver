import test from 'node:test';
import { strict as assert } from 'node:assert';
import { FLAVOR_WHEEL, familyTags, pickedByFamily, WHEEL_SIGNALS } from './flavor-wheel';
import { BUILT_IN_TASTE_TAGS, cleanTag, cleanTags, tasteSignal } from './model';

test('every flavour on the wheel is a tag the brew log keeps as it is', () => {
  for (const family of FLAVOR_WHEEL) {
    for (const tag of familyTags(family)) {
      // The store cleans tags (lower case, no slashes, 24 characters): one that changed would never show as picked.
      assert.equal(cleanTag(tag), tag, `${family.id}: "${tag}"`);
      assert.ok(BUILT_IN_TASTE_TAGS.has(tag), `${tag} counts as built in, not one of the person's own`);
    }
  }
  const all = FLAVOR_WHEEL.flatMap(familyTags);
  assert.equal(new Set(all).size, all.length, 'no flavour is on the wheel twice');
  assert.equal(FLAVOR_WHEEL.length, 9, 'the nine families of the taster’s wheel');
});

test('wheel flavours are flavours, but the ones that say something about the extraction keep that', () => {
  assert.equal(tasteSignal('blueberry'), 'flavor');
  assert.equal(tasteSignal('dark chocolate'), 'flavor');
  assert.equal(tasteSignal('acrid'), 'over');
  assert.equal(tasteSignal('burnt'), 'over');
  // Where a tag is also in the Off and Good groups, they agree.
  assert.equal(tasteSignal('sour'), 'under');
  assert.equal(tasteSignal('bitter'), 'over');
  assert.equal(tasteSignal('sweet'), 'good');
  assert.ok(WHEEL_SIGNALS.has('brown sugar'));
  // Tags from before the wheel still read the same.
  assert.equal(tasteSignal('chocolatey'), 'flavor');
});

test('each family counts what is picked in it, at any level', () => {
  const counts = pickedByFamily(['fruity', 'berry', 'blueberry', 'lemon', 'hazelnut', 'my own note']);
  assert.equal(counts.get('fruity'), 4);
  assert.equal(counts.get('nutty'), 1);
  assert.equal(counts.get('sweet'), 0);
  assert.deepEqual(cleanTags(['Dark Chocolate', 'brown sugar']), ['dark chocolate', 'brown sugar']);
});
