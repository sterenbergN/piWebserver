import fs from 'fs/promises';
import path from 'path';
import { readJson, updateJson, writeJsonAtomic } from '@/lib/json-store';
import { BUILT_IN_PACKS } from './prompt-packs';
import {
  DEFAULT_BLUFF_FACTS,
  DEFAULT_CLUE_CREW_WORDS,
  DEFAULT_HERD_PROMPTS,
  DEFAULT_SPYFALL_LOCATIONS,
  DEFAULT_TELEPHONE_PROMPTS,
  DEFAULT_WAVELENGTH_SPECTRUMS,
} from './default-game-content';

const DATA_DIR = path.join(process.cwd(), '.data');
const PROMPTS_FILE = path.join(DATA_DIR, 'party-prompts.json');

export interface TriviaQuestion {
  question: string;
  choices: [string, string, string, string]; // exactly 4
  answer: number; // 0-indexed correct choice
  category?: string;
  /** Only on a host's own study questions (see lib/study/games.ts). */
  explanation?: string;
  studyId?: string;
  choiceMap?: number[];
}

export interface SpyfallLocation {
  name: string;
  emoji: string;
  roles: string[]; // at least one; handed out round-robin when players outnumber them
}

export interface WavelengthSpectrum {
  left: string;
  right: string;
}

export interface BluffFact {
  prompt: string; // contains "_____" where the answer goes
  truth: string;
  decoys: string[]; // house lies that top up a short ballot (0–5)
}

export interface PromptLists {
  quipClash: string[];
  theFaker: string[];
  triviaQuestions: TriviaQuestion[];
  bracketBattles: string[];
  spyfallLocations: SpyfallLocation[];
  herdMentality: string[];
  wavelengthSpectrums: WavelengthSpectrum[];
  bluffFacts: BluffFact[];
  emojiTelephone: string[];
  /** Clue Crew's board words, one word each. */
  clueCrewWords: string[];
}

export const PROMPT_LIST_KEYS = [
  'quipClash', 'theFaker', 'triviaQuestions', 'bracketBattles',
  'spyfallLocations', 'herdMentality', 'wavelengthSpectrums', 'bluffFacts', 'emojiTelephone', 'clueCrewWords',
] as const satisfies readonly (keyof PromptLists)[];

/** Packs saved before a list existed simply don't have it yet. */
export function emptyLists(): PromptLists {
  return {
    quipClash: [], theFaker: [], triviaQuestions: [], bracketBattles: [],
    spyfallLocations: [], herdMentality: [], wavelengthSpectrums: [], bluffFacts: [], emojiTelephone: [], clueCrewWords: [],
  };
}

/** A themed set of prompts the host can switch on per room. */
export interface PromptPack extends PromptLists {
  id: string;
  name: string;
  emoji: string;
}

/** The top-level lists are the "Classic" pack; themed packs sit alongside. */
export interface PromptsData extends PromptLists {
  packs?: PromptPack[];
}

export const CLASSIC_PACK_ID = 'classic';
const MAX_PACKS = 20;

