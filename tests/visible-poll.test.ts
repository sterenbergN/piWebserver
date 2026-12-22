import test from 'node:test';
import assert from 'node:assert/strict';
import { pollWhileVisible } from '../components/useVisiblePoll';

test('a poll stops while the tab is hidden and refreshes on return', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let listener: (() => void) | null = null;
  const page = {
    hidden: false,
    addEventListener: (_: string, fn: unknown) => { listener = fn as () => void; },
    removeEventListener: () => { listener = null; },
  };
  let loads = 0;
  const stop = pollWhileVisible(() => { loads++; }, 10_000, page as unknown as Document);
  assert.equal(loads, 1, 'at once');
  t.mock.timers.tick(20_000);
  assert.equal(loads, 3);

  page.hidden = true;
  listener!();
  t.mock.timers.tick(600_000);
  assert.equal(loads, 3, 'nothing while hidden');

  page.hidden = false;
  listener!();
  assert.equal(loads, 4, 'straight away on return');
  listener!();
  assert.equal(loads, 4, 'and only once');
  t.mock.timers.tick(10_000);
  assert.equal(loads, 5);

  stop();
  t.mock.timers.tick(60_000);
  assert.equal(loads, 5);
  assert.equal(listener, null);
});
