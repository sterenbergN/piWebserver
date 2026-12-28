import test, { before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement as h, Suspense, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext, PathParamsContext, SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

// A page's first render has to be the same whatever the clock says. The browser repeats the
// server's render before it takes over, and the two clocks differ: another time zone, or a page
// the service worker kept from yesterday. When a word doesn't match, React throws the page away
// and draws it again (error #418), as /today's "Good morning" did. Use components/useDayWords.ts.

before(() => { require.extensions['.css'] = () => {}; });

const RealDate = Date;
/** Run `draw` with the clock stopped at a local time. */
function at<T>(local: string, draw: () => T): T {
  const now = new RealDate(local).getTime();
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [string]));
      else super(now);
    }
    static now() { return now; }
  } as DateConstructor;
  try { return draw(); } finally { globalThis.Date = RealDate; }
}

function clientPages(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return clientPages(file);
    return entry.name === 'page.tsx' && /^\s*['"]use client['"]/.test(fs.readFileSync(file, 'utf8')) ? [file] : [];
  });
}

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
const params = Object.assign(Promise.resolve({}), { status: 'fulfilled', value: {} });

function firstRender(Page: ComponentType<{ params: unknown }>, url: string) {
  return renderToString(
    h(AppRouterContext.Provider, { value: router as never },
      h(PathnameContext.Provider, { value: url },
        h(SearchParamsContext.Provider, { value: new URLSearchParams() as never },
          h(PathParamsContext.Provider, { value: {} },
            h(Suspense, null, h(Page, { params })))))),
  );
}

test('no page’s first render depends on the clock', async () => {
  const files = clientPages('app');
  assert.ok(files.length > 50, 'the pages were found');
  const wrong: string[] = [];
  for (const file of files) {
    const url = `/${path.relative('app', path.dirname(file)).split(path.sep).join('/')}`;
    const loaded = (await import(pathToFileURL(path.resolve(file)).href)).default;
    const Page = loaded.default ?? loaded;
    const morning = at('2026-12-22T08:10:00', () => firstRender(Page, url));
    const evening = at('2027-01-04T20:40:00', () => firstRender(Page, url));
    if (morning === evening) continue;
    let i = 0;
    while (morning[i] === evening[i]) i += 1;
    wrong.push(`${url}: “${morning.slice(i, i + 40)}” or “${evening.slice(i, i + 40)}”`);
  }
  assert.deepEqual(wrong, []);
});