const DEFAULT_PROMPTS: PromptLists = {
  quipClash: [
    "A bad name for a pet dog",
    "The worst thing to say at a funeral",
    "A secret weapon nobody knows about",
    "What you wouldn't want to find in your burger",
    "A bad super power",
    "The worst theme for a party",
    "What's actually at the end of the rainbow?",
    "A weird thing to collect",
    "The worst thing to hear from your doctor",
    "What the monster under the bed is actually afraid of",
    "A terrible name for a restaurant",
    "What really killed the dinosaurs?",
    "The worst thing to accidentally text your boss",
    "A new Olympic sport that would be terrible",
    "What aliens actually think of us",
    "A terrible idea for a candle scent",
    "What your dog is actually thinking",
    "The worst thing to find in your hotel room",
    "A bad excuse for being late",
    "What you don't want to see in the rearview mirror"
  ],
  theFaker: [
    "Raise your hand if you have ever broken a bone.",
    "Raise your hand if you have peed in a pool.",
    "Point to the person who is most likely to survive a zombie apocalypse.",
    "Hold up the number of fingers for how many speeding tickets you've had.",
    "Point to the person you think is the smartest in the room.",
    "Make a face that shows how you feel about spicy food.",
    "Raise your hand if you have gone skydiving.",
    "Point to the person who takes the longest to get ready.",
    "Show on your fingers how many cups of coffee you had today.",
    "Raise your hand if you have ever eaten a bug.",
    "Point to the person most likely to get arrested.",
    "Show on your fingers how many siblings you have.",
    "Make a face that shows how you feel about your boss.",
    "Raise your hand if you have a tattoo.",
    "Point to the person who is the worst driver.",
    "Show on your fingers how many days a week you workout.",
    "Raise your hand if you have ever cried at a movie.",
    "Point to the person who is most likely to become internet famous.",
    "Make a face that shows how you feel about waking up early.",
    "Raise your hand if you have ever been on TV."
  ],
  triviaQuestions: [
    { question: "What is the capital of France?", choices: ["London", "Berlin", "Paris", "Madrid"], answer: 2, category: "Geography" },
    { question: "How many sides does a hexagon have?", choices: ["5", "6", "7", "8"], answer: 1, category: "Math" },
    { question: "What planet is known as the Red Planet?", choices: ["Venus", "Jupiter", "Saturn", "Mars"], answer: 3, category: "Science" },
    { question: "Which element has the chemical symbol 'O'?", choices: ["Gold", "Oxygen", "Osmium", "Iron"], answer: 1, category: "Science" },
    { question: "Who painted the Mona Lisa?", choices: ["Van Gogh", "Picasso", "Leonardo da Vinci", "Monet"], answer: 2, category: "Art" },
    { question: "What is the largest ocean on Earth?", choices: ["Atlantic", "Indian", "Arctic", "Pacific"], answer: 3, category: "Geography" },
    { question: "In what year did World War II end?", choices: ["1943", "1944", "1945", "1946"], answer: 2, category: "History" },
    { question: "What is the speed of light (approximately)?", choices: ["150,000 km/s", "200,000 km/s", "300,000 km/s", "400,000 km/s"], answer: 2, category: "Science" },
    { question: "How many strings does a standard guitar have?", choices: ["4", "5", "6", "7"], answer: 2, category: "Music" },
    { question: "What is the smallest prime number?", choices: ["0", "1", "2", "3"], answer: 2, category: "Math" },
    { question: "Which country invented pizza?", choices: ["France", "Italy", "Greece", "Spain"], answer: 1, category: "Food" },
    { question: "What gas do plants absorb from the atmosphere?", choices: ["Oxygen", "Nitrogen", "Carbon Dioxide", "Helium"], answer: 2, category: "Science" },
    { question: "How many bones are in the adult human body?", choices: ["186", "206", "226", "246"], answer: 1, category: "Science" },
    { question: "Who wrote 'Romeo and Juliet'?", choices: ["Charles Dickens", "William Shakespeare", "Jane Austen", "Mark Twain"], answer: 1, category: "Literature" },
    { question: "What is the chemical formula for water?", choices: ["HO", "H2O", "H3O", "HO2"], answer: 1, category: "Science" },
    { question: "Which is the longest river in the world?", choices: ["Amazon", "Yangtze", "Mississippi", "Nile"], answer: 3, category: "Geography" },
    { question: "What year was the iPhone first released?", choices: ["2005", "2006", "2007", "2008"], answer: 2, category: "Technology" },
    { question: "How many players are on a standard football (soccer) team?", choices: ["9", "10", "11", "12"], answer: 2, category: "Sports" },
    { question: "What is the currency of Japan?", choices: ["Yuan", "Won", "Ringgit", "Yen"], answer: 3, category: "Geography" },
    { question: "Who was the first person to walk on the moon?", choices: ["Buzz Aldrin", "Neil Armstrong", "Yuri Gagarin", "John Glenn"], answer: 1, category: "History" },
    { question: "What is the largest mammal?", choices: ["African Elephant", "Blue Whale", "Giraffe", "Hippopotamus"], answer: 1, category: "Science" },
    { question: "Which programming language is Python named after?", choices: ["A snake", "A Greek god", "Monty Python", "A mathematician"], answer: 2, category: "Technology" },
    { question: "How many continents are there on Earth?", choices: ["5", "6", "7", "8"], answer: 2, category: "Geography" },
    { question: "What is the square root of 144?", choices: ["11", "12", "13", "14"], answer: 1, category: "Math" },
    { question: "Which country has the most natural lakes?", choices: ["Russia", "USA", "Brazil", "Canada"], answer: 3, category: "Geography" },
    { question: "What is the hardest natural substance on Earth?", choices: ["Quartz", "Titanium", "Diamond", "Sapphire"], answer: 2, category: "Science" },
    { question: "In what decade was the internet invented?", choices: ["1960s", "1970s", "1980s", "1990s"], answer: 1, category: "Technology" },
    { question: "How many keys does a standard piano have?", choices: ["72", "76", "80", "88"], answer: 3, category: "Music" },
    { question: "What is the national animal of Australia?", choices: ["Koala", "Kangaroo", "Platypus", "Emu"], answer: 1, category: "Geography" },
    { question: "Which gas makes up most of Earth's atmosphere?", choices: ["Oxygen", "Carbon Dioxide", "Nitrogen", "Argon"], answer: 2, category: "Science" },
  ],
  bracketBattles: [
    "The absolute worst thing to say on a first date",
    "A terrible name for a new cryptocurrency",
    "The most useless superpower you could possibly have",
    "A completely inappropriate song to play at a funeral",
    "The worst thing to find under your bed",
    "An awful idea for a new reality TV show",
    "The worst excuse for calling into work sick",
    "A bad name for a retirement home",
    "The worst tattoo to get on your forehead",
    "A terrible thing to yell out during a quiet movie",
    "The worst feature to add to a smartphone",
    "A horrifying flavor of ice cream",
    "The absolute worst mascot for a high school",
    "A terrible catchphrase for an action hero",
    "The worst thing to hear the pilot say mid-flight"
  ],
  spyfallLocations: DEFAULT_SPYFALL_LOCATIONS,
  herdMentality: DEFAULT_HERD_PROMPTS,
  wavelengthSpectrums: DEFAULT_WAVELENGTH_SPECTRUMS,
  bluffFacts: DEFAULT_BLUFF_FACTS,
  emojiTelephone: DEFAULT_TELEPHONE_PROMPTS,
  clueCrewWords: DEFAULT_CLUE_CREW_WORDS,
};

