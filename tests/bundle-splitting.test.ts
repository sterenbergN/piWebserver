import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chart } from '../components/charts/Chart';
import { loadCharts } from '../components/charts/load';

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
