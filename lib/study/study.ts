// The study room's tests and miss bank. A test is pasted in from whatever AI
// wrote it; attempts keep the answers you gave and are graded against the
// current question, so fixing a wrong answer key regrades them. Questions you
// miss come back on a widening schedule until you've shown you know them. Pure,
// so the server, the browser and the tests share it.

import { addDays, isDateKey, type DateKey } from '@/lib/habits/dates';
import { repairMathEscapes, repairStoredMath } from './math';

/** The PANCE blueprint's organ systems. A question names one so the coverage map can count it. */
export const PANCE_SYSTEMS = [
  'Cardiovascular', 'Dermatologic', 'EENT', 'Endocrine', 'Gastrointestinal/Nutritional', 'Genitourinary',
  'Hematologic', 'Infectious Diseases', 'Musculoskeletal', 'Neurologic', 'Psychiatric/Behavioral', 'Pulmonary',
  'Renal', 'Reproductive',
] as const;
export type PanceSystem = (typeof PANCE_SYSTEMS)[number];

export type StudyQuestion = {
  id: string;
  /** Markdown with $math$. */
  stem: string;
  choices: string[];
  /** Indexes into `choices`: more than one means "select all that apply". */
  correct: number[];
  explanation: string;
  /** Why each choice is wrong, by index ('' where there's nothing to say). */
  whyWrong?: string[];
  /** The line of her notes this came from, so a made-up "fact" is easy to catch. */
  quote?: string;
  topic: string;
  system?: PanceSystem;
};

export type StudyTest = {
  id: string;
  title: string;
  course: string;
  createdAt: string;
  questions: StudyQuestion[];
  /** The set it belongs to, if any. */
  setId?: string;
  /** How hard it was asked to be, 1 to 5. */
  difficulty?: number;
  /** Added from someone else's shared test (see sharing.ts). */
  source?: { shareId: string; by: string; addedAt: string };
};

export type PromptStyle = 'vignette' | 'recall' | 'mixed';
export const MAX_DIFFICULTY = 5;

/** Tests on one subject, kept together, with how their prompt was made so the next one starts there. */
export type StudySet = { id: string; title: string; course: string; focus: string; style: PromptStyle; count: number; difficulty: number; createdAt: string };
export type TestsData = { tests: StudyTest[]; sets: StudySet[] };

export type AttemptMode = 'exam' | 'tutor';
export type Attempt = {
  id: string;
  testId: string;
  mode: AttemptMode;
  questionIds: string[];
  /** Shuffles the choices, the same way each time this attempt is opened. */
  seed: number;
  startedAt: string;
  /** Unset while it's still being taken. */
  finishedAt?: string;
  /** Your local day when you handed it in. */
  finishedOn?: DateKey;
  elapsed: number;
  answers: Record<string, number[]>;
  /** "Not sure" marks: a lucky guess still comes back for another look. */
  flagged: string[];
};

export type MissState = 'active' | 'cleared' | 'anki';
export type Miss = {
  questionId: string;
  testId: string;
  /** How far along the schedule it is: an index into REVIEW_DAYS. */
  box: number;
  dueOn: DateKey;
  firstOn: DateKey;
  lastSeen: DateKey;
  lastReviewedOn?: DateKey;
  misses: number;
  rights: number;
  state: MissState;
  exportedAt?: string;
};

export type ProgressData = {
  attempts: Attempt[];
  misses: Record<string, Miss>;
  /** The days you answered reviews. */
  reviewDays: DateKey[];
  /** Her latest answer to each question in a game or review, for the map. */
  gameAnswers: Record<string, { testId: string; answer: number[]; at: string; system?: PanceSystem; topic?: string }>;
  /** The Night Shift's running totals. */
  games?: { runs: number; survived: number; best: number; bestHours: number; lastOn?: DateKey };
};

export type StudyErrorKind = 'input' | 'missing';
export class StudyInputError extends Error {
  constructor(message: string, public kind: StudyErrorKind = 'input') { super(message); }
}

/** Days until a miss comes back: tomorrow, then wider each time you get it right. Right on the last one clears it. */
export const REVIEW_DAYS = [1, 3, 7, 14, 30];
/** A correct answer you marked "not sure" starts here instead. */
const UNSURE_BOX = 1;

const LIMITS = { questions: 300, tests: 2000, stem: 6000, choice: 1500, explanation: 8000, quote: 2000, topic: 80, title: 120, course: 80, choices: 8 };

export const emptyTests = (): TestsData => ({ tests: [], sets: [] });
export const emptyProgress = (): ProgressData => ({ attempts: [], misses: {}, reviewDays: [], gameAnswers: {} });

/** Tests saved before math was repaired on the way in may hold a form feed where `\\frac` should be. */
const BROKEN_MATH = /[\b\f\n\r\t][a-zA-Z]/;
function mendQuestion(q: StudyQuestion) {
  const mend = (text: string) => (BROKEN_MATH.test(text) ? repairStoredMath(text) : text);
  q.stem = mend(q.stem);
  q.explanation = mend(q.explanation ?? '');
  q.choices = q.choices.map(mend);
  if (q.whyWrong) q.whyWrong = q.whyWrong.map(mend);
  if (q.quote) q.quote = mend(q.quote);
}

export function normalizeTests(raw: Partial<TestsData> | null | undefined): TestsData {
  const tests = Array.isArray(raw?.tests) ? raw.tests : [];
  for (const test of tests) if (Array.isArray(test?.questions)) test.questions.forEach(mendQuestion);
  return { tests, sets: Array.isArray(raw?.sets) ? raw.sets : [] };
}

