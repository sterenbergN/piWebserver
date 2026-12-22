import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// The browser's own confirm(), prompt() and alert() look like a warning from another program, can't
// be styled, freeze the page, and don't show at all in some home-screen apps. The site has its own
// (components/SitePopup.tsx) and an Undo message (components/ui/toast.tsx).

const root = process.cwd();
const sources = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const file = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(file);
  return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [file] : [];
});

/** Calls that reach the browser's dialogs: by way of window, or bare in a file with no function of that name. */
export function nativeDialogs(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found = [...code.matchAll(/\b(?:window|globalThis|self)\??\.(confirm|prompt|alert)\s*\(/g)].map((m) => m[0]);
  for (const name of ['confirm', 'prompt', 'alert']) {
    if (!new RegExp(`(?<![.\\w])${name}\\s*\\(`).test(code)) continue;
    // Taken from useSitePopup() or props, or declared here.
    const own = new RegExp(`[{,]\\s*(?:\\w+:\\s*)?${name}\\s*[,}]|\\b(?:const|let|function)\\s+${name}\\b|^\\s*${name}\\??:|\\b${name}:\\s*[^,]+[,)]`, 'm').test(code);
    if (!own) found.push(`${name}(`);
  }
  return found;
}

test('nothing on the site opens the browser’s own confirm, prompt or alert', () => {
  const bad = [...sources('app'), ...sources('components')].flatMap((file) => nativeDialogs(fs.readFileSync(path.join(root, file), 'utf8')).map((call) => `${file}: ${call}`));
  assert.deepEqual(bad, [], 'use useSitePopup() or useToast()');
});

test('the scan tells the browser’s dialogs from the site’s', () => {
  assert.deepEqual(nativeDialogs("if (window.confirm('Sure?')) go();"), ['window.confirm(']);
  assert.deepEqual(nativeDialogs("onClick={() => { if (confirm('Sure?')) go(); }}"), ['confirm(']);
  assert.deepEqual(nativeDialogs("const n = prompt('Name', '');"), ['prompt(']);
  assert.deepEqual(nativeDialogs("const { confirm, popup } = useSitePopup();\nif (await confirm({ message: 'Sure?' })) go();"), []);
  assert.deepEqual(nativeDialogs("await popup.confirm({ message: 'Sure?' })"), []);
  assert.deepEqual(nativeDialogs('// window.confirm() blocks the page'), []);
});
