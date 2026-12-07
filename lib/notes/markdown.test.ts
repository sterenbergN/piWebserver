import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutMarkdown, parseInline, parseMarkdown, type Measure } from './markdown';
import { cleanElement } from './items';

test('inline Markdown: bold, italic, code, struck out and links, and what isn’t Markdown stays as typed', () => {
  assert.deepEqual(parseInline('a **bold** and *it* `x*y` ~~gone~~ [site](https://x.y)'), [
    { text: 'a ' }, { bold: true, text: 'bold' }, { text: ' and ' }, { italic: true, text: 'it' }, { text: ' ' },
    { code: true, text: 'x*y' }, { text: ' ' }, { strike: true, text: 'gone' }, { text: ' ' }, { link: true, text: 'site' },
  ]);
  assert.deepEqual(parseInline('**bold *both* here**'), [{ bold: true, text: 'bold ' }, { bold: true, italic: true, text: 'both' }, { bold: true, text: ' here' }]);
  assert.deepEqual(parseInline('2 * 3 * 4, snake_case_name, a lone **'), [{ text: '2 * 3 * 4, snake_case_name, a lone **' }]);
});

test('each line is a block: headings, lists, tasks, quotes, code and rules', () => {
  const blocks = parseMarkdown(['# Title', '- one', '  - two', '3. three', '- [x] done', '- [ ] todo', '> said', '```', 'let a = 1', '```', '---', 'plain'].join('\n'));
  assert.deepEqual(blocks.map((b) => b.kind), ['heading', 'item', 'item', 'item', 'item', 'item', 'quote', 'code', 'rule', 'para']);
  assert.deepEqual(blocks[2], { kind: 'item', marker: '•', indent: 1, spans: [{ text: 'two' }] });
  assert.equal(blocks[3].kind === 'item' && blocks[3].marker, '3.');
  assert.deepEqual(blocks[4], { kind: 'item', marker: '•', indent: 0, task: { done: true }, spans: [{ strike: true, text: 'done' }] });
  assert.deepEqual(blocks[7], { kind: 'code', text: 'let a = 1' });
  // An unclosed fence makes the rest code, but never more than this box.
  assert.deepEqual(parseMarkdown('```\n# not a heading').map((b) => b.kind), ['code']);
});

// Every character is a tenth of the font size wide, so widths are easy to reason about.
const measure: Measure = (text, font) => text.length * font.size * 0.1 * (font.mono ? 1.2 : 1);

test('Markdown lines wrap inside the box, with list text indented past its marker', () => {
  const layout = layoutMarkdown('- one two three four five', { w: 20, size: 10 }, measure, 1.3);
  // The marker takes 5 (half the size) plus a 4.5 gap, so the words start at 9.5, with 10.5 to fill.
  assert.deepEqual(layout.lines.map((line) => line.runs.map((run) => run.text).join('')), ['one two ', 'three four ', 'five']);
  assert.deepEqual(layout.lines[0].deco, { kind: 'marker', x: 1.5, text: '•', font: { size: 10, bold: false, italic: false, mono: false } });
  assert.ok(layout.lines.every((line) => line.runs.every((run) => run.x === 9.5)), 'wrapped lines line up with the first');
  assert.equal(layout.lines[1].deco, undefined, 'only the first line has the bullet');
  assert.equal(layout.height, 3 * 13);
  // A word wider than the whole line breaks rather than running off the paper.
  const long = layoutMarkdown('abcdefghijklmnop', { w: 10, size: 10 }, measure, 1.3);
  assert.deepEqual(long.lines.map((line) => line.runs[0].text), ['abcdefghij', 'klmnop']);
});

test('headings are bigger and bold, and every line of the box adds to its height', () => {
  const layout = layoutMarkdown('# Big\nsmall **bold**', { w: 200, size: 10 }, measure, 1.3);
  assert.deepEqual(layout.lines.map((line) => line.size), [16, 10]);
  assert.equal(layout.lines[0].runs[0].font.bold, true);
  assert.deepEqual(layout.lines[1].runs.map((run) => [run.x, run.text, run.font.bold]), [[0, 'small ', false], [6, 'bold', true]]);
  assert.equal(layout.lines[1].top, 16 * 1.3 + 2, 'below the heading and its gap');
  assert.equal(layout.height, 16 * 1.3 + 2 + 13);
  assert.equal(layout.width, 10, 'as wide as the longest line, not the box');
});

test('an empty Markdown box still has one line, so it can be clicked and edited', () => {
  const layout = layoutMarkdown('', { w: 100, size: 12 }, measure, 1.3);
  assert.equal(layout.lines.length, 1);
  assert.ok(layout.height > 0);
});

test('a text box remembers it is Markdown when it syncs', () => {
  const base = { id: 'abcdefgh', kind: 'text', x: 1, y: 2, w: 100, h: 20, rot: 0, text: '# Hi', size: 14, color: '#000000', font: 'sans', createdAt: 1, updatedAt: 1 };
  const md = cleanElement({ ...base, md: true }, 1);
  assert.equal(md && 'md' in md && md.md, true);
  const plain = cleanElement(base, 1);
  assert.ok(plain && !('md' in plain));
});
