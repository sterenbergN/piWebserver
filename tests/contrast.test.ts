import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { contrast } from '../lib/ui/contrast';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The colours one block of variables sets. */
function tokens(file: string, selector: string): Record<string, string> {
  const css = read(file);
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `${selector} in ${file}`);
  return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
}

const THEMES = {
  dark: tokens('app/globals.css', ':root, [data-theme="dark"] {'),
  light: tokens('app/globals.css', '\n[data-theme="light"] {'),
  'study dark': tokens('app/study/theme.css', ':root:has(.study-space) {'),
  'study light': tokens('app/study/theme.css', ":root[data-theme='light']:has(.study-space) {"),
};
const SURFACES = ['background', 'surface-glass', 'card-bg', 'input-bg', 'surface-hover'];
const TEXT = ['foreground', 'muted', 'accent-light', 'danger-text', 'success-text', 'warning-text'];

for (const [name, theme] of Object.entries(THEMES)) {
  test(`${name}: text colours read at 4.5:1 or better on every surface`, () => {
    const poor = TEXT.flatMap((text) => SURFACES.map((on) => {
      assert.ok(theme[text] && theme[on], `--${text} and --${on} are set`);
      return { pair: `--${text} on --${on}`, ratio: contrast(theme[text], theme[on]) };
    })).filter((c) => c.ratio < 4.5).map((c) => `${c.pair}: ${c.ratio.toFixed(2)}`);
    assert.deepEqual(poor, []);
  });
  test(`${name}: what's written on a filled button or a success badge reads too`, () => {
    for (const fill of ['primary-bg', 'primary-bg-hover', 'success']) assert.ok(contrast(theme['primary-fg'], theme[fill]) >= 4.5, `--primary-fg on --${fill}`);
  });
}

// The plain colours are for fills, borders and icons. In dark, --danger and --accent are too dim to read.
test('no text uses the fill colours', () => {
  const files = (dir: string): string[] => fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(?:css|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : []);
  const bad = ['app', 'components'].flatMap(files).flatMap((file) => [...read(file).matchAll(/(?<![-\w])color:\s*(?:var|'var)\(--(accent|danger|success|warning)\)/g)].map((m) => `${file}: --${m[1]}`));
  assert.deepEqual(bad, [], 'use --accent-light, --danger-text, --success-text or --warning-text');
});

// A finished game goes under a black veil in either theme. In the light one its words were dark blue and dark red on black.
test('the dark veils over the arcade games use the dark theme\'s colours', () => {
  const dir = 'components/games';
  const veils = fs.readdirSync(path.join(process.cwd(), dir)).filter((f) => f.endsWith('.tsx')).flatMap((f) =>
    [...read(`${dir}/${f}`).matchAll(/<div([^>]*?)style=\{\{\s*position: 'absolute', inset: 0,[^>]*?rgba\(0,\s?0,\s?0/g)].map((m) => ({ f, dark: m[1].includes('data-theme="dark"') })));
  assert.ok(veils.length >= 4, `found ${veils.length}`);
  assert.deepEqual(veils.filter((v) => !v.dark).map((v) => v.f), []);
});

// The same slip in a study game that stays night in either theme: "Right" was dark green on night blue.
test('the Night Shift sets every text colour itself, and they read on its night sky', () => {
  const stage = tokens('app/study/theme.css', '.ns-stage {');
  for (const text of TEXT) for (const on of ['background', 'surface-glass', 'input-bg', 'surface-hover']) {
    assert.ok(stage[text], `--${text} is set`);
    assert.ok(contrast(stage[text], stage[on]) >= 4.5, `--${text} on --${on}`);
  }
});