const MAX_PROMPT_LENGTH = 200;
/** A board word has to fit on a card. */
const MAX_BOARD_WORD = 16;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_PROMPT_LENGTH) : '';
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function cleanTrivia(value: unknown): TriviaQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: TriviaQuestion[] = [];
  for (const raw of value) {
    const question = cleanText(raw?.question);
    const choices = Array.isArray(raw?.choices) ? raw.choices.slice(0, 4).map(cleanText) : [];
    const answer = Number(raw?.answer);
    if (!question || choices.length !== 4 || choices.some((c: string) => !c)) continue;
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) continue;
    const category = cleanText(raw?.category);
    out.push({ question, choices: choices as TriviaQuestion['choices'], answer, ...(category ? { category } : {}) });
  }
  return out;
}

function cleanLocations(value: unknown): SpyfallLocation[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: SpyfallLocation[] = [];
  for (const raw of value) {
    const name = cleanText(raw?.name).slice(0, 40);
    const roles = cleanList(raw?.roles).map((r) => r.slice(0, 40)).slice(0, 16);
    if (!name || !roles.length || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, emoji: cleanText(raw?.emoji).slice(0, 8) || '📍', roles });
  }
  return out;
}

function cleanSpectrums(value: unknown): WavelengthSpectrum[] {
  if (!Array.isArray(value)) return [];
  const out: WavelengthSpectrum[] = [];
  for (const raw of value) {
    const left = cleanText(raw?.left).slice(0, 40);
    const right = cleanText(raw?.right).slice(0, 40);
    if (left && right) out.push({ left, right });
  }
  return out;
}

