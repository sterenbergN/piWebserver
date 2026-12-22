import assert from 'node:assert/strict';
import test from 'node:test';
import { nextTab } from './tabs';

test('arrow keys move along the tabs and round the ends', () => {
  assert.equal(nextTab('arrowright', 0, 4), 1);
  assert.equal(nextTab('arrowright', 3, 4), 0);
  assert.equal(nextTab('arrowleft', 0, 4), 3);
  assert.equal(nextTab('home', 2, 4), 0);
  assert.equal(nextTab('end', 0, 4), 3);
  assert.equal(nextTab('enter', 0, 4), null, 'any other key is the page’s');
  assert.equal(nextTab('arrowright', -1, 4), 0, 'none picked yet');
  assert.equal(nextTab('arrowright', 0, 0), null);
});
