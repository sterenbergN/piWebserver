import type { BluffFact, PromptLists, SpyfallLocation, TriviaQuestion, WavelengthSpectrum } from './prompts';
import type { GameType } from './types';
import { GAME_INFO } from './catalog';
import { FAKER_CATEGORIES, isFaceTask } from './faker-categories';

// The party admin's bulk import: a prompt to give an AI (copy it, or Generate when
// the site has one connected) and the reader for the lines that come back. Both
// use the import box's own line formats, so a reply pastes straight in. A whole pack is the same
// thing ten times over in one reply: each game's lines under its own "=== Name ===" heading.

export type ImportKey = keyof PromptLists;

type ListSpec = {
  /** The game this list is for: its name in the prompt comes from the catalog, so a rename carries over. */
  gameType: GameType;
  /** How the game plays, for the AI. */
  game: string;
  /** What one entry is. */
  entry: string;
  /** What makes an entry work in this game, and what breaks it. */
  rules: string[];
  /** The line format, shown to the AI and in the import box. */
  format: string;
  examples: string[];
};

export const IMPORT_SPECS: Record<ImportKey, ListSpec> = {
  quipClash: {
    gameType: 'quip-clash',
    game: 'two players each write a funny answer to the same prompt, then everyone else votes for the funnier one.',
    entry: 'an open-ended prompt that invites a short funny answer',
    rules: [
      'Leave lots of room for different answers: no yes/no questions and no prompts with one obvious answer.',
      'Keep it under about 12 words so it reads well on a TV.',
    ],
    format: 'Prompt',
    examples: ['A bad name for a pet dog', 'The worst thing to say at a funeral'],
  },
  theFaker: {
    gameType: 'the-faker',
    game: 'everyone gets the same secret task to do at the same moment, except one player, the Faker, who only sees the task’s category and has to blend in. Then everyone sees the task, argues and votes on who was faking.',
    entry: `a task everyone does at once, tagged with its category in square brackets. The category must be one of: ${Object.keys(FAKER_CATEGORIES).join(', ')}`,
    rules: [
      'People’s answers must differ, so the Faker can blend in: "Raise your hand if you have a tattoo" works, "Touch your nose" does not (everyone does the same thing, so the Faker is obvious).',
      'Hands up: a yes/no about yourself. Point at someone: a "most likely to" about the people in the room. Hold up fingers: a number from 0 to 10. Thumbs up or down: your opinion of something.',
      'Use Act it out rarely, and only when everyone would act it differently ("Act out your morning routine").',
      'No facial expressions ("Make a face that shows…"): the game skips them, since nobody can compare them.',
      'Nothing anyone would be embarrassed to answer honestly in a mixed group.',
    ],
    format: '[Category] Task',
    examples: [
      '[Hands up] Raise your hand if you have ever broken a bone.',
      '[Point at someone] Point to the person most likely to survive a zombie apocalypse.',
      '[Hold up fingers] Hold up how many cups of coffee you had today.',
      '[Thumbs up or down] Thumbs up or down: pineapple on pizza.',
    ],
  },
  bracketBattles: {
    gameType: 'bracket-battles',
    game: 'a knockout tournament: in every match two players each write a short answer to the same prompt, the room votes for the better one, and the winner plays the next round with a new prompt.',
    entry: 'an open-ended prompt that invites a short, funny or bold answer',
    rules: [
      'Two people answer the same prompt, so leave room for two quite different answers: nothing with one obvious joke they would both write.',
      'Answers should be easy to compare head to head ("The best…", "The worst…", "The most useless…").',
      'It must be answerable in under 40 characters and about 20 seconds, with no special knowledge.',
      'Keep it under about 12 words.',
    ],
    format: 'Prompt',
    examples: ['The most useless superpower you could possibly have', 'An awful idea for a new reality TV show'],
  },
  triviaQuestions: {
    gameType: 'trivia-death',
    game: 'multiple-choice trivia with four choices; a wrong answer sends you to a deadly mini-game.',
    entry: 'a trivia question with four choices, exactly one of them correct, and a one- or two-word category',
    rules: [
      'Exactly one answer must be right, beyond argument. Avoid facts that are disputed or depend on definitions ("the longest river", "how many continents"), that change over time ("the current…", records), or that are only roughly known.',
      'All four choices are the same kind of thing and all plausible; no joke choices and no "All of the above".',
      'Mix easy, medium and hard. Spread the correct answer evenly over positions 0, 1, 2 and 3 (0 is the first choice).',
      'Keep each choice to a few words so all four fit on a phone.',
    ],
    format: 'Question | Choice A | Choice B | Choice C | Choice D | CorrectIndex(0-3) | Category',
    examples: [
      'What is the largest planet in our solar system? | Mars | Jupiter | Saturn | Neptune | 1 | Space',
      'Which element has the chemical symbol Fe? | Iron | Lead | Tin | Zinc | 0 | Science',
    ],
  },
  herdMentality: {
    gameType: 'herd-mentality',
    game: 'everyone answers the same question and scores by giving the same answer as the biggest group. A lone odd answer makes you the Odd Duck.',
    entry: 'a question answered in one or two words, with a handful of popular answers',
    rules: [
      'The best questions have 3 to 6 answers most people would think of: "What is the best pizza topping?" or "Name a farm animal".',
      'Avoid questions with hundreds of equally likely answers ("Name a movie"), and ones with only one sensible answer.',
      'Answers should be common words people spell the same way, not titles or names that can be written many ways.',
    ],
    format: 'Question',
    examples: ['What is the best dipping sauce?', 'Name a farm animal.', 'What do you put on toast?'],
  },
  emojiTelephone: {
    gameType: 'emoji-telephone',
    game: 'each player gets a secret phrase and writes it using only emoji; the next player sees only the emoji and writes the phrase they think it was, the next one draws that, and so on down the line. It scores for the words of the first phrase that survive. (In its quick mode, everyone guesses one clue at a time.)',
    entry: 'a short, vivid, silly scene of 3 to 6 words that can be drawn in emoji',
    rules: [
      'Use concrete, drawable words (animals, food, jobs, places, actions), since guesses are scored word by word.',
      'No names of real people, brands, numbers or abstract words that have no emoji.',
    ],
    format: 'Phrase',
    examples: ['Aliens abducting the wrong cow', 'A T-Rex trying to make a bed'],
  },
  clueCrewWords: {
    gameType: 'clue-crew',
    game: 'two teams share a 5x5 board of words. Each team’s clue-giver says one word that links several of their team’s secret words, and the team guesses which words were meant.',
    entry: 'a single everyday word (a noun is best), ideally with more than one meaning or lots of associations, so one clue can link it to others',
    rules: ['One word only: no phrases, names of real people or brands.'],
    format: 'Word',
    examples: ['Anchor', 'Bat', 'Crown', 'Spring'],
  },
  spyfallLocations: {
    gameType: 'spyfall',
    game: 'everyone but the Spy is told the same place and a role there; players question each other to find the Spy, who tries to work out the place.',
    entry: 'a place everyone knows, with an emoji and 5 to 8 roles of people found there',
    rules: [
      'The place should be easy to ask questions about without naming it, and not too close to another common place.',
      'Roles are distinct people you would really meet there, a few words each.',
    ],
    format: 'Emoji | Place | role, role, role',
    examples: ['🚒 | Fire Station | Fire Chief, Rookie, Dalmatian, Dispatcher, Mechanic'],
  },
  wavelengthSpectrums: {
    gameType: 'wavelength',
    game: 'each player writes a one-word or short clue for a hidden spot between two opposite ends; the others drag one shared needle to where they think it falls.',
    entry: 'a pair of opposite ends of one scale, one to three words each',
    rules: [
      'Both ends must be on the same scale, so lots of everyday things sit somewhere between them ("Cold | Hot", "Underrated | Overrated").',
      'Matters of opinion make the best rounds; avoid scales with a single right answer, like dates or sizes you could look up.',
    ],
    format: 'Left end | Right end',
    examples: ['Underrated | Overrated', 'Cold | Hot'],
  },
  bluffFacts: {
    gameType: 'bluff-clash',
    game: 'players see a true fact with a blank, each writes a believable fake answer, then everyone tries to pick the real answer from the fakes.',
    entry: 'a surprising but true fact written with "_____" where the answer goes, the true answer, and 3 to 5 believable wrong answers ("house lies")',
    rules: [
      'The fact must be true and checkable, but obscure enough that most people won’t know it.',
      'The true answer is a word or short phrase. Never write "a _____" or "an _____" in the fact, since the article hints at the answer: put the article in the answers instead, as in the example.',
      'House lies are the same kind of answer as the truth (same grammar, singular or plural, similar length) and sound just as possible, but are clearly different words from it.',
    ],
    format: 'Fact with _____ | Truth | House lie | House lie | House lie',
    examples: ['A group of crows is called _____. | a murder | a party | a flock | a crew'],
  },
};

