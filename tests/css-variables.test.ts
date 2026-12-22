import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// A misspelt CSS variable fails quietly: the colour is just missing (a Loop Lab panel used
// var(--surface), which nothing defines, and had no background).

const files = (dir: string): string[] => fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(?:css|tsx?)$/.test(e.name) ? [`${dir}/${e.name}`] : []);

test('every CSS variable used without a fallback is defined somewhere', () => {
  const sources = ['app', 'components', 'lib'].flatMap(files).map((file) => ({ file, text: fs.readFileSync(path.join(process.cwd(), file), 'utf8') }));
  const all = sources.map((s) => s.text).join('\n');
  // In a stylesheet, a style object, next/font's `variable`, or set from code.
  const defined = new Set([...all.matchAll(/(--[\w-]+)['"`]?\]?\s*:/g), ...all.matchAll(/(?:setProperty\(|variable: |\[)['"](--[\w-]+)/g)].map((m) => m[1]));
  const missing = sources.flatMap(({ file, text }) => [...text.matchAll(/var\((--[\w-]+)\)/g)].filter((m) => !defined.has(m[1])).map((m) => `${file}: ${m[1]}`));
  assert.deepEqual(missing, []);
});