function normalizeMisses(raw: unknown): Record<string, Miss> {
  if (!isRecord(raw)) return {};
  const out: Record<string, Miss> = {};
  for (const entry of Object.values(raw)) {
    if (!isRecord(entry) || typeof entry.questionId !== 'string' || !entry.questionId) continue;
    const miss = entry as unknown as Miss;
    const id = miss.questionId;
    const prev = out[id];
    if (!prev) {
      out[id] = { ...miss };
      continue;
    }
    const pickActive = prev.state !== 'active' && miss.state === 'active';
    const bothActive = prev.state === 'active' && miss.state === 'active';
    const preferEarlierDue = bothActive && (miss.dueOn || '') < (prev.dueOn || '');
    const base = pickActive || preferEarlierDue ? miss : prev;
    const lastReviewedOn = (prev.lastReviewedOn ?? '') >= (miss.lastReviewedOn ?? '') ? prev.lastReviewedOn : miss.lastReviewedOn;
    out[id] = {
      ...base,
      firstOn: prev.firstOn && miss.firstOn ? (prev.firstOn < miss.firstOn ? prev.firstOn : miss.firstOn) : (prev.firstOn || miss.firstOn),
      lastSeen: prev.lastSeen && miss.lastSeen ? (prev.lastSeen > miss.lastSeen ? prev.lastSeen : miss.lastSeen) : (prev.lastSeen || miss.lastSeen),
      misses: Math.max(Number(prev.misses) || 0, Number(miss.misses) || 0),
      rights: Math.max(Number(prev.rights) || 0, Number(miss.rights) || 0),
      ...(lastReviewedOn ? { lastReviewedOn } : {}),
    };
  }
  return out;
}

export function normalizeProgress(raw: Partial<ProgressData> | null | undefined): ProgressData {
  return {
    attempts: Array.isArray(raw?.attempts) ? raw.attempts : [],
    misses: normalizeMisses(raw?.misses),
    reviewDays: Array.isArray(raw?.reviewDays) ? raw.reviewDays : [],
    gameAnswers: raw?.gameAnswers && typeof raw.gameAnswers === 'object' ? raw.gameAnswers : {},
    ...(raw?.games ? { games: raw.games } : {}),
  };
}

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const letter = (i: number) => String.fromCharCode(65 + i);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export const choiceLetter = letter;

// ── Reading what an AI wrote ─────────────────────────────────────────────────

/** Whatever complete `{…}` objects start in `text`: what's left of a reply that was cut off. */
function completeObjects(text: string) {
  const found: unknown[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') {
      if (depth++ === 0) start = i;
    } else if (c === '}' && depth > 0 && --depth === 0) {
      try { found.push(JSON.parse(text.slice(start, i + 1).replace(/,(\s*[}\]])/g, '$1'))); } catch { /* skip that one */ }
    }
  }
  return found;
}

function scanBalancedEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') {
      if (!stack.length || stack[stack.length - 1] !== c) return -1;
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return -1;
}

function tryParseJson(slice: string): { ok: true; value: unknown } | { ok: false } {
  for (const candidate of [slice, slice.replace(/,(\s*[}\]])/g, '$1')]) {
    try { return { ok: true, value: JSON.parse(candidate) }; } catch { /* try the next */ }
  }
  return { ok: false };
}

const ARRAY_KEYS = new Set(['questions', 'cards', 'cases', 'grids', 'deadlines', 'tasks', 'items']);

function scanStringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') return i;
  }
  return -1;
}

/** Salvage outer metadata fields, any finished arrays, and complete objects inside a truncated root object. */
function recoverTruncatedObject(text: string): { value: Record<string, unknown>; recovered: number } | null {
  if (text[0] !== '{') return null;
  const out: Record<string, unknown> = {};
  let recovered = 0;
  let pos = 1;
  while (pos < text.length) {
    while (pos < text.length && /[\s,]/.test(text[pos])) pos++;
    if (pos >= text.length || text[pos] === '}') break;
    if (text[pos] !== '"') break;
    const keyEnd = scanStringEnd(text, pos);
    if (keyEnd < 0) break;
    const key = tryParseJson(text.slice(pos, keyEnd + 1));
    if (!key.ok || typeof key.value !== 'string') break;
    pos = keyEnd + 1;
    while (pos < text.length && /\s/.test(text[pos])) pos++;
    if (text[pos] !== ':') break;
    pos++;
    while (pos < text.length && /\s/.test(text[pos])) pos++;
    if (pos >= text.length) break;
    const ch = text[pos];
    if (ch === '"') {
      const end = scanStringEnd(text, pos);
      if (end < 0) break;
      const parsed = tryParseJson(text.slice(pos, end + 1));
      if (parsed.ok) out[key.value] = parsed.value;
      pos = end + 1;
    } else if (ch === '{') {
      const end = scanBalancedEnd(text, pos);
      if (end < 0) break;
      const parsed = tryParseJson(text.slice(pos, end + 1));
      if (parsed.ok) out[key.value] = parsed.value;
      pos = end + 1;
    } else if (ch === '[') {
      const end = scanBalancedEnd(text, pos);
      if (end >= 0) {
        const parsed = tryParseJson(text.slice(pos, end + 1));
        if (parsed.ok) {
          out[key.value] = parsed.value;
          if (Array.isArray(parsed.value)) recovered += parsed.value.filter(isRecord).length;
        }
        pos = end + 1;
      } else {
        const objs = completeObjects(text.slice(pos)).filter(isRecord);
        out[key.value] = objs;
        recovered += objs.length;
        break;
      }
    } else {
      const m = text.slice(pos).match(/^[^,\s}\]]+/);
      if (!m) break;
      const parsed = tryParseJson(m[0]);
      if (parsed.ok) out[key.value] = parsed.value;
      pos += m[0].length;
    }
  }
  return recovered > 0 ? { value: out, recovered } : null;
}