export type ImportPromptOptions = {
  /** What the entries should be about ("90s movies", "family friendly"). Blank means anything goes. */
  theme?: string;
  count?: number;
  /** Entries already in the list, so the AI doesn't repeat them. */
  existing?: string[];
};

export const IMPORT_COUNT = { min: 5, max: 100, default: 25 };
export function clampCount(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return IMPORT_COUNT.default;
  return Math.min(IMPORT_COUNT.max, Math.max(IMPORT_COUNT.min, v));
}

/** One line per existing entry, so the AI can see what's taken. */
export function describeExisting(key: ImportKey, lists: PromptLists): string[] {
  switch (key) {
    case 'triviaQuestions': return lists.triviaQuestions.map((q) => q.question);
    case 'spyfallLocations': return lists.spyfallLocations.map((l) => l.name);
    case 'wavelengthSpectrums': return lists.wavelengthSpectrums.map((s) => `${s.left} | ${s.right}`);
    case 'bluffFacts': return lists.bluffFacts.map((f) => f.prompt);
    default: return lists[key];
  }
}

export function buildImportPrompt(key: ImportKey, opts: ImportPromptOptions = {}): string {
  const spec = IMPORT_SPECS[key];
  const count = clampCount(opts.count ?? IMPORT_COUNT.default);
  const theme = opts.theme?.trim();
  // All of them: any left out could come back as a repeat. Entries are short, so even a few hundred stay well within what an AI takes.
  const existing = [...new Set((opts.existing || []).map((e) => e.trim()).filter(Boolean))];
  const lines = [
    `Write ${count} new entries for a party game played in a room with friends, on a TV and phones.`,
    '',
    `The game, ${GAME_INFO[spec.gameType].name}: ${spec.game}`,
    `Each entry is ${spec.entry}.`,
    ...spec.rules.map((r) => `• ${r}`),
    theme ? `Theme: ${theme}. Every entry should fit it.` : 'Any topic is fine; mix them up.',
    'Keep them fun, clear to read aloud, and suitable for a mixed group unless the theme says otherwise.',
    '',
    'Reply with only the entries, one per line, in exactly this format:',
    spec.format,
    '',
    'For example:',
    ...spec.examples,
    '',
    'No numbering, bullets, headings, blank lines, code blocks or comments.',
  ];
  if (existing.length) {
    lines.push('', 'These are already in the list. Don\'t repeat them or write close variations:');
    lines.push(...existing.map((e) => `- ${e}`));
  }
  return lines.join('\n');
}

