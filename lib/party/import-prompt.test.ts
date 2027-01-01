import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  buildImportPrompt, buildPackPrompt, checkImport, checkPackImport, clampCount, clampPackCount, describeExisting, IMPORT_SPECS, PACK_KEYS, parseImport, parsePackImport,
} from './import-prompt';
import type { PromptLists } from './prompts';

const lists: PromptLists = {
  quipClash: ['A bad name for a pet dog'], theFaker: [], bracketBattles: [], herdMentality: [], emojiTelephone: [], clueCrewWords: [],
  triviaQuestions: [{ question: 'What is 2+2?', choices: ['3', '4', '5', '6'], answer: 1 }],
  spyfallLocations: [{ emoji: '🚒', name: 'Fire Station', roles: ['Chief'] }],
  wavelengthSpectrums: [{ left: 'Hot', right: 'Cold' }],
  bluffFacts: [{ prompt: 'A group of crows is a _____.', truth: 'murder', decoys: [] }],
};

test('every list has a prompt whose examples read back with its own parser', () => {
  for (const key of Object.keys(IMPORT_SPECS) as (keyof PromptLists)[]) {
    const prompt = buildImportPrompt(key, { theme: '90s movies', count: 12 });
    assert.match(prompt, /Write 12 new entries/);
    assert.match(prompt, /Theme: 90s movies/);
    assert.ok(prompt.includes(IMPORT_SPECS[key].format), key);
    assert.equal(parseImport(key, IMPORT_SPECS[key].examples.join('\n')).length, IMPORT_SPECS[key].examples.length, key);
  }
});

test('the prompt lists everything already there, so none of it comes back', () => {
  const existing = Array.from({ length: 250 }, (_, i) => `Prompt ${i}`);
  const prompt = buildImportPrompt('quipClash', { existing: [...existing, 'Prompt 3', '  '] });
  const listed = prompt.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  assert.deepEqual(listed, existing, 'every entry, once each, with nothing cut off');
  assert.doesNotMatch(prompt, /more\)/);
  assert.doesNotMatch(buildImportPrompt('quipClash'), /already in the list/);
  assert.deepEqual(describeExisting('triviaQuestions', lists), ['What is 2+2?']);
  assert.deepEqual(describeExisting('wavelengthSpectrums', lists), ['Hot | Cold']);
  assert.deepEqual(describeExisting('quipClash', lists), ['A bad name for a pet dog']);
});

test('counts stay within limits', () => {
  assert.equal(clampCount(1), 5);
  assert.equal(clampCount(500), 100);
  assert.equal(clampCount('abc'), 25);
  assert.equal(clampCount(30), 30);
});

test('AI chatter around plain prompts is dropped', () => {
  const reply = [
    'Here are 4 prompts:',
    '```',
    '1. The worst thing to find in a sandwich',
    '- "A terrible name for a boat"',
    '* What a cat dreams about',
    '',
    '• A bad slogan for a dentist',
    '```',
  ].join('\n');
  assert.deepEqual(parseImport('quipClash', reply), [
    'The worst thing to find in a sandwich', 'A terrible name for a boat', 'What a cat dreams about', 'A bad slogan for a dentist',
  ]);
});

test('formatted lists keep their old rules', () => {
  assert.deepEqual(parseImport('triviaQuestions', [
    'What is 2+2? | 3 | 4 | 5 | 6 | 1',
    '2. Capital of France? | Rome | Paris | Oslo | Bern | 1 | Geography',
    'Bad answer index | a | b | c | d | 7',
    'Too short | a | b',
  ].join('\n')), [
    { question: 'What is 2+2?', choices: ['3', '4', '5', '6'], answer: 1 },
    { question: 'Capital of France?', choices: ['Rome', 'Paris', 'Oslo', 'Bern'], answer: 1, category: 'Geography' },
  ]);
  assert.deepEqual(parseImport('spyfallLocations', '🚒 | Fire Station | Chief, Rookie\nBank | Teller, Robber'), [
    { emoji: '🚒', name: 'Fire Station', roles: ['Chief', 'Rookie'] },
    { emoji: '', name: 'Bank', roles: ['Teller', 'Robber'] },
  ]);
  assert.deepEqual(parseImport('wavelengthSpectrums', 'Hot | Cold\nno bar here'), [{ left: 'Hot', right: 'Cold' }]);
  assert.deepEqual(parseImport('bluffFacts', 'Crows are a _____. | murder | party | | flock'), [
    { prompt: 'Crows are a _____.', truth: 'murder', decoys: ['party', 'flock'] },
  ]);
});

test('Generate is told when a reply has nothing to import', () => {
  assert.equal(checkImport('quipClash', 'A bad name for a boat'), null);
  assert.match(checkImport('triviaQuestions', 'Just a question?') || '', /Question \| Choice A/);
  assert.ok(checkImport('herdMentality', 'Here you go:\n```\n```'));
});