function recoverTruncated(text: string): unknown | null {
  if (text[0] === '{') {
    const structured = recoverTruncatedObject(text);
    if (structured) return structured.value;
  }
  const markerRe = /"(questions|cards|cases|grids|deadlines|tasks)"\s*:\s*\[/;
  const marker = markerRe.exec(text);
  if (marker) {
    const arrayKey = marker[1];
    const objects = completeObjects(text.slice(marker.index + marker[0].length - 1)).filter(isRecord);
    if (objects.length) return { [arrayKey]: objects };
  }
  if (text[0] === '[') {
    const objects = completeObjects(text).filter(isRecord);
    if (objects.length) return objects;
  }
  const objects = completeObjects(text).filter(isRecord);
  return objects.length && ARRAY_KEYS.size ? { questions: objects } : null;
}

/** The JSON in an AI's reply: code fences, chatter around it and trailing commas are all forgiven. */
export function readReply(text: string): { value: unknown; cutOff: boolean } {
  const unfenced = repairMathEscapes(text.replace(/```[a-z]*\s*\n?/gi, '').replace(/```/g, ''));
  let fallback: unknown;
  let hasFallback = false;
  let sawStart = false;
  for (let i = 0; i < unfenced.length; i++) {
    const c = unfenced[i];
    if (c !== '{' && c !== '[') continue;
    sawStart = true;
    const end = scanBalancedEnd(unfenced, i);
    if (end >= 0) {
      const parsed = tryParseJson(unfenced.slice(i, end + 1));
      if (parsed.ok) {
        const v = parsed.value;
        if (isRecord(v) || (Array.isArray(v) && v.some(isRecord))) return { value: v, cutOff: false };
        if (!hasFallback) { fallback = v; hasFallback = true; }
        i = end;
      }
      continue;
    }
    const slice = unfenced.slice(i);
    if (/^(?:\{\s*"|\[\s*(?:\{|\[|"))/.test(slice)) {
      const recovered = recoverTruncated(slice);
      if (recovered !== null) return { value: recovered, cutOff: true };
    }
  }
  if (!sawStart) throw new StudyInputError('I couldn’t find any JSON in that. Paste the whole reply, including the part in the code block.');
  if (hasFallback) return { value: fallback, cutOff: false };
  const start = unfenced.search(/[{[]/);
  const fallbackRecovered = start >= 0 ? recoverTruncated(unfenced.slice(start)) : null;
  if (fallbackRecovered !== null) return { value: fallbackRecovered, cutOff: true };
  throw new StudyInputError('That isn’t valid JSON, and no whole questions could be read from it. Ask the AI to send it again as one JSON code block.');
}

const stripLabel = (text: string) =>
  text
    .replace(/^(?:\([A-Ha-h1-8]\)|[A-Ha-h1-8]\)|[A-Ha-h1-8][.:]\s+)\s*/, '')
    .trim();

function resolveAnswerToken(raw: unknown, choices: string[]): number | string {
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw)) return 'the answer must be a choice letter or index';
    if (raw < 0 || raw >= choices.length) return `its answer "${raw}" is past the last choice`;
    return raw;
  }
  if (typeof raw !== 'string' || !raw.trim()) return 'it has no answer';
  const text = raw.trim();
  const stripped = stripLabel(text).toLowerCase();
  const exact = choices.findIndex((c) => c.toLowerCase() === text.toLowerCase() || (!!stripped && c.toLowerCase() === stripped));
  if (exact >= 0) return exact;

  const letterMatch = text.match(/^(?:(?:option|choice)\s+)?\(?([A-Za-z])\)?(?:$|[.):]|\s+[-–—]\s+)/i);
  if (letterMatch) {
    const l = letterMatch[1];
    const index = l.toUpperCase().charCodeAt(0) - 65;
    if (index < 0 || index >= choices.length) return `its answer "${l}" is past the last choice`;
    return index;
  }
  const numMatch = text.match(/^(?:(?:option|choice)\s+)?\(?([1-9]\d*)\)?(?:$|[.):]|\s+[-–—]\s+)/i);
  if (numMatch) {
    const num = Number(numMatch[1]);
    const index = num - 1;
    if (index < 0 || index >= choices.length) return `its answer "${num}" is past the last choice`;
    return index;
  }
  return `its answer "${text.slice(0, 40)}" isn’t one of the choices`;
}

