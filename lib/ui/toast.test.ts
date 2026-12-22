import assert from 'node:assert/strict';
import test from 'node:test';
import { createToastStore, toastTime } from './toast';

test('one message at a time: a new one takes the place of the last', () => {
  const store = createToastStore();
  let told = 0;
  const stop = store.subscribe(() => { told++; });
  const first = store.show('Copied.');
  const second = store.show('Deleted the grinder.', { action: { label: 'Undo', run: () => {} } });
  assert.equal(store.get()?.message, 'Deleted the grinder.');
  store.hide(first);
  assert.equal(store.get()?.id, second, 'the first one’s timer can’t close the second');
  store.hide(second);
  assert.equal(store.get(), null);
  assert.equal(told, 3);
  stop();
  store.show('Nobody listening');
  assert.equal(told, 3);
});

test('a message stays longer when there’s a button to reach, or more to read', () => {
  assert.equal(toastTime('Saved.', false), 4000);
  assert.ok(toastTime('Saved.', true) >= 8000);
  assert.ok(toastTime('x'.repeat(100), false) > 4000);
  assert.ok(toastTime('x'.repeat(1000), true) <= 13_000, 'but it does go');
});
