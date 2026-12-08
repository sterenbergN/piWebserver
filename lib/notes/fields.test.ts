import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isFormField, keepsTextFocus } from './fields';

// The text style bar cancelled every press to keep the text box focused, which also stopped
// its font and size lists (and the colour picker) from ever opening.

const el = (tagName: string, inside: string | null = null) => ({ tagName, closest: (selector: string) => (inside && selector.includes(inside) ? {} : null) });

test('pressing a list or a colour on the text bar lets it open; buttons keep the text box focused', () => {
  assert.equal(keepsTextFocus(el('SELECT')), false);
  assert.equal(keepsTextFocus(el('OPTION', 'select')), false);
  assert.equal(keepsTextFocus(el('INPUT')), false);
  assert.equal(keepsTextFocus(el('BUTTON')), true);
  assert.equal(keepsTextFocus(el('B')), true, 'the B inside the Bold button');
  assert.equal(keepsTextFocus(null), true);
});

test('the canvas’s shortcuts leave a focused list alone', () => {
  assert.equal(isFormField(el('SELECT')), true);
  assert.equal(isFormField(el('TEXTAREA')), true);
  assert.equal(isFormField({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isFormField(el('BUTTON')), false);
});

test('the notebook uses these, not a blanket preventDefault or its own tag list', () => {
  const view = fs.readFileSync(path.join(process.cwd(), 'components/notes/NotebookView.tsx'), 'utf8');
  assert.doesNotMatch(view, /onPointerDown=\{\(e\) => e\.preventDefault\(\)\}/, 'use keepsTextFocus(e.target) before preventDefault');
  const engine = fs.readFileSync(path.join(process.cwd(), 'components/notes/engine.ts'), 'utf8');
  assert.match(engine, /isFormField\(target\)/, 'onKey should skip form fields with isFormField');
});