/** The answer key as indexes: letters ("B", "(B)", "A, B, and C", ["A","C"]), 1-based labels ("1."), 0-based numeric indices (0, [0, 2]), or exact choice text. */
function readCorrect(value: unknown, choices: string[]): number[] | string {
  const items = Array.isArray(value) ? value : [value];
  const picked = new Set<number>();
  for (const item of items) {
    if (typeof item === 'number') {
      const idx = resolveAnswerToken(item, choices);
      if (typeof idx === 'string') return idx;
      picked.add(idx);
      continue;
    }
    if (typeof item !== 'string' || !item.trim()) return 'it has no answer';
    const text = item.trim();
    // Exact choice text or single labeled answer ("B. Calcium, magnesium") stays intact before multi-split.
    const single = resolveAnswerToken(text, choices);
    if (typeof single === 'number') { picked.add(single); continue; }
    if (/[,;&\/]|\band\b/i.test(text)) {
      const parts = text.split(/\s*(?:,|;|&|\/|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
      if (parts.length > 1) {
        let allValid = true;
        const multi: number[] = [];
        for (const part of parts) {
          const idx = resolveAnswerToken(part, choices);
          if (typeof idx === 'string') {
            // If an out-of-range letter/number was given (e.g. "A, F"), report that clear message.
            if (/past the last choice/.test(idx)) return idx;
            allValid = false;
            break;
          }
          multi.push(idx);
        }
        if (allValid && multi.length) {
          for (const idx of multi) picked.add(idx);
          continue;
        }
      }
    }
    return single;
  }
  return picked.size ? [...picked].sort((a, b) => a - b) : 'it has no answer';
}

function readChoices(value: unknown): string[] {
  const list = isRecord(value) ? Object.values(value) : Array.isArray(value) ? value : [];
  return list.map((c) => clip(typeof c === 'string' ? stripLabel(c) : isRecord(c) ? stripLabel(String(c.text ?? '')) : '', LIMITS.choice)).filter(Boolean);
}

function readWhyWrong(value: unknown, count: number): string[] | undefined {
  const notes = Array.from({ length: count }, () => '');
  if (Array.isArray(value)) value.slice(0, count).forEach((v, i) => { notes[i] = clip(v, LIMITS.explanation); });
  else if (isRecord(value)) {
    for (const [key, v] of Object.entries(value)) {
      const i = key.trim().toUpperCase().charCodeAt(0) - 65;
      if (i >= 0 && i < count) notes[i] = clip(v, LIMITS.explanation);
    }
  } else return undefined;
  return notes.some(Boolean) ? notes : undefined;
}

export function readSystem(value: unknown): PanceSystem | undefined {
  const text = clip(value, LIMITS.topic).toLowerCase();
  if (!text) return undefined;
  const first = (s: string) => s.toLowerCase().split('/')[0].split(' ')[0];
  return PANCE_SYSTEMS.find((s) => s.toLowerCase() === text) ?? PANCE_SYSTEMS.find((s) => text.startsWith(first(s).slice(0, 5)));
}

export type DraftQuestion = Omit<StudyQuestion, 'id'>;
export type ParsedPack = {
  title: string;
  course: string;
  questions: DraftQuestion[];
  /** Questions that couldn't be used, and why. */
  problems: string[];
  /** Fine to keep, but worth knowing about. */
  warnings: string[];
};

/** Everything usable in an AI's reply. Only a reply with nothing usable at all is an error. */
export function parseTestReply(text: string): ParsedPack {
  if (typeof text !== 'string' || !text.trim()) throw new StudyInputError('Paste the AI’s reply first.');
  const { value, cutOff } = readReply(text);
  const root = isRecord(value) ? value : { questions: value };
  const list = Array.isArray(root.questions) ? root.questions : isRecord(value) && Array.isArray(root.items) ? root.items : [];
  if (!list.length) throw new StudyInputError('That JSON doesn’t have a "questions" list.');

  const problems: string[] = [];
  const questions: DraftQuestion[] = [];
  const stems = new Map<string, number>();
  let noExplanation = 0;
  let noQuote = 0;
  list.slice(0, LIMITS.questions).forEach((raw: unknown, i) => {
    const n = i + 1;
    if (!isRecord(raw)) { problems.push(`Question ${n}: not a question.`); return; }
    const stem = clip(raw.stem ?? raw.question ?? raw.prompt, LIMITS.stem);
    if (!stem) { problems.push(`Question ${n}: it has no question text.`); return; }
    const choices = readChoices(raw.choices ?? raw.options);
    if (choices.length < 2 || choices.length > LIMITS.choices) { problems.push(`Question ${n}: it has ${choices.length} choices (needs 2 to ${LIMITS.choices}).`); return; }
    if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) { problems.push(`Question ${n}: two of its choices are the same.`); return; }
    const correct = readCorrect(raw.correct ?? raw.answer, choices);
    if (typeof correct === 'string') { problems.push(`Question ${n}: ${correct}.`); return; }
    const key = stem.toLowerCase().replace(/\s+/g, ' ');
    if (stems.has(key)) { problems.push(`Question ${n}: repeats question ${stems.get(key)}.`); return; }
    stems.set(key, n);
    const explanation = clip(raw.explanation ?? raw.rationale, LIMITS.explanation);
    const quote = clip(raw.quote ?? raw.source, LIMITS.quote);
    if (!explanation) noExplanation++;
    if (!quote) noQuote++;
    const whyWrong = readWhyWrong(raw.whyWrong ?? raw.why_wrong, choices.length);
    const system = readSystem(raw.system);
    questions.push({
      stem, choices, correct, explanation,
      topic: clip(raw.topic, LIMITS.topic) || 'General',
      ...(whyWrong ? { whyWrong } : {}),
      ...(quote ? { quote } : {}),
      ...(system ? { system } : {}),
    });
  });
  if (list.length > LIMITS.questions) problems.push(`Only the first ${LIMITS.questions} questions were read.`);
  if (!questions.length) throw new StudyInputError(`None of those questions could be used. ${problems.slice(0, 3).join(' ')}`);

  const warnings: string[] = [];
  if (cutOff) warnings.push('The reply looks cut off. Every whole question was kept; ask the AI to continue if you want the rest.');
  if (noQuote) warnings.push(`${noQuote} question${noQuote === 1 ? ' doesn’t' : 's don’t'} quote your notes, so check ${noQuote === 1 ? 'it' : 'them'} with extra care.`);
  if (noExplanation) warnings.push(`${noExplanation} question${noExplanation === 1 ? ' has' : 's have'} no explanation.`);
  const giveaways = questions.filter(lengthGiveaway).length;
  if (giveaways) warnings.push(`In ${giveaways} question${giveaways === 1 ? '' : 's'} the right answer is much longer than the other choices, which gives it away. They’re marked below to even out or leave out.`);
  return { title: clip(root.title, LIMITS.title), course: clip(root.course, LIMITS.course), questions, problems, warnings };
}

// ── Choices that give the answer away (SeKLiLDa, after KGKyKo-O) ──────────────
//
// Asking the AI for even choices wasn't enough: it still often wrote a long, careful right
// answer beside short made-up ones. So each question is checked when it comes in, and the
// ones that stand out can be sent back to the AI to even out, or left out.

const choiceLength = (choice: string) => choice.replace(/\$[^$]*\$/g, 'xxxx').replace(/\s+/g, ' ').trim().length;

/**
 * True when a single right answer is clearly the longest choice: a good deal longer than every
 * wrong one and half as long again as a typical wrong one. Short choices (drug names, values)
 * are left alone, where a few letters' difference says nothing.
 */
export function lengthGiveaway(question: Pick<StudyQuestion, 'choices' | 'correct'>): boolean {
  if (question.correct.length !== 1 || question.choices.length < 3) return false;
  const right = choiceLength(question.choices[question.correct[0]] ?? '');
  const wrong = question.choices.filter((_, i) => i !== question.correct[0]).map(choiceLength).sort((a, b) => a - b);
  const longest = wrong[wrong.length - 1];
  const middle = wrong[Math.floor((wrong.length - 1) / 2)];
  return right >= 25 && right - longest >= 12 && right > longest * 1.25 && right >= middle * 1.5;
}

/** A pack written back out in the reply's own JSON shape, so it can be read (and saved) like a reply. */
export function packToReply(pack: Pick<ParsedPack, 'title' | 'course' | 'questions'>): string {
  const questions = pack.questions.map((q) => ({
    stem: q.stem,
    choices: q.choices,
    correct: q.correct.length === 1 ? letter(q.correct[0]) : q.correct.map(letter),
    explanation: q.explanation,
    ...(q.whyWrong ? { whyWrong: Object.fromEntries(q.whyWrong.map((w, i) => [letter(i), w]).filter(([, w]) => w)) } : {}),
    ...(q.quote ? { quote: q.quote } : {}),
    topic: q.topic,
    ...(q.system ? { system: q.system } : {}),
  }));
  return `\`\`\`json\n${JSON.stringify({ title: pack.title, course: pack.course, questions }, null, 2)}\n\`\`\``;
}

const stemKey = (stem: string) => stem.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The AI's evened-out questions put back in their places, matched by question text. A fixed
 * question takes the new choices, answer and explanations, and keeps the rest (its note quote,
 * topic and system) when the fix leaves them out. Returns how many were replaced.
 */
export function mergeFixedQuestions(pack: ParsedPack, fixed: DraftQuestion[]): { pack: ParsedPack; replaced: number } {
  const byStem = new Map(fixed.map((q) => [stemKey(q.stem), q]));
  let replaced = 0;
  const questions = pack.questions.map((q) => {
    const fix = byStem.get(stemKey(q.stem));
    if (!fix) return q;
    replaced++;
    // The old "why wrong" notes were about the old choices, so they go unless the fix has its own.
    const { whyWrong: _old, ...rest } = q;
    return {
      ...rest,
      choices: fix.choices,
      correct: fix.correct,
      explanation: fix.explanation || q.explanation,
      ...(fix.whyWrong ? { whyWrong: fix.whyWrong } : {}),
      ...(fix.quote ? { quote: fix.quote } : {}),
      ...(fix.system ? { system: fix.system } : {}),
      topic: fix.topic !== 'General' ? fix.topic : q.topic,
    };
  });
  return { pack: { ...pack, questions }, replaced };
}

/**
 * A saved question evened out by the AI, as an edit (QuestionInput) of the one she has: the
 * text, topic, system and note quote stay; the choices are the AI's. The right answer is the
 * same answer reworded, so it carries its history over (her past right answers stay right,
 * and the miss bank is left alone); the rewritten wrong choices start fresh.
 */
export function evenedQuestionInput(old: StudyQuestion, fix: DraftQuestion): QuestionInput {
  const sameCount = fix.correct.length === old.correct.length;
  return {
    stem: old.stem,
    choices: fix.choices.map((text, i) => {
      const at = fix.correct.indexOf(i);
      return { text, why: fix.whyWrong?.[i] ?? '', from: sameCount && at >= 0 ? old.correct[at] : -1 };
    }),
    correct: fix.correct,
    explanation: fix.explanation || old.explanation,
    topic: fix.topic !== 'General' ? fix.topic : old.topic,
    system: old.system ?? fix.system,
    quote: old.quote ?? fix.quote,
  };
}

/** Saved questions matched to the AI's evened-out ones by question text. */
export function matchFixed(questions: StudyQuestion[], fixed: DraftQuestion[]): { question: StudyQuestion; fix: DraftQuestion }[] {
  const byStem = new Map(fixed.map((q) => [stemKey(q.stem), q]));
  return questions.flatMap((question) => {
    const fix = byStem.get(stemKey(question.stem));
    return fix ? [{ question, fix }] : [];
  });
}

export function addTest(data: TestsData, pack: ParsedPack, input: { title?: unknown; course?: unknown; setId?: unknown; difficulty?: unknown }, makeId: () => string, now: string) {
  if (data.tests.length >= LIMITS.tests) throw new StudyInputError('That’s as many tests as one account can keep. Delete some old ones first.');
  const set = data.sets.find((s) => s.id === input.setId);
  // Inside a set, tests are numbered in order, whatever the AI called this one.
  const named = set ? `Test ${data.tests.filter((t) => t.setId === set.id).length + 1}` : pack.title || `Test from ${now.slice(0, 10)}`;
  const title = clip(input.title, LIMITS.title) || named;
  const course = clip(input.course, LIMITS.course) || set?.course || pack.course;
  const difficulty = Math.round(Number(input.difficulty));
  const test: StudyTest = {
    id: makeId(), title, course, createdAt: now, questions: pack.questions.map((q) => ({ ...q, id: makeId() })),
    ...(set ? { setId: set.id } : {}),
    ...(difficulty >= 1 && difficulty <= MAX_DIFFICULTY ? { difficulty } : {}),
  };
  data.tests.unshift(test);
  return test;
}

// ── Grading ──────────────────────────────────────────────────────────────────

const sameSet = (a: number[], b: number[]) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
export const isRight = (question: Pick<StudyQuestion, 'correct'>, answer: number[] | undefined) => !!answer?.length && sameSet(question.correct, answer);

/** A clean answer: real choices only, each once. */
export function cleanAnswer(question: Pick<StudyQuestion, 'choices'>, value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is number => Number.isInteger(v) && v >= 0 && v < question.choices.length))].sort((a, b) => a - b);
}

