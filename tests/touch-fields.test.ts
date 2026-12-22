import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// An iPhone zooms the page into any field under 16px when it's tapped, and stays zoomed. One rule in
// globals.css stops that everywhere; it has to beat every class, and spare fields larger on purpose.

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const sheets = (dir: string): string[] => fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? sheets(`${dir}/${e.name}`) : e.name.endsWith('.css') ? [`${dir}/${e.name}`] : []);
const rules = (css: string) => [...strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1].trim().split(/\s*,\s*(?![^(]*\))/), body: m[2] }));
/** A selector whose last part is a field. */
const isField = (selector: string) => /(?:^|[\s>+~])(?:input|select|textarea)[^\s>+~]*$/.test(selector) || /\.(?:tl-big-input|pe-title|golf-input|party-input|hb-emoji-input)[^\s>+~]*$/.test(selector);

test('on touch screens every field is at least 16px, over any class', () => {
  const css = strip(read('app/globals.css'));
  const rule = /@media \(pointer: coarse\) \{\s*:root :is\(input, select, textarea\):not\(([^{]*)\) \{\s*font-size: max\(16px, var\(--field-size, 16px\)\) !important;/.exec(css);
  assert.ok(rule, 'the rule in globals.css');
  assert.match(rule[1], /\.nt-text-edit/, 'text on a Notes page is drawn to scale');
});

test('fields larger on purpose say so with --field-size, or touch screens would shrink them', () => {
  const bad = [...sheets('app'), ...sheets('components')].flatMap((file) => rules(read(file)).filter(({ selectors, body }) => {
    const size = /(?<![-\w])font-size:\s*([\d.]+)(rem|px)/.exec(body);
    return size && selectors.some(isField) && Number(size[1]) * (size[2] === 'rem' ? 16 : 1) > 17;
  }).map(({ selectors }) => `${file}: ${selectors[0]}`));
  assert.deepEqual(bad, []);
  assert.match(read('app/party/party.css'), /--field-size: 2\.5rem;/, 'the room code');
});

test('no important size of a class’s own is stronger than the rule', () => {
  // !important rules are settled by specificity: the rule has a class, an element and an attribute.
  const strong = [...sheets('app'), ...sheets('components')].flatMap((file) => rules(read(file)).filter(({ selectors, body }) =>
    /font(?:-size)?:[^;]*!important/.test(body) && selectors.some((s) => isField(s) && (s.match(/[.#[]/g) ?? []).length > 1)).map(({ selectors }) => `${file}: ${selectors[0]}`));
  assert.deepEqual(strong.filter((s) => !s.startsWith('app/globals.css')), []);
});
