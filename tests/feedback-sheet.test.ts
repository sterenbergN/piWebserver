import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Notes and Reader take the whole screen and hide the site's footer (display: none). The
// feedback sheet used to render inside the footer's button, so "Send feedback" in a notebook
// opened it unseen, and it only showed once you went back to the rest of the site.

function cssFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

test('some full-screen pages hide the site footer', () => {
  const hiders = ['app', 'components'].flatMap((dir) => cssFiles(path.join(process.cwd(), dir)))
    .filter((file) => /\bfooter\b[^{}]*\{[^}]*display:\s*none/.test(fs.readFileSync(file, 'utf8')));
  // If this ever drops to none the next test still holds; it's here to say why it matters.
  assert.ok(hiders.length > 0);
});

test('the feedback sheet is drawn on <body>, outside the footer those pages hide', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'components/tickets/FeedbackButton.tsx'), 'utf8');
  const sheet = src.match(/\{open && (.+)\}/)?.[1] ?? '';
  assert.match(sheet, /^createPortal\(<TicketSheet\b[\s\S]*,\s*document\.body\)$/, 'render TicketSheet with createPortal(…, document.body)');
});

test('the Notes and Reader shelves offer feedback too, since their footer is hidden', () => {
  for (const file of ['components/notes/Library.tsx', 'components/reader/Library.tsx']) {
    assert.match(fs.readFileSync(path.join(process.cwd(), file), 'utf8'), /<FeedbackLink\b/, file);
  }
});