export type QuestionResult = { question: StudyQuestion; answer: number[]; right: boolean; flagged: boolean };
export type AttemptScore = { right: number; total: number; unanswered: number; results: QuestionResult[]; byTopic: { topic: string; right: number; total: number }[] };

/** An attempt graded against the test as it stands now. Removed questions drop out. */
export function scoreAttempt(attempt: Attempt, test: StudyTest): AttemptScore {
  const byId = new Map(test.questions.map((q) => [q.id, q]));
  const results = attempt.questionIds.flatMap((id) => {
    const question = byId.get(id);
    if (!question) return [];
    const answer = attempt.answers[id] ?? [];
    return [{ question, answer, right: isRight(question, answer), flagged: attempt.flagged.includes(id) }];
  });
  const topics = new Map<string, { topic: string; right: number; total: number }>();
  for (const r of results) {
    const t = topics.get(r.question.topic) ?? { topic: r.question.topic, right: 0, total: 0 };
    t.total++;
    if (r.right) t.right++;
    topics.set(r.question.topic, t);
  }
  return {
    right: results.filter((r) => r.right).length,
    total: results.length,
    unanswered: results.filter((r) => !r.answer.length).length,
    results,
    byTopic: [...topics.values()].sort((a, b) => a.right / a.total - b.right / b.total),
  };
}

// ── Shuffling ────────────────────────────────────────────────────────────────

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Choices that only make sense where they were written. */
const KEEP_IN_PLACE = /\b(all|none|both|neither)\s+of\s+(the\s+)?(above|these)\b|\b[a-h]\s+(and|or)\s+[a-h]\b|\bboth\b/i;