function cleanBluffFacts(value: unknown): BluffFact[] {
  if (!Array.isArray(value)) return [];
  const out: BluffFact[] = [];
  for (const raw of value) {
    const prompt = cleanText(raw?.prompt);
    const truth = cleanText(raw?.truth).slice(0, 80);
    if (!prompt || !truth) continue;
    const decoys = cleanList(raw?.decoys)
      .map((d) => d.slice(0, 80))
      .filter((d) => d.toLowerCase() !== truth.toLowerCase())
      .slice(0, 5);
    out.push({ prompt, truth, decoys });
  }
  return out;
}

function cleanLists(input: any): PromptLists {
  return {
    quipClash: cleanList(input?.quipClash),
    theFaker: cleanList(input?.theFaker),
    bracketBattles: cleanList(input?.bracketBattles),
    triviaQuestions: cleanTrivia(input?.triviaQuestions),
    spyfallLocations: cleanLocations(input?.spyfallLocations),
    herdMentality: cleanList(input?.herdMentality),
    wavelengthSpectrums: cleanSpectrums(input?.wavelengthSpectrums),
    bluffFacts: cleanBluffFacts(input?.bluffFacts),
    emojiTelephone: cleanList(input?.emojiTelephone),
    clueCrewWords: cleanList(input?.clueCrewWords).map((w) => w.slice(0, MAX_BOARD_WORD)),
  };
}

function cleanPacks(value: unknown): PromptPack[] {
  if (!Array.isArray(value)) return [];
  const used = new Set([CLASSIC_PACK_ID]);
  const packs: PromptPack[] = [];
  for (const raw of value.slice(0, MAX_PACKS)) {
    const name = cleanText(raw?.name).slice(0, 40);
    if (!name) continue;
    let id = (cleanText(raw?.id) || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pack';
    const base = id;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    const emoji = cleanText(raw?.emoji).slice(0, 8) || '🎲';
    packs.push({ id, name, emoji, ...cleanLists(raw) });
  }
  return packs;
}

/** Trim, de-duplicate and drop incomplete entries so a bad save can't break a game. */
export function normalizePrompts(input: (Partial<Record<keyof PromptLists, unknown>> & { packs?: unknown }) | null | undefined): PromptsData {
  return { ...cleanLists(input), packs: cleanPacks(input?.packs) };
}

/** Summary of every pack for pickers (no trivia answers). */
export function listPacks(data: PromptsData) {
  const count = (l: PromptLists) =>
    Object.fromEntries(PROMPT_LIST_KEYS.map((k) => [k, l[k]?.length || 0])) as Record<keyof PromptLists, number>;
  return [
    { id: CLASSIC_PACK_ID, name: 'Classic', emoji: '🎉', counts: count(data) },
    ...(data.packs || []).map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, counts: count(p) })),
  ];
}

/** Union of one list across the chosen packs (Classic if none chosen or all empty). */
function pool<K extends keyof PromptLists>(data: PromptsData, key: K, packIds?: string[]): PromptLists[K] {
  const chosen = packIds && packIds.length ? packIds : [CLASSIC_PACK_ID];
  const sources: PromptLists[] = chosen
    .map((id) => (id === CLASSIC_PACK_ID ? data : data.packs?.find((p) => p.id === id)))
    .filter((p): p is PromptLists => !!p);
  const merged = sources.flatMap((p) => (p[key] || []) as unknown[]);
  if (merged.length > 0) return merged as PromptLists[K];
  return (data[key].length ? data[key] : DEFAULT_PROMPTS[key]) as PromptLists[K];
}

