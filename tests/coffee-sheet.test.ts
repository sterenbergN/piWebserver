import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// The coffee brew sheet "wasn't sized for iPhones" (ticket M6oUrHFG). Two iPhone-only causes:
// Safari zooms the page in when you tap a field whose text is under 16px (the "add a taste note"
// and new-gear boxes were 14px) and stays zoomed, and the sheet sat at the bottom of the layout
// viewport, behind the keyboard, instead of above it.

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('every field in a coffee sheet is at least 16px on touch screens', () => {
  const css = read('components/coffee/coffee.css');
  const coarse = [...css.matchAll(/@media\s*\(pointer:\s*coarse\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n');
  const rule = coarse.match(/([^{}]+)\{([^}]*)\}/g)?.find((r) => /font-size:\s*16px/.test(r)) ?? '';
  for (const field of ['input', 'select', 'textarea']) {
    assert.match(rule, new RegExp(`\\.cf-overlay ${field}\\b`), `.cf-overlay ${field} gets 16px on touch screens`);
  }
});

test('the coffee sheet follows the visible part of the screen, above the iPhone keyboard', () => {
  const src = read('components/ui/useSheet.ts');
  const hook = src.slice(src.indexOf('export function useVisibleViewport'), src.indexOf('* Everything a sheet does'));
  assert.match(hook, /window\.visualViewport/);
  assert.match(hook, /nextSheetFit\(/, 'size it with nextSheetFit, which never scrolls on iOS caret moves');
  // Every full-screen coffee overlay uses it: the sheets and the guided brew.
  assert.match(src.slice(src.indexOf('export function useSheet')), /useVisibleViewport\(overlay, panel\)/);
  for (const [name, code] of [['Sheet', read('components/coffee/ui.tsx')], ['BrewGuide', read('components/coffee/BrewGuide.tsx')]]) {
    assert.match(code, /useSheet\(\{ overlay, panel/, name);
    assert.match(code, /ref=\{overlay\}/, name);
  }
});

// lQwfrntK: on Stats, "By beans" ran out of its card with a long bean name. The table's
// automatic layout sized it to the one-line name; a fixed layout keeps it inside and cuts
// the name with "…".
test('the coffee stats tables keep to their card whatever the names', () => {
  const css = read('components/coffee/coffee.css');
  const table = css.match(/\.cf-table \{([^}]*)\}/)?.[1] ?? '';
  assert.match(table, /table-layout:\s*fixed/);
  assert.match(table, /width:\s*100%/);
});