/** The order to show a question's choices in, as original indexes: AIs lean on certain letters, so shuffle them. */
export function choiceOrder(question: Pick<StudyQuestion, 'id' | 'choices'>, seed: number) {
  const order = question.choices.map((_, i) => i);
  if (question.choices.some((c) => KEEP_IN_PLACE.test(c))) return order;
  let state = hash(`${question.id}:${seed}`);
  for (let i = order.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// ── Attempts ─────────────────────────────────────────────────────────────────

export function startAttempt(progress: ProgressData, test: StudyTest, input: { mode?: unknown; questionIds?: unknown; fresh?: unknown }, makeId: () => string, seed: number, now: string) {
  if (input.fresh !== true) {
    const open = progress.attempts.find((a) => a.testId === test.id && !a.finishedAt);
    if (open) return open;
  } else {
    progress.attempts = progress.attempts.filter((a) => a.testId !== test.id || a.finishedAt);
  }
  const known = new Set(test.questions.map((q) => q.id));
  const chosen = Array.isArray(input.questionIds) ? input.questionIds.filter((id): id is string => known.has(id as string)) : [];
  const attempt: Attempt = {
    id: makeId(),
    testId: test.id,
    mode: input.mode === 'tutor' ? 'tutor' : 'exam',
    questionIds: chosen.length ? [...new Set(chosen)] : test.questions.map((q) => q.id),
    seed,
    startedAt: now,
    elapsed: 0,
    answers: {},
    flagged: [],
  };
  progress.attempts.push(attempt);
  return attempt;
}

/** Keep where you are in a test: answers, marks and time. */
export function saveAttempt(attempt: Attempt, test: StudyTest, input: { answers?: unknown; flagged?: unknown; elapsed?: unknown }) {
  if (attempt.finishedAt) throw new StudyInputError('That test is already finished.');
  if (isRecord(input.answers)) {
    const byId = new Map(test.questions.map((q) => [q.id, q]));
    const answers: Record<string, number[]> = {};
    for (const id of attempt.questionIds) {
      const question = byId.get(id);
      const answer = question ? cleanAnswer(question, input.answers[id]) : [];
      if (answer.length) answers[id] = answer;
    }
    attempt.answers = answers;
  }
  if (Array.isArray(input.flagged)) attempt.flagged = attempt.questionIds.filter((id) => (input.flagged as unknown[]).includes(id));
  const elapsed = Number(input.elapsed);
  if (Number.isFinite(elapsed) && elapsed >= 0) attempt.elapsed = Math.min(Math.round(elapsed), 7 * 24 * 3600);
}

function missFor(progress: ProgressData, questionId: string): Miss | undefined {
  const direct = progress.misses[questionId];
  const entries = Object.entries(progress.misses).filter(([k, m]) => k === questionId || m?.questionId === questionId);
  if (!entries.length) return undefined;
  if (entries.length === 1 && entries[0][0] === questionId) return direct;
  // Migrate any legacy/composite-keyed entries (e.g. "testId:qId") under canonical questionId.
  const merged = normalizeMisses(Object.fromEntries(entries));
  for (const [k] of entries) delete progress.misses[k];
  if (merged[questionId]) progress.misses[questionId] = merged[questionId];
  return progress.misses[questionId];
}

function recordMiss(progress: ProgressData, testId: string, questionId: string, today: DateKey, box = 0) {
  const existing = missFor(progress, questionId);
  if (existing) {
    // It's slipped again, wherever it had got to: back to the start, and Anki doesn't get to keep it quiet.
    existing.box = 0;
    existing.dueOn = addDays(today, REVIEW_DAYS[0]);
    existing.lastSeen = today;
    existing.misses++;
    existing.state = 'active';
    return;
  }
  progress.misses[questionId] = { questionId, testId, box, dueOn: addDays(today, REVIEW_DAYS[box]), firstOn: today, lastSeen: today, misses: box === 0 ? 1 : 0, rights: 0, state: 'active' };
}

function moveAlong(miss: Miss, today: DateKey) {
  miss.rights++;
  miss.lastSeen = today;
  miss.box++;
  if (miss.box >= REVIEW_DAYS.length) {
    miss.box = REVIEW_DAYS.length - 1;
    miss.state = 'cleared';
    return;
  }
  miss.dueOn = addDays(today, REVIEW_DAYS[miss.box]);
}

/** Hand in a test: wrong and blank answers go in the miss bank, and so do right answers marked "not sure". */
export function finishAttempt(progress: ProgressData, attempt: Attempt, test: StudyTest, today: DateKey, now: string) {
  if (attempt.finishedAt) return scoreAttempt(attempt, test);
  attempt.finishedAt = now;
  attempt.finishedOn = today;
  const score = scoreAttempt(attempt, test);
  for (const { question, right, flagged } of score.results) {
    const existing = missFor(progress, question.id);
    if (!right) recordMiss(progress, test.id, question.id, today);
    else if (existing?.state === 'active' && (!isDateKey(existing.dueOn) || existing.dueOn <= today)) {
      moveAlong(existing, today);
      noteReviewDay(progress, today);
    } else if (flagged && !existing) recordMiss(progress, test.id, question.id, today, UNSURE_BOX);
  }
  return score;
}

const noteReviewDay = (progress: ProgressData, today: DateKey) => {
  if (!progress.reviewDays.includes(today)) progress.reviewDays.push(today);
};

/** The days you handed in a test or answered reviews: what a linked habit ticks itself off from. */
export function studyDays(progress: ProgressData) {
  const finished = progress.attempts.flatMap((a) => (a.finishedOn ? [a.finishedOn] : []));
  return [...new Set([...progress.reviewDays, ...finished])];
}

// ── The miss bank ────────────────────────────────────────────────────────────

/** A wrong answer in a game: into the bank, same as missing it on a test. */
export function recordGameMiss(progress: ProgressData, testId: string, questionId: string, today: DateKey) {
  recordMiss(progress, testId, questionId, today);
}

/** A right answer in a game: only a miss that's due moves along, same as a review. */
export function moveMissAlong(progress: ProgressData, questionId: string, today: DateKey) {
  const miss = missFor(progress, questionId);
  if (miss?.state !== 'active' || (isDateKey(miss.dueOn) && miss.dueOn > today) || miss.lastReviewedOn === today) return;
  moveAlong(miss, today);
  miss.lastReviewedOn = today;
  noteReviewDay(progress, today);
}

/** What's due today, longest-waiting first, then whatever's been missed most. */
export function dueMisses(progress: ProgressData, today: DateKey) {
  const seen = new Set<string>();
  return Object.values(progress.misses)
    .filter((m) => m && m.state === 'active' && m.lastReviewedOn !== today && (!isDateKey(m.dueOn) || m.dueOn <= today))
    .sort((a, b) => (a.dueOn || '').localeCompare(b.dueOn || '') || b.misses - a.misses || a.questionId.localeCompare(b.questionId))
    .filter((m) => {
      if (seen.has(m.questionId)) return false;
      seen.add(m.questionId);
      return true;
    });
}

export type ReviewOptions = { testId?: string; now?: string; unsure?: boolean };
export type ReviewOutcome = { right: boolean; miss?: Miss; box: number; dueOn: DateKey; cleared: boolean; counted: boolean };

/** Answer one review. A second answer on the same day or for an already-cleared miss is handled idempotently. */
export function answerReview(progress: ProgressData, question: StudyQuestion, answer: number[], today: DateKey, options?: ReviewOptions): ReviewOutcome {
  const miss = missFor(progress, question.id);
  const right = isRight(question, answer);
  if (!miss || miss.state !== 'active') {
    return { right, ...(miss ? { miss } : {}), box: 0, dueOn: today, cleared: true, counted: false };
  }
  if ((isDateKey(miss.dueOn) && miss.dueOn > today) || miss.lastReviewedOn === today) {
    return { right, miss, box: miss.box, dueOn: miss.dueOn, cleared: false, counted: false };
  }
  if (right) {
    if (options?.unsure) {
      miss.rights++;
      miss.lastSeen = today;
      miss.lastReviewedOn = today;
      miss.state = 'active';
      miss.box = Math.min(Math.max(miss.box + 1, UNSURE_BOX), UNSURE_BOX);
      miss.dueOn = addDays(today, REVIEW_DAYS[miss.box]);
    } else {
      moveAlong(miss, today);
      miss.lastReviewedOn = today;
    }
  } else {
    recordMiss(progress, miss.testId, question.id, today);
    const updatedMiss = progress.misses[question.id];
    if (updatedMiss) updatedMiss.lastReviewedOn = today;
  }
  noteReviewDay(progress, today);
  const current = progress.misses[question.id] ?? miss;
  const testId = options?.testId ?? current.testId;
  if (testId) {
    progress.gameAnswers[question.id] = {
      testId,
      answer,
      at: options?.now ?? `${today}T23:59:59.999Z`,
      ...(question.system ? { system: question.system } : {}),
      ...(question.topic ? { topic: question.topic } : {}),
    };
  }
  return { right, miss: current, box: current.box, dueOn: current.dueOn, cleared: current.state === 'cleared', counted: true };
}

// ── Mending a question the AI got wrong ──────────────────────────────────────

/** The answer you gave the last time you finished this question, if you ever have. */
function lastAnswer(progress: ProgressData, questionId: string) {
  const done = progress.attempts.filter((a) => a.finishedAt && a.questionIds.includes(questionId));
  done.sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)));
  return done.length ? done[0].answers[questionId] ?? [] : null;
}