export async function getPrompts(): Promise<PromptsData> {
  let parsed: Partial<PromptsData> | null = null;
  try {
    parsed = JSON.parse(await fs.readFile(PROMPTS_FILE, 'utf-8'));
  } catch {
    const fresh = { ...DEFAULT_PROMPTS, packs: BUILT_IN_PACKS };
    await savePrompts(fresh).catch((err) => console.error('Error saving prompts', err));
    return fresh;
  }
  // Back-fill lists (and the themed packs) missing from older installs; a pack
  // saved before a list existed gets it empty, so the game falls back to Classic.
  const lists = Object.fromEntries(PROMPT_LIST_KEYS.map((k) => [k, parsed?.[k] ?? DEFAULT_PROMPTS[k]])) as unknown as PromptLists;
  return {
    ...lists,
    packs: (parsed?.packs ?? BUILT_IN_PACKS).map((pk) => ({ ...emptyLists(), ...pk })),
  };
}

export async function savePrompts(prompts: PromptsData): Promise<void> {
  await writeJsonAtomic(PROMPTS_FILE, prompts, true);
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Draws without repeats until the pool runs out, then reshuffles for the rest.
function draw<T>(list: T[], count: number): T[] {
  const result: T[] = [];
  while (result.length < count && list.length > 0) result.push(...shuffled(list).slice(0, count - result.length));
  return result;
}

// ── Not repeating within a party (or next week's) ──────────────────────────────

/** What a room has already been shown, per list, oldest first. Kept on the room, so it lasts between games. */
export type SeenContent = Record<string, string[]>;
export type SeenRoom = { seen?: SeenContent };
/** Plenty for a long night; past it the oldest are forgotten first. */
const SEEN_CAP = 600;

const contentKey = (item: unknown): string => {
  if (typeof item === 'string') return item.slice(0, 200);
  const o = item as { question?: unknown; name?: unknown; prompt?: unknown; left?: unknown; right?: unknown };
  const key = o?.question ?? o?.name ?? o?.prompt ?? (o?.left !== undefined ? `${o.left}|${o.right}` : undefined);
  return (typeof key === 'string' ? key : JSON.stringify(item)).slice(0, 200);
};

/**
 * Up to `count` entries, ones this room hasn't seen first. Once everything has been seen, ones
 * seen longest ago come back, shuffled (not in the order they came last time, so a second game of
 * the night doesn't ask the same questions in the same order). With `repeat`, a pool smaller than
 * `count` repeats to fill it. Records what was picked on the room.
 */
export function drawFresh<T>(room: SeenRoom | undefined, listKey: string, list: T[], count: number, repeat = false): T[] {
  const byKey = new Map<string, T>();
  for (const item of list) if (!byKey.has(contentKey(item))) byKey.set(contentKey(item), item);
  const seen = room?.seen?.[listKey] ?? [];
  const seenSet = new Set(seen);
  const unseen = shuffled([...byKey.keys()].filter((k) => !seenSet.has(k))).slice(0, count);
  const need = count - unseen.length;
  let refill: string[] = [];
  if (need > 0) {
    // The ones seen longest ago come back, in a new order.
    refill = shuffled(seen.filter((k) => byKey.has(k)).slice(0, need));
  }
  const keys = [...unseen, ...refill];
  const picked = keys.map((k) => byKey.get(k)!);
  if (repeat && picked.length < count && picked.length > 0) picked.push(...draw(picked, count - picked.length));
  if (room) {
    const chosen = new Set(keys);
    room.seen = { ...room.seen, [listKey]: [...seen.filter((k) => !chosen.has(k)), ...keys].slice(-SEEN_CAP) };
  }
  return picked;
}

// The household's memory: every room's `seen` is merged in here when the room is saved, and a
// new room starts from it, so next week's party doesn't open with last week's questions. Not a
// 4-letter name, so it can never be mistaken for a room file (room codes are 4 capitals).
const HOUSEHOLD_SEEN_FILE = path.join(DATA_DIR, 'party', 'household-seen.json');

/** What the household has seen, per list, oldest first. */
export async function loadHouseholdSeen(): Promise<SeenContent> {
  const data = await readJson<SeenContent>(HOUSEHOLD_SEEN_FILE, {}).catch(() => ({} as SeenContent));
  const clean: SeenContent = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (Array.isArray(v)) clean[k] = v.filter((x): x is string => typeof x === 'string').slice(-SEEN_CAP);
  }
  return clean;
}

