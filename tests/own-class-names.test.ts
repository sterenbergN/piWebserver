import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// A page's stylesheet stays loaded when someone moves on to another page. The wall screen was
// `.wall { position: fixed }`, and the crypt in a party game has a door with the class "wall":
// after a visit to /wall it would have covered the whole screen.

const root = path.join(__dirname, '..');
const OWN = ['components/garden/garden.css', 'components/wall/wall.css', 'components/recap/recap.css'];
/** The site's own, named on purpose. So are habit plants (pl-…), which the garden draws too. */
const SHARED = new Set(['btn', 'container', 'glass-nav', 'site-dock', 'skip-link']);

function sheets(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? sheets(`${dir}/${f.name}`) : f.name.endsWith('.css') ? [`${dir}/${f.name}`] : []));
}
const classesIn = (file: string) => new Set(
  [...fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)|"[^"]*"/g, '').matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]).filter((c) => !/^(is|has)-/.test(c) && !SHARED.has(c) && !/^pl(-|$)/.test(c)),
);

test('the garden, wall and recap stylesheets share no class name with any other page', () => {
  const all = [...sheets('app'), ...sheets('components')];
  for (const own of OWN) {
    const names = classesIn(own);
    assert.ok(names.size > 5, own);
    for (const other of all) {
      // The wall sets out the garden it shows.
      if (other === own || (own.includes('garden') && other.includes('wall/')) || (own.includes('wall') && other.includes('garden/'))) continue;
      const same = [...classesIn(other)].filter((c) => names.has(c));
      assert.deepEqual(same, [], `${own} and ${other} both use these`);
    }
  }
});
