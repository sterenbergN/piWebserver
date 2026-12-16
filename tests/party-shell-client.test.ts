import test from 'node:test';
import { strict as assert } from 'node:assert';
import { isStreamStale, sendWithRetry, STREAM_STALE_MS } from '../components/party/usePartyStream';

test('the auto-advance fallback retries a failed send instead of giving up after one', async () => {
  const results = [false, false, true];
  let calls = 0;
  const ok = await sendWithRetry(async () => results[calls++], { wait: async () => {} });
  assert.equal(ok, true);
  assert.equal(calls, 3);

  let thrown = 0;
  assert.equal(await sendWithRetry(async () => { thrown++; throw new Error('offline'); }, { attempts: 2, wait: async () => {} }), false);
  assert.equal(thrown, 2, 'a network error counts as a failed try');

  let moved = 0;
  assert.equal(await sendWithRetry(async () => { moved++; return false; }, { isCurrent: () => moved < 1, wait: async () => {} }), false);
  assert.equal(moved, 1, 'stops once the phase has moved on');
});

test('a stream silent for two missed pings counts as dead', () => {
  assert.equal(isStreamStale(0, STREAM_STALE_MS - 1), false);
  assert.equal(isStreamStale(0, STREAM_STALE_MS + 1), true);
});