/** What the editor sends for one question. `from` is a choice's old position, or nothing if it's new. */
export type QuestionInput = {
  stem?: unknown;
  choices?: unknown;
  /** Positions in `choices` as sent. */
  correct?: unknown;
  explanation?: unknown;
  topic?: unknown;
  system?: unknown;
  quote?: unknown;
};

function readQuestionInput(input: QuestionInput) {
  const stem = clip(input.stem, LIMITS.stem);
  if (!stem) throw new StudyInputError('Write the question.');
  const rows = (Array.isArray(input.choices) ? input.choices : []).map((row) => (isRecord(row) ? row : {}));
  const choices = rows.map((row) => clip(row.text, LIMITS.choice));
  if (choices.some((c) => !c)) throw new StudyInputError('Fill in or remove the empty choice.');
  if (choices.length < 2) throw new StudyInputError('A question needs at least two choices.');
  if (choices.length > LIMITS.choices) throw new StudyInputError(`A question can have up to ${LIMITS.choices} choices.`);
  if (new Set(choices.map((c) => c.toLowerCase())).size < choices.length) throw new StudyInputError('Two of the choices say the same thing.');
  const correct = cleanAnswer({ choices }, input.correct);
  if (!correct.length) throw new StudyInputError('Mark at least one correct answer.');
  const notes = rows.map((row) => clip(row.why, LIMITS.explanation));
  const system = readSystem(input.system);
  const quote = clip(input.quote, LIMITS.quote);
  return {
    fields: { stem, choices, correct, explanation: clip(input.explanation, LIMITS.explanation), topic: clip(input.topic, LIMITS.topic) || 'General' },
    whyWrong: notes.some(Boolean) ? notes : undefined,
    system,
    quote: quote || undefined,
    from: rows.map((row) => (Number.isInteger(row.from) ? (row.from as number) : -1)),
  };
}

const setOptional = <K extends 'whyWrong' | 'system' | 'quote'>(question: StudyQuestion, key: K, value: StudyQuestion[K]) => {
  if (value === undefined) delete question[key];
  else question[key] = value;
};

/**
 * Change anything about a question. Answers are stored by a choice's position, so
 * every past answer moves along with its choice, and one whose choice is gone counts
 * as blank. Fixing a typo leaves the miss bank alone. Only changing what's right
 * regrades her last answer, and brings the miss bank into line with it.
 */
export function editQuestion(test: StudyTest, progress: ProgressData, questionId: string, input: QuestionInput, today: DateKey) {
  const question = test.questions.find((q) => q.id === questionId);
  if (!question) throw new StudyInputError('That question isn’t in this test any more.', 'missing');
  const { fields, whyWrong, system, quote, from } = readQuestionInput(input);

  const moved = new Map<number, number>();
  from.forEach((old, now) => { if (old >= 0 && old < question.choices.length && !moved.has(old)) moved.set(old, now); });
  const move = (answer: number[]) => answer.flatMap((old) => (moved.has(old) ? [moved.get(old)!] : [])).sort((a, b) => a - b);
  const keyChanged = move(question.correct).join() !== fields.correct.join();

  for (const attempt of progress.attempts) {
    if (!attempt.answers[questionId]) continue;
    const answer = move(attempt.answers[questionId]);
    if (answer.length || attempt.finishedAt) attempt.answers[questionId] = answer;
    else delete attempt.answers[questionId];
  }
  const game = progress.gameAnswers[questionId];
  if (game) game.answer = move(game.answer);

  Object.assign(question, fields);
  setOptional(question, 'whyWrong', whyWrong);
  setOptional(question, 'system', system);
  setOptional(question, 'quote', quote);

  if (keyChanged) {
    const last = lastAnswer(progress, questionId);
    if (last !== null) {
      if (isRight(question, last)) delete progress.misses[questionId];
      else if (!progress.misses[questionId]) recordMiss(progress, test.id, questionId, today);
    }
  }
  return question;
}

/** A question she's written herself. Tries already started keep the questions they began with. */
export function addQuestion(test: StudyTest, input: QuestionInput, makeId: () => string) {
  if (test.questions.length >= LIMITS.questions) throw new StudyInputError(`A test can have up to ${LIMITS.questions} questions. Start another.`);
  const { fields, whyWrong, system, quote } = readQuestionInput(input);
  const question: StudyQuestion = { id: makeId(), ...fields };
  setOptional(question, 'whyWrong', whyWrong);
  setOptional(question, 'system', system);
  setOptional(question, 'quote', quote);
  test.questions.push(question);
  return question;
}

