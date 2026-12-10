import assert from 'node:assert/strict';
import test from 'node:test';
import { readAiDraft } from './ai-draft';

// Ticket Hl2vzq9d: closing "Plan a week with your AI" lost everything chosen in it. The sheet now keeps
// a draft on the device; this is the check it gets read back through.
test('a saved AI draft reads back, checked over, and lets go of what has passed', () => {
  const today = '2026-12-10'; // a Thursday
  const saved = { ask: 'No mushrooms', count: 3, meals: 6, prep: 2, servings: 2, usePantry: false, useMine: true, avoidRecent: false, startDate: '2026-12-14', replyText: '{"plan": []}', savedAt: '2026-12-09' };
  assert.deepEqual(readAiDraft(JSON.stringify(saved), today), saved);

  // Out-of-range numbers are clamped, junk is dropped.
  const odd = readAiDraft({ ...saved, meals: 99, prep: 40, servings: -3, count: 'x', usePantry: 'yes' }, today)!;
  assert.equal(odd.meals, 21);
  assert.equal(odd.prep, 5);
  assert.equal(odd.servings, 1);
  assert.equal(odd.count, 1);
  assert.equal(odd.usePantry, true);

  // A start date in the past is forgotten; this week's Monday still counts as "this week".
  assert.equal(readAiDraft({ ...saved, startDate: '2026-12-09' }, today)!.startDate, undefined);
  assert.equal(readAiDraft({ ...saved, startDate: '2026-12-07' }, today)!.startDate, '2026-12-07');
  assert.equal(readAiDraft({ ...saved, startDate: '2026-11-30' }, today)!.startDate, undefined);

  // Old or broken drafts start over.
  assert.equal(readAiDraft({ ...saved, savedAt: '2026-11-20' }, today), null);
  assert.equal(readAiDraft('{not json', today), null);
  assert.equal(readAiDraft(null, today), null);
});
