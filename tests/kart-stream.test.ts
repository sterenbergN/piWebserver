import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '@/app/api/party/stream/kart/route';
import { partyEmitter } from '@/lib/party/emitter';

// A race froze on the TV and then fast-forwarded: while the connection was stalled every 30Hz tick
// queued up, and when it recovered the TV replayed the whole backlog. Only the newest tick matters.

const decoder = new TextDecoder();
const ticksIn = (text: string) => [...text.matchAll(/"t":(\d+)/g)].map((m) => Number(m[1]));

test('a backed-up kart stream skips to the newest tick instead of replaying the backlog', async () => {
  const abort = new AbortController();
  const res = await GET(new Request('http://localhost/api/party/stream/kart?roomCode=ZQXW&role=host', { signal: abort.signal }));
  const reader = res.body!.getReader();
  const channel = 'kart-tick-ZQXW';

  // Nobody reads for two seconds of race: 60 ticks arrive.
  for (let t = 1; t <= 60; t++) partyEmitter.emit(channel, JSON.stringify({ t }), t);
  const first = await reader.read();
  assert.deepEqual(ticksIn(decoder.decode(first.value)), [60], 'the first thing sent after the stall is the present');

  // Back to normal: each tick goes out as it comes.
  partyEmitter.emit(channel, JSON.stringify({ t: 61 }), 61);
  const next = await reader.read();
  assert.deepEqual(ticksIn(decoder.decode(next.value)), [61]);

  abort.abort();
  await reader.cancel();
  assert.equal(partyEmitter.listenerCount(channel), 0, 'closing the stream stops listening');
});

test('phones still get every third tick, newest first after a stall', async () => {
  const abort = new AbortController();
  const res = await GET(new Request('http://localhost/api/party/stream/kart?roomCode=ZQXP&role=player', { signal: abort.signal }));
  const reader = res.body!.getReader();
  for (let t = 1; t <= 10; t++) partyEmitter.emit('kart-tick-ZQXP', JSON.stringify({ t }), t);
  const first = await reader.read();
  assert.deepEqual(ticksIn(decoder.decode(first.value)), [9]);
  abort.abort();
  await reader.cancel();
});
