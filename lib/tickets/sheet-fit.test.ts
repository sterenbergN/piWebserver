import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { messageMaxHeight, nextSheetFit } from './sheet-fit';

// Typing in the feedback sheet on an iPhone froze after a few lines: the sheet scrolled the message
// box into view on every viewport scroll, iOS scrolled back to the caret, and so on, every keystroke.

test('iOS scrolling to follow the caret never makes the sheet scroll the box again', () => {
  const opened = nextSheetFit(null, 714, 0);
  assert.equal(opened?.reveal, true, 'opening brings the box into view');
  const keyboard = nextSheetFit(opened!.fit, 380, 0);
  assert.equal(keyboard?.reveal, true, 'the keyboard opening does too');
  const caretScroll = nextSheetFit(keyboard!.fit, 380, 42);
  assert.deepEqual(caretScroll, { fit: { height: 380, offset: 42 }, reveal: false }, 'the sheet follows the scroll but leaves the caret to iOS');
  assert.equal(nextSheetFit(caretScroll!.fit, 380.2, 42.3), null, 'nothing changed: nothing is written');
});

test('the message box stops growing before it outgrows the space above the keyboard', () => {
  assert.ok(messageMaxHeight(380) <= 380 * 0.3);
  assert.equal(messageMaxHeight(200), 96, 'never smaller than its starting size');
  const css = fs.readFileSync('components/tickets/tickets.css', 'utf8');
  assert.match(css, /\.tk-text \{[^}]*max-height: min\(36vh, var\(--tk-message-max/, 'the box reads the cap the sheet sets');
});
