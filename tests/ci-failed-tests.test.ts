// A build that failed on GitHub only said "exit code 1", twice, while every test passed on the dev PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const load = () => import('../scripts/ci-failed-tests.mjs') as Promise<{ failedTests(o: string): { name: string; detail: string }[]; annotations(o: string): string[] }>;
const failure = (n: number, name: string, indent = '', type = 'testCodeFailure') =>
  [`not ok ${n} - ${name}`, '  ---', '  duration_ms: 1', `  failureType: '${type}'`, '  error: |-', '    100% wrong', '  ...'].map((l) => indent + l).join('\n');

test('each failing test is named with its error, and a group isn’t listed on top of the test inside it', async () => {
  const { annotations, failedTests } = await load();
  const output = ['ok 1 - fine', '  ---', '  ...', failure(1, 'inner: a, b', '    '), failure(2, 'group', '', 'subtestsFailed'), failure(3, 'last'), 'not ok 4 - later # TODO', '# fail 2'].join('\n');
  assert.deepEqual(failedTests(output).map((f) => f.name), ['inner: a, b', 'last']);
  const [first] = annotations(output);
  assert.match(first, /^::error title=inner%3A a%2C b::/);
  assert.match(first, /100%25 wrong$/);
  assert.ok(!first.includes('\n'), 'GitHub reads one line at a time');
});

test('a run that stopped early shows how it ended, and a long list is cut to what GitHub shows', async () => {
  const { annotations } = await load();
  assert.match(annotations('npm error\nCannot find module x\n')[0], /title=Tests stopped::npm error%0ACannot find module x$/);
  const many = annotations(Array.from({ length: 14 }, (_, i) => failure(i, `t${i}`)).join('\n'));
  assert.equal(many.length, 10);
  assert.match(many[9], /title=14 tests failed::t9%0A.*t13$/);
});

test('the build still fails when the tests do, though their output goes through tee', () => {
  const yml = fs.readFileSync('.github/workflows/release.yml', 'utf8').replace(/\r\n/g, '\n');
  assert.match(yml, /id: test\n\s+shell: bash[^\n]*\n\s+run: npm test 2>&1 \| tee/, 'bash named outright turns pipefail on');
});
