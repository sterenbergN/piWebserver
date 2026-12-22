import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeConfirmer, normaliseRead } from './scanner';

test('the self-hosted ZXing .wasm is byte-for-byte the installed package’s', () => {
  const served = readFileSync('public/vendor/zxing/zxing_reader.wasm');
  // Looked up as Node would, so it's found from a git worktree too (its node_modules is the main checkout's).
  const installed = readFileSync(createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm'));
  assert.ok(served.equals(installed), 'copy node_modules/zxing-wasm/dist/reader/zxing_reader.wasm to public/vendor/zxing/ again');
});

test('a read counts only when it repeats', () => {
  const confirm = makeConfirmer();
  assert.equal(confirm('0016000275287'), null);
  assert.equal(confirm('0016000275287'), '0016000275287');
  const c2 = makeConfirmer();
  assert.equal(c2('a'), null);
  assert.equal(c2('b'), null);
  assert.equal(c2(null), null);
  assert.equal(c2('b'), null);
});

test('reads are normalised to a GTIN-13, and bad check digits are dropped', () => {
  assert.equal(normaliseRead('016000275287'), '0016000275287');
  assert.equal(normaliseRead('016000275288'), null);
  assert.equal(normaliseRead('hello'), null);
});
