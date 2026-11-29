import test from 'node:test';
import { strict as assert } from 'node:assert';
import { clearPending, PENDING_MAX_AGE_MS, pendingKey, readPending, savePending } from './pending';

// Leaving the page while the AI was writing a meal plan threw the reply away. The page now
// remembers the job and picks it up on the next visit.

function memoryStore() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => { items.set(k, v); },
    removeItem: (k: string) => { items.delete(k); },
    size: () => items.size,
  };
}

test('a job started before leaving is found again on the same page and task', () => {
  const store = memoryStore();
  const key = pendingKey('meal-plan', '/recipes');
  savePending(store, key, { id: 'job-1', at: 1000 });
  assert.deepEqual(readPending(store, key, 2000), { id: 'job-1', at: 1000 });
  assert.equal(readPending(store, pendingKey('recipes', '/recipes'), 2000), null, 'another task doesn’t get it');
  clearPending(store, key);
  assert.equal(readPending(store, key, 2000), null);
});

test('an old or broken note is forgotten', () => {
  const store = memoryStore();
  const key = pendingKey('meal-plan', '/recipes');
  savePending(store, key, { id: 'job-1', at: 0 });
  assert.equal(readPending(store, key, PENDING_MAX_AGE_MS + 1), null);
  assert.equal(store.size(), 0, 'and cleared');
  store.setItem(key, '{not json');
  assert.equal(readPending(store, key, 0), null);
  assert.equal(readPending(null, key), null, 'no storage at all');
});
