import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanElement, type TextElement } from './items';
import { boxFromDrag, cleanMinH, frameHeight, isFramed, MAX_TEXT_MIN_H, MIN_DRAWN_BOX, resizedMinH, TEXT_FILLS, textInner, textPad } from './text-frame';

const NOW = 1_800_000_000_000;
const box = (extra: Record<string, unknown> = {}) => ({
  id: 'box1', kind: 'text', x: 10, y: 20, w: 200, h: 40, rot: 0, text: 'hello', size: 14, color: '#1d1f27', font: 'sans', createdAt: 1, updatedAt: 2, ...extra,
});

test('a text box keeps a good fill, border and drawn height', () => {
  const kept = cleanElement(box({ fill: '#fff3a6', border: '#2A6BD1', minH: 120 }), NOW) as TextElement;
  assert.equal(kept.fill, '#fff3a6');
  assert.equal(kept.border, '#2A6BD1');
  assert.equal(kept.minH, 120);
});

test('a bad fill, border or height is dropped, and the rest of the box is kept', () => {
  for (const bad of [{ fill: 'red' }, { fill: '#fff' }, { fill: 'url(javascript:alert(1))' }, { border: 12 }, { border: '#12345g' }, { minH: -5 }, { minH: 0 }, { minH: 'tall' }, { minH: Infinity }]) {
    const kept = cleanElement(box(bad), NOW) as TextElement;
    assert.ok(kept, JSON.stringify(bad));
    assert.equal(kept.text, 'hello');
    assert.equal(kept.fill, undefined);
    assert.equal(kept.border, undefined);
    assert.equal(kept.minH, undefined);
  }
  assert.equal((cleanElement(box({ minH: 1e9 }), NOW) as TextElement).minH, MAX_TEXT_MIN_H);
});

test('a box without a fill or border has no padding, so old notes lay out exactly as before', () => {
  const plain = { x: 10, y: 20, w: 200, size: 14 };
  assert.equal(isFramed(plain), false);
  assert.equal(textPad(plain), 0);
  assert.deepEqual(textInner(plain), { x: 10, y: 20, w: 200, pad: 0 });
  assert.equal(frameHeight(36.4, plain), 36.4);
});

test('a filled or bordered box keeps its words off the edge, more for bigger letters', () => {
  const filled = { x: 10, y: 20, w: 200, size: 14, fill: '#fff3a6' };
  const pad = textPad(filled);
  assert.ok(pad >= 4);
  assert.deepEqual(textInner(filled), { x: 10 + pad, y: 20 + pad, w: 200 - pad * 2, pad });
  assert.equal(frameHeight(36.4, filled), 36.4 + pad * 2);
  assert.ok(textPad({ size: 48, border: '#000000' }) > pad);
  assert.ok(textPad({ size: 300, border: '#000000' }) <= 16);
  assert.ok(textPad({ size: 4, border: '#000000' }) >= 4);
});

test('a drawn box stays as tall as it was drawn, and grows past that when the words need it', () => {
  const drawn = { size: 14, fill: '#d4f5d0', minH: 150 };
  const pad = textPad(drawn);
  assert.equal(frameHeight(18.2, drawn), 150);
  assert.equal(frameHeight(200, drawn), 200 + pad * 2);
  // No frame, still drawn to a height: no padding, and the height holds.
  assert.equal(frameHeight(18.2, { size: 14, minH: 90 }), 90);
});

test('a box dragged either way is the same box, kept on the page and never too small to type in', () => {
  const page = { w: 612, h: 792 };
  assert.deepEqual(boxFromDrag(300, 400, 100, 250, page), { x: 100, y: 250, w: 200, h: 150 });
  assert.deepEqual(boxFromDrag(100, 250, 300, 400, page), { x: 100, y: 250, w: 200, h: 150 });
  const tiny = boxFromDrag(50, 50, 52, 51, page);
  assert.equal(tiny.w, MIN_DRAWN_BOX.w);
  assert.equal(tiny.h, MIN_DRAWN_BOX.h);
  // Dragged off the edge: cut to the page.
  assert.deepEqual(boxFromDrag(500, 700, 900, 1000, page), { x: 500, y: 700, w: 112, h: 92 });
  // A small box at the very edge still fits on the page.
  const edge = boxFromDrag(611, 791, 612, 792, page);
  assert.ok(edge.x + edge.w <= page.w && edge.y + edge.h <= page.h);
});

test('resizing: a drawn height scales with the box, pulling the top or bottom sets it, a plain move leaves a box fitting its words', () => {
  assert.equal(resizedMinH({ h: 40 }, 1, 1), undefined);
  assert.equal(resizedMinH({ h: 40 }, 2, 1), undefined);
  assert.equal(resizedMinH({ h: 100, minH: 100 }, 1, 1), 100);
  assert.equal(resizedMinH({ h: 100, minH: 100 }, 1.5, 1), 150);
  // Pulled taller or shorter: it stays the height it was pulled to.
  assert.equal(resizedMinH({ h: 40 }, 1, 2), 80);
  assert.equal(resizedMinH({ h: 160, minH: 100 }, 1, 0.5), 80);
  assert.equal(resizedMinH({ h: 4000 }, 1, 3), MAX_TEXT_MIN_H);
});

test('cleanMinH and the fill colours', () => {
  assert.equal(cleanMinH(42.5), 42.5);
  assert.equal(cleanMinH(null), undefined);
  assert.equal(cleanMinH(NaN), undefined);
  assert.equal(TEXT_FILLS.length, 8);
  assert.ok(TEXT_FILLS.every((color) => /^#[0-9a-f]{6}$/.test(color)));
  // Light enough to read black ink on.
  for (const color of TEXT_FILLS) {
    const n = parseInt(color.slice(1), 16);
    assert.ok(0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 200, color);
  }
});