export function removeQuestion(test: StudyTest, progress: ProgressData, questionId: string) {
  test.questions = test.questions.filter((q) => q.id !== questionId);
  delete progress.misses[questionId];
  for (const attempt of progress.attempts) {
    if (attempt.finishedAt) continue;
    attempt.questionIds = attempt.questionIds.filter((id) => id !== questionId);
    delete attempt.answers[questionId];
    attempt.flagged = attempt.flagged.filter((id) => id !== questionId);
  }
}

export function removeTest(tests: TestsData, progress: ProgressData, testId: string) {
  tests.tests = tests.tests.filter((t) => t.id !== testId);
  progress.attempts = progress.attempts.filter((a) => a.testId !== testId);
  for (const [id, miss] of Object.entries(progress.misses)) if (miss.testId === testId) delete progress.misses[id];
}

export function renameTest(test: StudyTest, input: { title?: unknown; course?: unknown }) {
  const title = clip(input.title, LIMITS.title);
  if (typeof input.title === 'string' && !title) throw new StudyInputError('Give the test a name.');
  if (title) test.title = title;
  if (typeof input.course === 'string') test.course = clip(input.course, LIMITS.course);
}

// ── The overview ─────────────────────────────────────────────────────────────

export type TestSummary = {
  id: string;
  title: string;
  course: string;
  createdAt: string;
  count: number;
  taken: number;
  last: { right: number; total: number; on: string } | null;
  best: { right: number; total: number } | null;
  /** How far an unfinished attempt has got. */
  open: { answered: number; total: number } | null;
  setId?: string;
  difficulty?: number;
};

export type TopicStat = { topic: string; system?: PanceSystem; right: number; total: number };

export type StudySummary = {
  tests: TestSummary[];
  courses: string[];
  review: { due: number; active: number; cleared: number; anki: number; forAnki: number; doneToday: boolean; nextOn: DateKey | null };
  /** Topics with enough answers to judge, weakest first. */
  weakTopics: TopicStat[];
  totals: { tests: number; questions: number; taken: number; answered: number; right: number };
};

const percent = (s: { right: number; total: number }) => (s.total ? s.right / s.total : 0);
/** Too few answers says nothing about a topic. */
const MIN_FOR_WEAK = 3;

export function studySummary(tests: TestsData, progress: ProgressData, today: DateKey): StudySummary {
  const byTest = new Map<string, Attempt[]>();
  for (const attempt of progress.attempts) byTest.set(attempt.testId, [...(byTest.get(attempt.testId) ?? []), attempt]);

  const topics = new Map<string, TopicStat>();
  let answered = 0;
  let right = 0;
  let taken = 0;
  const summaries = tests.tests.map((test): TestSummary => {
    const attempts = byTest.get(test.id) ?? [];
    const open = attempts.find((a) => !a.finishedAt);
    const finished = attempts.filter((a) => a.finishedAt).sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
    taken += finished.length;
    const scores = finished.map((attempt) => {
      const score = scoreAttempt(attempt, test);
      for (const r of score.results) {
        const t = topics.get(r.question.topic) ?? { topic: r.question.topic, ...(r.question.system ? { system: r.question.system } : {}), right: 0, total: 0 };
        t.total++;
        if (r.right) t.right++;
        topics.set(r.question.topic, t);
        answered++;
        if (r.right) right++;
      }
      return { right: score.right, total: score.total, on: String(attempt.finishedAt) };
    });
    const whole = scores.filter((s) => s.total === test.questions.length);
    const best = (whole.length ? whole : scores).reduce<{ right: number; total: number } | null>((top, s) => (!top || percent(s) > percent(top) ? { right: s.right, total: s.total } : top), null);
    return {
      id: test.id,
      title: test.title,
      course: test.course,
      createdAt: test.createdAt,
      count: test.questions.length,
      taken: finished.length,
      last: scores.length ? scores[scores.length - 1] : null,
      best,
      open: open ? { answered: Object.keys(open.answers).length, total: open.questionIds.length } : null,
      ...(test.setId ? { setId: test.setId } : {}),
      ...(test.difficulty ? { difficulty: test.difficulty } : {}),
    };
  });

  const misses = Object.values(progress.misses);
  const active = misses.filter((m) => m.state === 'active');
  const due = dueMisses(progress, today).length;
  const upcoming = active.filter((m) => m.dueOn > today).map((m) => m.dueOn).sort();
  return {
    tests: summaries,
    courses: [...new Set(tests.tests.map((t) => t.course).filter(Boolean))].sort(),
    review: {
      due,
      active: active.length,
      cleared: misses.filter((m) => m.state === 'cleared').length,
      anki: misses.filter((m) => m.state === 'anki').length,
      forAnki: active.filter((m) => !m.exportedAt).length,
      doneToday: due === 0 && progress.reviewDays.includes(today),
      nextOn: upcoming[0] ?? null,
    },
    weakTopics: [...topics.values()].filter((t) => t.total >= MIN_FOR_WEAK && t.right < t.total).sort((a, b) => percent(a) - percent(b) || b.total - a.total),
    totals: { tests: tests.tests.length, questions: tests.tests.reduce((n, t) => n + t.questions.length, 0), taken, answered, right },
  };
}

/**
 * What PA Today asks of her: reviews due and tests left part way. Clear when
 * neither is waiting, which is the "you can stop here." A test she hasn't taken
 * is only ever a suggestion, so it never stands in the way of being clear.
 */
export function todaySteps(summary: Pick<StudySummary, 'tests' | 'review'>) {
  const open = summary.tests.filter((t) => t.open);
  return {
    review: summary.review.due,
    open,
    next: summary.tests.find((t) => !t.open && t.taken === 0) ?? null,
    clear: summary.review.due === 0 && open.length === 0,
  };
}

/** The question behind each miss, for the review page and the Anki file. A miss whose question has gone is left out. */
export function withQuestions(tests: TestsData, misses: Miss[]) {
  const tests_ = new Map(tests.tests.map((t) => [t.id, t]));
  return misses.flatMap((miss) => {
    const test = tests_.get(miss.testId);
    const question = test?.questions.find((q) => q.id === miss.questionId);
    return test && question ? [{ miss, question, testTitle: test.title, course: test.course }] : [];
  });
}
