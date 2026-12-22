import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chart } from '../components/charts/Chart';
import { loadCharts } from '../components/charts/load';
import { CASES, caseCards, caseNeighbours, CONTROLLER_CONTENT, PROCESS_CONTENT } from '../lib/loop-lab/content';

const root = path.join(__dirname, '..');
function sources(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}
const all = [...sources('app'), ...sources('components'), ...sources('lib')];
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

test('recharts is loaded from one place, on demand, so every page shares one copy', () => {
  assert.deepEqual(all.filter((f) => /from ['"]recharts['"]|import\(['"]recharts['"]\)/.test(read(f))), ['components/charts/recharts.ts']);
  // Types aside, only the loader may reach that file, and only with import().
  assert.deepEqual(all.filter((f) => /['"](?:\.|@\/components\/charts)\/recharts['"]/.test(read(f))), ['components/charts/load.ts']);
  assert.doesNotMatch(read('components/charts/load.ts'), /^import .*recharts/m);
});

test('a chart holds its height until the library is in, then draws', async () => {
  let drawn = 0;
  const props: React.ComponentProps<typeof Chart> = { height: 180, children: ({ LineChart }) => { drawn++; return React.createElement(LineChart, { data: [] }); } };
  const chart = React.createElement(Chart, props);
  assert.match(renderToStaticMarkup(chart), /height:180px/);
  assert.equal(drawn, 0);
  const parts = await loadCharts();
  for (const name of ['Bar', 'ComposedChart', 'ResponsiveContainer', 'ScatterChart', 'ZAxis'] as const) assert.ok(parts[name], name);
  assert.equal(await loadCharts(), parts);
});

test('Loop Lab’s texts stay on the server: its components take only types from them', () => {
  const importers = all.filter((f) => f.startsWith('components/') && read(f).includes('loop-lab/content'));
  assert.ok(importers.length >= 4);
  for (const f of importers) assert.match(read(f), /import type \{[^}]*\} from '@\/lib\/loop-lab\/content'/, f);
  for (const f of all.filter((f) => f.startsWith('lib/loop-lab/') && !f.endsWith('.test.ts'))) assert.doesNotMatch(read(f), /from '\.\/content'/, f);
});

test('what the Loop Lab pages hand over is plain data, and the lists match the cases', () => {
  for (const value of [CASES, PROCESS_CONTENT, CONTROLLER_CONTENT]) assert.deepEqual(JSON.parse(JSON.stringify(value)), value);
  const cards = caseCards();
  assert.equal(cards.length, CASES.length);
  for (const [i, card] of cards.entries()) {
    assert.equal(card.steps, CASES[i].steps.length);
    for (const s of CASES[i].steps) for (const p of s.presets ?? []) assert.ok(card.kinds.includes(p.controller.kind));
  }
  assert.deepEqual(caseNeighbours(CASES[0].id), { prev: undefined, next: { id: CASES[1].id, title: CASES[1].title } });
  assert.equal(caseNeighbours(CASES[CASES.length - 1].id).next, undefined);
  assert.ok(JSON.stringify(cards).length < 20_000);
});
