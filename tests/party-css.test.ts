import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';

// Each wave appends its own block to party.css, and merging them has gone wrong: one merge lost a
// closing brace, and the browser then dropped every rule after it (all the Wave 2 comedy screens
// rendered unstyled). Type checks and lint don't read CSS, so this checks the braces.
const gamesDir = new URL('../app/party/games-css/', import.meta.url);
const SHEETS = [new URL('../app/party/party.css', import.meta.url), ...readdirSync(gamesDir).map((f) => new URL(f, gamesDir))];

for (const sheet of SHEETS) test(`${sheet.pathname.split('/').pop()} has balanced braces, so no block swallows the ones after it`, () => {
  const css = readFileSync(sheet, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let line = 1;
  for (const ch of css) {
    if (ch === '\n') line++;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, `an extra } near line ${line} (comments removed)`);
    }
  }
  assert.equal(depth, 0, 'a block is never closed');
  assert.ok(!/^(<{7}|={7}|>{7})/m.test(css), 'merge markers left in');
});

test('big phase titles use the party font and stay centred when wider than their stack', () => {
  const css = readFileSync(new URL('../app/party/party.css', import.meta.url), 'utf8');
  const rule = css.slice(css.indexOf('.host-phase-title {'), css.indexOf('}', css.indexOf('.host-phase-title {')));
  // Without a font of its own the title fell back to thin body text ("Who was faking it?").
  assert.match(rule, /font-family: var\(--party-font-display\)/);
  // width: max-content alone left "The Bracket" stuck to the left edge outside a flex stack.
  assert.match(rule, /width: max-content/);
  assert.match(rule, /margin-inline: auto/);
});

test('every game stylesheet is loaded by the party layout', () => {
  const layout = readFileSync(new URL('../app/party/layout.tsx', import.meta.url), 'utf8');
  for (const f of readdirSync(gamesDir)) assert.ok(layout.includes(`./games-css/${f}`), `${f} is never imported`);
});

test('nothing on the kart TV screens scrolls, and a paused game doesn’t push the page down', () => {
  // The cup standings sat in a 148px scroll box, so places 6 and down were never seen on a TV.
  const kart = readFileSync(new URL('../components/party/KartClashHostView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(kart, /overflowY: '(auto|scroll)'/);
  // The yellow Paused bar took a row of its own and pushed full screens past the bottom of the TV.
  const css = readFileSync(new URL('../app/party/party.css', import.meta.url), 'utf8');
  assert.match(css, /body\.party-tv \.party-paused-anchor \{[^}]*height: 0/);
  assert.match(css, /body\.party-tv \.party-paused \{[^}]*position: absolute/);
});

test('the reaction bar stays at the bottom of a long phone screen, on top of what scrolls under it', () => {
  // overflow-x: hidden on .party-root made it a scroll box of its own, so the bar inside never stuck:
  // on Bluff Clash's results it sat 200px below the screen.
  const css = readFileSync(new URL('../app/party/party.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const rule = (name: string) => css.slice(css.indexOf(`\n${name} {`), css.indexOf('}', css.indexOf(`\n${name} {`)));
  const overflow = [...rule('.party-root').matchAll(/overflow(?:-x)?: (\w+);/g)].map((m) => m[1]);
  assert.equal(overflow.at(-1), 'clip', 'the last overflow set is the one that counts');
  assert.match(rule('.party-reaction-bar'), /position: sticky; bottom: 0; z-index: \d+;/);
});
