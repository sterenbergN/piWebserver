import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Party rooms were saved with a bare temp-file rename. Windows refuses to replace a file
// while something is reading it (EPERM), and live streams read a room all the time, so a
// save could be lost: Clue Crew's "the AI gave up" never landed and its test timed out.
// writeJsonAtomic retries that rename; the party's own files must go through it.

for (const file of ['engine.ts', 'prompts.ts']) {
  test(`lib/party/${file} saves through writeJsonAtomic, not its own rename`, () => {
    const source = readFileSync(path.join(process.cwd(), 'lib', 'party', file), 'utf-8');
    assert.ok(!/\bfs\.rename\(/.test(source), 'a bare fs.rename is back');
    assert.match(source, /writeJsonAtomic\(/);
  });
}