/** Merge a room's memory into the household's (newest last, capped per list). */
export async function rememberHouseholdSeen(seen: SeenContent | undefined): Promise<void> {
  if (!seen || !Object.keys(seen).length) return;
  await updateJson<SeenContent>(HOUSEHOLD_SEEN_FILE, {}, (all) => {
    for (const [list, keys] of Object.entries(seen)) {
      if (!Array.isArray(keys)) continue;
      const fresh = new Set(keys);
      all[list] = [...(Array.isArray(all[list]) ? all[list] : []).filter((k) => !fresh.has(k)), ...keys].slice(-SEEN_CAP);
    }
  });
}

/** Whether the room has seen this entry of a list (for games that pick from a board they show, like Spyfall). */
export const seenBefore = (room: SeenRoom | undefined, listKey: string, item: unknown) => !!room?.seen?.[listKey]?.includes(contentKey(item));

/** Mark entries seen without drawing them. */
export function markSeen(room: SeenRoom, listKey: string, items: unknown[]) {
  const keys = items.map(contentKey);
  const chosen = new Set(keys);
  room.seen = { ...room.seen, [listKey]: [...(room.seen?.[listKey] ?? []).filter((k) => !chosen.has(k)), ...keys].slice(-SEEN_CAP) };
}

const LIST_FOR = { 'quip-clash': 'quipClash', 'the-faker': 'theFaker', 'bracket-battles': 'bracketBattles' } as const;

export async function getRandomPrompts(gameType: keyof typeof LIST_FOR, count: number, packIds?: string[], room?: SeenRoom): Promise<string[]> {
  return drawFresh(room, LIST_FOR[gameType], pool(await getPrompts(), LIST_FOR[gameType], packIds), count, true);
}

export async function getRandomTriviaQuestions(count: number, packIds?: string[], room?: SeenRoom): Promise<TriviaQuestion[]> {
  return drawFresh(room, 'triviaQuestions', pool(await getPrompts(), 'triviaQuestions', packIds), count, true);
}

/** Up to `count` distinct entries of one list from the chosen packs (fewer if the pool is smaller), unseen in this room first. */
export async function getGameContent<K extends 'spyfallLocations' | 'herdMentality' | 'wavelengthSpectrums' | 'bluffFacts' | 'emojiTelephone' | 'clueCrewWords'>(
  key: K, count: number, packIds?: string[], room?: SeenRoom,
): Promise<PromptLists[K]> {
  return drawFresh(room, key, pool(await getPrompts(), key, packIds) as unknown[], count) as PromptLists[K];
}

/** Like getGameContent, but unseen in this room first, and repeating once the pool runs out (for games that need exactly `count`). */
export async function drawGameContent<K extends 'herdMentality' | 'wavelengthSpectrums' | 'bluffFacts' | 'emojiTelephone'>(
  key: K, count: number, packIds?: string[], room?: SeenRoom,
): Promise<PromptLists[K]> {
  return drawFresh(room, key, pool(await getPrompts(), key, packIds) as unknown[], count, true) as PromptLists[K];
}