/** The lines of a pasted file or AI reply, without the chatter AIs tend to add. */
function replyLines(text: string, plain: boolean): string[] {
  return text.split(/\r?\n/)
    .map((l) => l.trim())
    // Code fences, and the "---" an AI likes to put between parts.
    .filter((l) => l && !l.startsWith('```') && !/^[-*_=–—]{2,}$/.test(l))
    // "1. ", "2) ", "- ", "* ", "• " in front of a line.
    .map((l) => l.replace(/^(?:\d{1,3}[.)]\s+|[-*•]\s+)/, ''))
    // A plain prompt list has no other way to tell "Here are 25 prompts:" from a prompt.
    .filter((l) => !(plain && /:$/.test(l)))
    .map((l) => (plain ? l.replace(/^(["“])(.*)(["”])$/, '$2') : l).trim())
    .filter(Boolean);
}

const cells = (line: string) => line.split('|').map((p) => p.trim());
const commaList = (text: string) => text.split(',').map((r) => r.trim()).filter(Boolean);

/** Reads import text in the list's line format. Lines that don't fit are skipped. Of a whole-pack reply, only this list's part. */
export function parseImport<K extends ImportKey>(key: K, text: string): PromptLists[K] {
  const parts = packParts(text);
  return parseLines(key, parts ? parts[key] ?? '' : text);
}

