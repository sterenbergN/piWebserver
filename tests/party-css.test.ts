import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

// Each wave appends its own block to party.css, and merging them has gone wrong: one merge lost a
// closing brace, and the browser then dropped every rule after it (all the Wave 2 comedy screens
// rendered unstyled). Type checks and lint don't read CSS, so this checks the braces.
test('party.css has balanced braces, so no block swallows the ones after it', () => {
  const css = readFileSync(new URL('../app/party/party.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let line = 1;
  for (const ch of css) {
    if (ch === '\n') line++;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, `an extra } near line ${line} (comments removed)`);
    }
  }
  assert.equal(depth, 0, 'a block is never closed');
  assert.ok(!/^(<{7}|={7}|>{7})/m.test(css), 'merge markers left in');
});
