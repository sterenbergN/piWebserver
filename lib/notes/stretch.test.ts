import assert from 'node:assert/strict';
import test from 'node:test';
import { moveBox, movePoint, NO_MOVE, stretchMove, type Move } from './geometry';

// A drawn box could only be scaled evenly from the selection's corners: there was no way to
// make it wider without making it taller. The side handles stretch one way only.

const box = { x: 0, y: 0, w: 100, h: 50 };
const start: Move = { ...NO_MOVE, cx: 50, cy: 25 };
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const near = (a: [number, number], b: [number, number]) => assert.ok(close(a[0], b[0]) && close(a[1], b[1]), `${a} vs ${b}`);

test('dragging the right side out stretches the width only, and the left side stays put', () => {
  const move = stretchMove(start, box, 'right', [100, 25], [130, 40], 8);
  assert.ok(close(move.sx!, 1.3));
  assert.equal(move.sy, undefined, 'height untouched');
  near(movePoint(0, 25, move), [0, 25]);
  near(movePoint(100, 25, move), [130, 25]);
  near(movePoint(100, 50, move), [130, 50]);
});

test('the top side moves up and the bottom stays, and it never shrinks past the minimum', () => {
  const up = stretchMove(start, box, 'top', [50, 0], [50, -20], 8);
  near(movePoint(50, 50, up), [50, 50]);
  near(movePoint(50, 0, up), [50, -20]);
  const squashed = stretchMove(start, box, 'left', [0, 25], [500, 25], 8);
  near(movePoint(100, 25, squashed), [100, 25]);
  near(movePoint(0, 25, squashed), [92, 25]);
});

test('on a turned selection the stretch follows its own sides', () => {
  const turned: Move = { ...start, rot: Math.PI / 2 };
  // Turned a quarter, the selection's right side faces down the page.
  const [rx, ry] = movePoint(100, 25, turned);
  const move = stretchMove(turned, box, 'right', [rx, ry], [rx + 40, ry + 10], 8);
  assert.ok(close(move.sx!, 1.1), `only the part of the drag along the side counts: ${move.sx}`);
  near(movePoint(0, 25, move), movePoint(0, 25, turned));
});

test('a stretch carries on through another stretch and an even scale', () => {
  const wide = stretchMove(start, box, 'right', [100, 25], [150, 25], 8);
  const wider = stretchMove({ ...wide, scale: 2 }, box, 'right', movePoint(100, 25, { ...wide, scale: 2 }), [400, 25], 8);
  near(movePoint(100, 25, wider), [400, 25]);
  near(movePoint(0, 25, wider), movePoint(0, 25, { ...wide, scale: 2 }));
});

test('pictures stretch along their own sides, a quarter-turned one the other way round', () => {
  // Stretched about the picture's own middle (20, 15), so only its size changes.
  const move: Move = { ...NO_MOVE, cx: 20, cy: 15, sx: 2 };
  assert.deepEqual(moveBox({ x: 10, y: 10, w: 20, h: 10, rot: 0 }, move), { x: 0, y: 10, w: 40, h: 10, rot: 0 });
  const quarter = moveBox({ x: 10, y: 10, w: 20, h: 10, rot: Math.PI / 2 }, move);
  assert.equal(quarter.w, 20);
  assert.equal(quarter.h, 20);
});