function parseLines<K extends ImportKey>(key: K, text: string): PromptLists[K] {
  switch (key) {
    case 'spyfallLocations': {
      // Emoji | Name | role, role, …   (the emoji is optional)
      const out: SpyfallLocation[] = replyLines(text, false).map(cells).filter((c) => c.length >= 2).map((c) => c.length >= 3
        ? { emoji: c[0], name: c[1], roles: commaList(c[2]) }
        : { emoji: '', name: c[0], roles: commaList(c[1]) });
      return out as PromptLists[K];
    }
    case 'wavelengthSpectrums': {
      const out: WavelengthSpectrum[] = replyLines(text, false).map(cells).filter((c) => c.length >= 2 && c[0] && c[1]).map((c) => ({ left: c[0], right: c[1] }));
      return out as PromptLists[K];
    }
    case 'bluffFacts': {
      const out: BluffFact[] = replyLines(text, false).map(cells).filter((c) => c.length >= 2 && c[0] && c[1])
        .map((c) => ({ prompt: c[0], truth: c[1], decoys: c.slice(2).filter(Boolean) }));
      return out as PromptLists[K];
    }
    case 'triviaQuestions': {
      const out: TriviaQuestion[] = [];
      for (const parts of replyLines(text, false).map(cells)) {
        if (parts.length < 6) continue;
        const ans = parseInt(parts[5], 10);
        if (isNaN(ans) || ans < 0 || ans > 3) continue;
        // Four different, non-empty choices, or it can't be played.
        const choices = parts.slice(1, 5);
        if (choices.some((c) => !c) || new Set(choices.map((c) => c.toLowerCase())).size < 4) continue;
        out.push({ question: parts[0], choices: [parts[1], parts[2], parts[3], parts[4]], answer: ans, ...(parts[6] ? { category: parts[6] } : {}) });
      }
      return out as PromptLists[K];
    }
    case 'theFaker':
      return replyLines(text, true).filter((t) => !isFaceTask(t)) as PromptLists[K];
    default:
      return replyLines(text, true) as PromptLists[K];
  }
}

/** For Generate: a message when a reply has nothing to import, null when it does. */
export function checkImport(key: ImportKey, text: string): string | null {
  if (parseImport(key, text).length) return null;
  return `No lines in the "${IMPORT_SPECS[key].format}" format.`;
}

// ── A whole pack in one reply ─────────────────────────────────────────────────

export const PACK_KEYS = Object.keys(IMPORT_SPECS) as ImportKey[];
/** Entries per game. Ten lists of 25 are about as much as an AI writes well in one reply. */
export const PACK_COUNT = { min: 5, max: 25, default: 12 };
export function clampPackCount(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return PACK_COUNT.default;
  return Math.min(PACK_COUNT.max, Math.max(PACK_COUNT.min, v));
}
/** A Clue Crew board takes 25 words, so fewer would be topped up with off-theme ones. */
const packCount = (key: ImportKey, count: number) => (key === 'clueCrewWords' ? Math.max(25, count) : count);