test('each prompt names its game from the catalog and carries that game’s rules', async () => {
  const { GAME_INFO } = await import('./catalog');
  for (const key of Object.keys(IMPORT_SPECS) as (keyof PromptLists)[]) {
    const spec = IMPORT_SPECS[key];
    const prompt = buildImportPrompt(key);
    assert.ok(prompt.includes(`The game, ${GAME_INFO[spec.gameType].name}:`), key);
    for (const rule of spec.rules) assert.ok(prompt.includes(`• ${rule}`), key);
  }
  // Emoji Telephone passes a phrase along a chain, and also has a mode where everyone guesses one clue.
  assert.match(buildImportPrompt('emojiTelephone'), /next player.*down the line.*quick mode/);
});

test('Faker entries come back tagged with a category the game knows', async () => {
  const { parseFakerTask, FAKER_CATEGORIES } = await import('./games/the-faker');
  const prompt = buildImportPrompt('theFaker');
  for (const category of Object.keys(FAKER_CATEGORIES)) assert.ok(prompt.includes(category), category);
  for (const line of IMPORT_SPECS.theFaker.examples) {
    const task = parseFakerTask(parseImport('theFaker', line)[0]);
    assert.ok(task.category in FAKER_CATEGORIES, line);
    assert.doesNotMatch(task.text, /^\[/);
  }
});

test('trivia lines with a blank or repeated choice are skipped', () => {
  assert.deepEqual(parseImport('triviaQuestions', [
    'Same twice? | Paris | paris | Rome | Oslo | 0',
    'Blank one? | Paris |  | Rome | Oslo | 0',
    'Fine? | Paris | Lyon | Rome | Oslo | 0',
  ].join('\n')).map((q) => q.question), ['Fine?']);
});

// ─── A whole pack in one reply ───────────────────────────────────────────────

/** A reply that does as it was told: each heading from the prompt, then that list's examples. */
async function packReply(head = (name: string) => `=== ${name} ===`) {
  const { GAME_INFO } = await import('./catalog');
  return PACK_KEYS.map((k) => [head(GAME_INFO[IMPORT_SPECS[k].gameType].name), ...IMPORT_SPECS[k].examples].join('\n')).join('\n\n');
}

test('one prompt covers every list of a pack, and its reply fills every list', async () => {
  const { PROMPT_LIST_KEYS, normalizePrompts } = await import('./prompts');
  assert.deepEqual([...PACK_KEYS].sort(), [...PROMPT_LIST_KEYS].sort(), 'a new list has to be in the pack prompt');
  const prompt = buildPackPrompt({ theme: 'Pirates', count: 8, lists });
  assert.match(prompt, /Theme: Pirates/);
  for (const k of PACK_KEYS) {
    for (const rule of IMPORT_SPECS[k].rules) assert.ok(prompt.includes(rule), k);
    for (const e of describeExisting(k, lists)) assert.ok(prompt.includes(`- ${e}`), e);
  }
  assert.match(prompt, /Quip Clash, 8 entries/);
  assert.match(prompt, /Clue Crew, 25 entries/, 'a board takes 25 words');

  const reply = await packReply();
  for (const line of reply.split('\n').filter((l) => l.startsWith('==='))) assert.ok(prompt.includes(line), line);
  const found = parsePackImport(reply);
  for (const k of PACK_KEYS) assert.deepEqual(found[k], parseImport(k, IMPORT_SPECS[k].examples.join('\n')), k);
  const saved = normalizePrompts(found);
  for (const k of PACK_KEYS) assert.equal(saved[k].length, IMPORT_SPECS[k].examples.length, `${k} survives a save`);
});

test('a pack reply is read the way AIs really write one', async () => {
  const tidy = parsePackImport(await packReply());
  assert.deepEqual(parsePackImport(await packReply((n) => `---\n## ${n}`)), tidy);
  assert.deepEqual(parsePackImport(`Here’s your pack!\n\n${await packReply((n) => `**${n} (12 entries):**\n`)}`), tidy);
  // The note under each heading in the prompt, copied along with it.
  assert.deepEqual(parsePackImport(await packReply((n) => `=== ${n} ===\n(12 lines: Prompt)`)), tidy);
  // Cut off and continued underneath, starting the last list again.
  assert.deepEqual(parsePackImport('=== Clue Crew ===\nAnchor\n=== Mind Meter ===\nHot | Cold\n\n=== Clue Crew ===\nBat'), {
    clueCrewWords: ['Anchor', 'Bat'], wavelengthSpectrums: [{ left: 'Hot', right: 'Cold' }],
  });
  // Pasted in one list's own box, only that list's part is taken.
  assert.deepEqual(parseImport('clueCrewWords', await packReply()), IMPORT_SPECS.clueCrewWords.examples);
  assert.equal(checkPackImport(await packReply()), null);
  assert.match(checkPackImport('A bad name for a boat') || '', /=== Quip Clash ===/);
  assert.ok(checkPackImport('=== Trivia Death ===\nno bars here'));
  assert.deepEqual([clampPackCount(1), clampPackCount(99), clampPackCount('x')], [5, 25, 12]);
});
