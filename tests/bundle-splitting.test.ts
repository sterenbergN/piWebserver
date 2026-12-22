import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chart } from '../components/charts/Chart';
import { charts } from '../components/charts/load';
import { lazyModule } from '../components/lazy-module';
import { GameLoading, gameScreens, QuipClashPhone } from '../components/party/gameViews';
import { GAME_CATALOG } from '../lib/party/catalog';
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
  const parts = await charts.load();
  assert.ok(parts);
  for (const name of ['Bar', 'ComposedChart', 'ResponsiveContainer', 'ScatterChart', 'ZAxis'] as const) assert.ok(parts[name], name);
  assert.equal(await charts.load(), parts);
  assert.equal(charts.peek(), parts);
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

test('code that can’t load is reported to whoever is waiting, not thrown at the page', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const broken = lazyModule(() => Promise.reject(new Error('chunk 404')));
    let told = 0;
    broken.subscribe(() => { told++; });
    assert.equal(broken.peek(), null);
    assert.equal(await broken.load(), null);
    assert.equal(broken.peek(), 'failed');
    assert.equal(told, 1);
  } finally { console.warn = warn; }
});

test('party pages load only the picked game’s screens', async () => {
  for (const page of ['app/party/host/[roomCode]/page.tsx', 'app/party/player/[roomCode]/[playerId]/page.tsx', 'components/party/TvLobby.tsx', 'components/party/PhoneController.tsx', 'components/party/HostShow.tsx']) {
    assert.doesNotMatch(read(page), /from '[^']*(?:\w+Views|KartClash\w+|kartScene)'(?<!gameViews')/, page);
  }
  // Every game in the catalogue has both, or its screen would stay blank.
  for (const { id } of GAME_CATALOG) for (const screen of ['tv', 'phone'] as const) assert.ok(gameScreens(id, screen), `${id} ${screen}`);
  assert.deepEqual(all.filter((f) => /from 'three/.test(read(f))), ['components/party/kart/kartScene.ts']);
});

test('a phone whose game isn’t in yet says so, except where a shared screen is up', async () => {
  const loading = (phase: string) => renderToStaticMarkup(React.createElement(GameLoading, { game: 'quip-clash', name: 'Quip Clash', phase, screen: 'phone' }));
  for (const phase of ['LOBBY', 'RULES', 'FINAL_RESULTS']) assert.equal(loading(phase), '');
  assert.match(loading('ROUND_RESULTS'), /Setting up Quip Clash/);
  assert.equal(renderToStaticMarkup(React.createElement(QuipClashPhone, { state: { phase: 'LOBBY', players: {} }, pd: {}, hd: {}, sendAction: async () => true })), '');
});

test('the film list isn’t in the movie picker’s code: it comes from the API', () => {
  // Follow the picker's own imports (types aside) all the way down.
  const seen = new Set<string>();
  const follow = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of read(file).matchAll(/^(?:import|export) (?!type\b)[^;]*?from '([^']+)'/gm)) {
      const base = m[1].startsWith('@/') ? m[1].slice(2) : m[1].startsWith('.') ? path.posix.join(path.posix.dirname(file), m[1]) : null;
      const next = base && [`${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(path.join(root, f)));
      if (next) follow(next);
    }
  };
  follow('components/tools/MoviePickerTool.tsx');
  assert.ok(seen.has('lib/tools/movies-rank.ts'));
  assert.ok(!seen.has('lib/movies-data.ts'), [...seen].join(', '));
});

test('Tools and Recipes load their other parts when they’re opened', () => {
  assert.doesNotMatch(read('app/tools/page.tsx'), /^import .*(MoviePicker|RestaurantPicker|Converter)Tool/m);
  assert.doesNotMatch(read('app/recipes/page.tsx'), /^import .*coffee\/CoffeeApp/m);
});