const gameName = (key: ImportKey) => GAME_INFO[IMPORT_SPECS[key].gameType].name;
const heading = (key: ImportKey) => `=== ${gameName(key)} ===`;
const letters = (s: string) => s.replace(/\([^)]*\)/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** The text under each game's heading, or null when it has no headings. Takes "## Quip Clash" and "**Quip Clash (12)**" too. */
function packParts(text: string): Partial<Record<ImportKey, string>> | null {
  const parts: Partial<Record<ImportKey, string>> = {};
  let current: ImportKey | null = null;
  for (const line of text.split(/\r?\n/)) {
    const found = line.includes('|') ? undefined : PACK_KEYS.find((k) => letters(line) === letters(gameName(k)));
    if (found) {
      current = found;
      parts[found] ??= '';
    } else if (current && !/^\s*\(\d+ lines: /.test(line)) parts[current] += `${line}\n`;
  }
  return current ? parts : null;
}

/** One prompt for every list of a pack. `lists` is what the pack holds already, so none of it comes back. */
export function buildPackPrompt({ theme, count, lists }: { theme?: string; count?: number; lists?: PromptLists } = {}): string {
  const each = clampPackCount(count ?? PACK_COUNT.default);
  const about = theme?.trim();
  const lines = [
    `Write a pack of content for ${PACK_KEYS.length} party games played in a room with friends, on a TV and phones. Each game has its own list, described below.`,
    about ? `Theme: ${about}. Every entry in every list should fit it.` : 'Any topic is fine; mix them up.',
    'Keep everything fun, clear to read aloud, and suitable for a mixed group unless the theme says otherwise. Don\'t use the same idea in two lists.',
  ];
  PACK_KEYS.forEach((key, i) => {
    const spec = IMPORT_SPECS[key];
    const existing = lists ? [...new Set(describeExisting(key, lists).map((e) => e.trim()).filter(Boolean))] : [];
    lines.push(
      '',
      `LIST ${i + 1} of ${PACK_KEYS.length}: ${gameName(key)}, ${packCount(key, each)} entries`,
      `The game: ${spec.game}`,
      `Each entry is ${spec.entry}.`,
      ...spec.rules.map((r) => `• ${r}`),
      `Line format: ${spec.format}`,
      ...spec.examples.map((e) => `Example: ${e}`),
      ...(existing.length ? ['Already in the list. Don\'t repeat these or write close variations:', ...existing.map((e) => `- ${e}`)] : []),
    );
  });
  lines.push(
    '',
    'Reply with all the lists in one message, in this order. Put each list under its heading, written exactly as here, with one entry per line in that list\'s format:',
    '',
    ...PACK_KEYS.flatMap((key) => [heading(key), `(${packCount(key, each)} lines: ${IMPORT_SPECS[key].format})`]),
    '',
    'Write every list in full. No numbering, bullets, code blocks, comments or other headings.',
  );
  return lines.join('\n');
}

/** Every list found in a whole-pack reply. Lists that are missing or have no usable lines are left out. */
export function parsePackImport(text: string): Partial<PromptLists> {
  const parts = packParts(text);
  const out: Partial<Record<ImportKey, unknown[]>> = {};
  for (const key of PACK_KEYS) {
    const items = parts?.[key] ? parseLines(key, parts[key]) : [];
    if (items.length) out[key] = items;
  }
  return out as Partial<PromptLists>;
}

/** For Generate: a message when a reply has nothing for any game, null when it does. */
export function checkPackImport(text: string): string | null {
  if (Object.keys(parsePackImport(text)).length) return null;
  return packParts(text) ? 'No lines under the headings in the formats asked for.' : `No game headings in it, like "${heading('quipClash')}".`;
}
