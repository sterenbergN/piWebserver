import assert from 'node:assert/strict';
import test from 'node:test';
import { dropLayer, panelCap, pushLayer, returnTarget, trapTab, type Layer } from './layers';

const layer = (opener: string | null): Layer<string> => ({ opener, under: null });

test('the last sheet opened is on top, and closing a lower one leaves it there', () => {
  const stack: Layer<string>[] = [];
  const [a, b, c] = [layer('a'), layer('b'), layer('c')];
  pushLayer(stack, a); pushLayer(stack, b); pushLayer(stack, c);
  pushLayer(stack, c); // React runs effects twice in development
  assert.deepEqual(stack.map((l) => l.opener), ['a', 'b', 'c']);
  dropLayer(stack, b);
  assert.deepEqual(stack.map((l) => l.opener), ['a', 'c']);
  dropLayer(stack, b);
  assert.equal(stack.length, 2, 'dropping one twice does nothing');
});

test('focus goes back to the opener, or to what opened the sheet under it when that has gone', () => {
  const stack: Layer<string>[] = [];
  const sheet = layer('Edit button');
  const popup = layer('Delete button in the sheet');
  pushLayer(stack, sheet); pushLayer(stack, popup);
  assert.equal(returnTarget(popup, () => true), 'Delete button in the sheet');
  assert.equal(returnTarget(popup, (el) => el === 'Edit button'), 'Edit button');
  assert.equal(returnTarget(popup, () => false), null);
});

test('Tab wraps at the ends and is left to the browser in between', () => {
  assert.equal(trapTab(0, 3, false), null);
  assert.equal(trapTab(2, 3, false), 0);
  assert.equal(trapTab(0, 3, true), 2);
  assert.equal(trapTab(1, 3, true), null);
  assert.equal(trapTab(-1, 3, false), 0, 'from the panel itself');
  assert.equal(trapTab(-1, 3, true), 2);
  assert.equal(trapTab(-1, 0, false), -1, 'nothing to land on: stay on the panel');
});

test('a panel is only capped when the keyboard leaves less room than it takes', () => {
  assert.equal(panelCap('736px', 500, 800), null);
  assert.equal(panelCap('736px', 300, 420), 420, 'short now, but its own limit is past the space');
  assert.equal(panelCap('none', 760, 420), 420, 'a fixed height');
  assert.equal(panelCap('94%', 390, 420), null, 'a share of the overlay already follows it');
});
