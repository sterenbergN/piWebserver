// After a failed `npm test` on GitHub: puts each failing test, with its error, on the run's page.
// Without it the page only says "exit code 1", and the log is hidden from anyone not signed in.
// node scripts/ci-failed-tests.mjs <file with the test output>
import fs from 'node:fs';

/** GitHub shows ten per step, so that's all that's worth sending. */
const MOST = 10;
const escape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeTitle = (s) => escape(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function failedTests(output) {
  const lines = output.split(/\r?\n/);
  const failed = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)not ok \d+ - (.*)$/.exec(lines[i]);
    if (!m || /# (TODO|SKIP)\b/.test(m[2])) continue;
    const end = lines.indexOf(`${m[1]}  ...`, i);
    const detail = lines.slice(i + 1, end < 0 ? i + 40 : end).map((l) => l.slice(m[1].length)).join('\n');
    // A group fails because a test inside it did: that one has already been listed.
    if (!/failureType: 'subtestsFailed'/.test(detail)) failed.push({ name: m[2], detail });
  }
  return failed;
}

export function annotations(output) {
  const failed = failedTests(output);
  // Stopped before it got that far (a crash, a missing package): the end of the output says why.
  if (!failed.length) return [`::error title=Tests stopped::${escape(output.trimEnd().split(/\r?\n/).slice(-30).join('\n'))}`];
  const shown = failed.slice(0, failed.length > MOST ? MOST - 1 : MOST).map((f) => `::error title=${escapeTitle(f.name)}::${escape(f.detail.slice(0, 3000))}`);
  if (failed.length > MOST) shown.push(`::error title=${failed.length} tests failed::${escape(failed.slice(MOST - 1).map((f) => f.name).join('\n'))}`);
  return shown;
}

if (process.argv[1]?.endsWith('ci-failed-tests.mjs')) console.log(annotations(fs.readFileSync(process.argv[2], 'utf8')).join('\n'));
