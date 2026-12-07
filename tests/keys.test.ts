import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { lowerKey } from '@/lib/keys';

// Picking a Chrome autofill suggestion fires a keydown with no `key`. The site-wide shortcut
// handler called e.key.toLowerCase() on every keydown and threw ("reading 'toLowerCase'") on /study/add.

test('lowerKey copes with a keydown that has no key', () => {
  assert.equal(lowerKey({}), '');
  assert.equal(lowerKey({ key: undefined }), '');
  assert.equal(lowerKey({ key: 'K' }), 'k');
});

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

test('no key handler lower-cases e.key directly', () => {
  const offenders = ['app', 'components', 'lib']
    .flatMap((dir) => sourceFiles(path.join(process.cwd(), dir)))
    .filter((file) => !file.endsWith(path.join('lib', 'keys.ts')))
    .filter((file) => /\b(e|ev|event)\.key\.toLowerCase\(\)/.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(process.cwd(), file));
  assert.deepEqual(offenders, [], 'use lowerKey(e) from lib/keys instead');
});
