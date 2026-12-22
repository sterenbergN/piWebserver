// Site-wide search over published content. Pure scoring so it's testable; the
// API routes gather the documents from disk: api/search what anyone may see, and
// api/search/mine a signed-in person's own things (lib/search-mine.ts).

import { findInText } from './notes/search';

export type PublicKind = 'post' | 'album' | 'photo' | 'document' | 'project' | 'page';

export type SearchDoc<K extends string = PublicKind> = {
  kind: K;
  title: string;
  url: string;
  /** Short line shown under the title. */
  subtitle?: string;
  /** Extra searchable text that isn't shown (e.g. a post's markdown). */
  body?: string;
  /** When it's from (sorts as text): between equal matches, the latest comes first. */
  at?: string;
  /** The body was read from handwriting, so a word that's nearly right counts too. */
  loose?: boolean;
};

export type SearchHit<K extends string = PublicKind> = Omit<SearchDoc<K>, 'body' | 'loose' | 'at'> & { score: number; snippet?: string };

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

// Searched text in its plain form, kept for as long as the document is: working it
// out again for every letter typed is most of the cost of a search on the Pi.
type Plain = { title: string; subtitle: string; body: string };
const plainOf = new WeakMap<object, Plain>();
function plain(doc: SearchDoc<string>): Plain {
  let held = plainOf.get(doc);
  if (!held) {
    held = { title: norm(doc.title), subtitle: norm(doc.subtitle || ''), body: norm(doc.body || '') };
    plainOf.set(doc, held);
  }
  return held;
}

/** A short excerpt of `text` around where a match starts. */
function excerpt(text: string, at: number) {
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + 100);
  const clean = text.slice(start, end).replace(/[#*_`>\[\]()!]/g, '').replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${clean}${end < text.length ? '…' : ''}`;
}

/**
 * Rank documents for a query: every term must appear somewhere; matches in
 * the title count most, then the subtitle, then the body.
 */
export function searchDocs<K extends string = PublicKind>(docs: SearchDoc<K>[], query: string, limit = 20): SearchHit<K>[] {
  const terms = norm(query).split(/\s+/).filter((t) => t.length > 0).slice(0, 8);
  if (terms.length === 0) return [];
  const hits: { hit: SearchHit<K>; at: string }[] = [];
  for (const doc of docs) {
    const { title, subtitle, body } = plain(doc);
    let score = 0;
    let all = true;
    let inBodyAt = -1;
    for (const term of terms) {
      const inTitle = title.includes(term);
      const inSub = subtitle.includes(term);
      let bodyAt = body.indexOf(term);
      if (!inTitle && !inSub && bodyAt < 0 && doc.loose) bodyAt = findInText(body, term, true)?.[0] ?? -1;
      if (!inTitle && !inSub && bodyAt < 0) { all = false; break; }
      if (bodyAt >= 0 && (inBodyAt < 0 || bodyAt < inBodyAt)) inBodyAt = bodyAt;
      score += (inTitle ? 10 : 0) + (inSub ? 4 : 0) + (bodyAt >= 0 ? 1 : 0);
      if (title.startsWith(term)) score += 3;
    }
    if (!all) continue;
    if (doc.kind === 'post' || doc.kind === 'project') score += 1;
    const inTitleOnly = terms.every((t) => title.includes(t));
    const { body: text, loose: _loose, at, ...shown } = doc;
    hits.push({ hit: { ...shown, score, snippet: !inTitleOnly && text && inBodyAt >= 0 ? excerpt(text, inBodyAt) : undefined }, at: at ?? '' });
  }
  return hits
    .sort((a, b) => b.hit.score - a.hit.score || b.at.localeCompare(a.at) || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit).map((h) => h.hit);
}

export type HitGroup<K extends string> = { kind: K; hits: SearchHit<K>[]; /** How many matched, shown or not. */ total: number };

/** The same results a kind at a time, the kind with the best match first, a few of each. */
export function groupHits<K extends string>(hits: SearchHit<K>[], each = 5): HitGroup<K>[] {
  const groups = new Map<K, HitGroup<K>>();
  for (const hit of hits) {
    const group = groups.get(hit.kind) ?? { kind: hit.kind, hits: [], total: 0 };
    group.total++;
    if (group.hits.length < each) group.hits.push(hit);
    groups.set(hit.kind, group);
  }
  return [...groups.values()];
}

/** Static pages worth finding by name. */
export const SITE_PAGES: SearchDoc[] = [
  { kind: 'page', title: 'About / Home', url: '/', subtitle: 'Experience, skills and projects', body: 'resume about me cv' },
  { kind: 'page', title: 'Resume', url: '/resume', subtitle: 'Printable resume', body: 'cv pdf print experience' },
  { kind: 'page', title: 'Posts', url: '/blog', subtitle: 'Blog and build logs', body: 'blog articles writing' },
  { kind: 'page', title: 'Gallery', url: '/gallery', subtitle: 'Photo albums', body: 'photos pictures images' },
  { kind: 'page', title: 'Library', url: '/reader?shelf=library', subtitle: 'Documents and PDFs, in the Reader', body: 'pdf documents files' },
  { kind: 'page', title: 'Snake', url: '/game?game=snake', subtitle: 'Play snake, beat the leaderboard', body: 'game play arcade' },
  { kind: 'page', title: '2048', url: '/game?game=2048', subtitle: 'Slide and merge tiles', body: 'game play arcade puzzle' },
  { kind: 'page', title: 'Breakout', url: '/game?game=breakout', subtitle: 'Bounce the ball, clear the wall', body: 'game play arcade bricks paddle' },
  { kind: 'page', title: 'Blocks', url: '/game?game=blocks', subtitle: 'Falling blocks: fill lines to clear them', body: 'game play arcade puzzle tetris' },
  { kind: 'page', title: 'Flap', url: '/game?game=flap', subtitle: 'Tap to flap through the pipes', body: 'game play arcade bird' },
  { kind: 'page', title: 'Setpoint', url: '/game?game=setpoint', subtitle: 'Be the controller: hold the process in the band', body: 'game play arcade controls pid' },
  { kind: 'page', title: 'Chain Reaction', url: '/game?game=chain', subtitle: 'One tap, the biggest chain you can', body: 'game play arcade explosion' },
  { kind: 'page', title: 'Merge Snake', url: '/game?game=merge', subtitle: 'Snake meets 2048: eat in order and merge', body: 'game play arcade snake 2048 numbers' },
  { kind: 'page', title: 'Party games', url: '/party', subtitle: 'Quip Clash, The Faker, Trivia Death, Bracket Battles, Dice Derby', body: 'jackbox party host join' },
  { kind: 'page', title: 'Party hall of fame', url: '/party/hall', subtitle: 'Season standings, records and head-to-heads from game nights', body: 'party champion winner standings awards' },
  { kind: 'page', title: 'Workout tracker', url: '/workout', subtitle: 'Gym log, analytics and reports', body: 'gym lift fitness training' },
  { kind: 'page', title: 'Loop Lab', url: '/loop-lab', subtitle: 'Control strategy lab: PID, gain scheduling and more', body: 'pid control loop tuning controller bode simulink plc siemens scl process control' },
  { kind: 'page', title: 'Loop Lab bench', url: '/loop-lab/bench', subtitle: 'Put a controller on a process and test it', body: 'pid tuning auto-tune scorecard simulate test bench' },
  { kind: 'page', title: 'Loop Lab case studies', url: '/loop-lab/cases', subtitle: 'Worked control problems with honest verdicts', body: 'control examples learn' },
  { kind: 'page', title: 'Loop Lab processes', url: '/loop-lab/processes', subtitle: 'Flow loops, tanks, heat exchangers, reactors and more', body: 'plant process model' },
  { kind: 'page', title: 'The controller ladder', url: '/loop-lab/controllers', subtitle: 'From on-off and PID to MPC and ADRC', body: 'controller theory cascade feedforward smith state feedback mpc adrc adaptive' },
  { kind: 'page', title: 'Case study: flow loop', url: '/loop-lab/cases/flow-pi', subtitle: 'Loop Lab: when PI is the answer', body: 'pid flow loop tuning lambda valve' },
  { kind: 'page', title: 'Case study: a flow loop that hunts', url: '/loop-lab/cases/flow-stiction', subtitle: 'Loop Lab: tuning or a sticky valve?', body: 'stiction sticky valve oscillation hunting cycle diagnosis flow loop' },
  { kind: 'page', title: 'Case study: conical tank', url: '/loop-lab/cases/tank-schedule', subtitle: 'Loop Lab: gain scheduling and characterization', body: 'level tank gain scheduling nonlinear pid' },
  { kind: 'page', title: 'Case study: stirred tank', url: '/loop-lab/cases/stirred-pid', subtitle: 'Loop Lab: when derivative earns its keep', body: 'temperature pid derivative filter reactor jacket' },
  { kind: 'page', title: 'Case study: heat exchanger', url: '/loop-lab/cases/hx-cascade-ff', subtitle: 'Loop Lab: cascade and feedforward', body: 'cascade feedforward steam heat exchanger temperature' },
  { kind: 'page', title: 'Case study: surge tank', url: '/loop-lab/cases/surge-averaging', subtitle: 'Loop Lab: averaging level control', body: 'surge buffer tank averaging level control lambda integrating outflow' },
  { kind: 'page', title: 'Case study: belt feeder', url: '/loop-lab/cases/feeder-smith', subtitle: 'Loop Lab: dead time and the Smith predictor', body: 'dead time smith predictor belt feeder weigh scale transport delay' },
  { kind: 'page', title: 'Case study: boiler drum level', url: '/loop-lab/cases/drum-three-element', subtitle: 'Loop Lab: shrink, swell and three-element control', body: 'boiler drum level three element shrink swell feedwater steam cascade feedforward' },
  { kind: 'page', title: 'Case study: compressor anti-surge', url: '/loop-lab/cases/compressor-surge', subtitle: 'Loop Lab: a limit you must never cross', body: 'compressor surge anti-surge recycle override selector feedforward trip constraint' },
  { kind: 'page', title: 'Case study: steam limit override', url: '/loop-lab/cases/hx-steam-limit', subtitle: 'Loop Lab: override control and windup', body: 'override selector constraint control windup external reset tracking steam limit' },
  { kind: 'page', title: 'Case study: split-range reactor', url: '/loop-lab/cases/jacket-split', subtitle: 'Loop Lab: heating and cooling from one controller', body: 'split range heating cooling reactor jacket temperature split point gap' },
  { kind: 'page', title: 'Case study: blending ratio', url: '/loop-lab/cases/blend-ratio', subtitle: 'Loop Lab: ratio control with an analyzer trim', body: 'ratio control blending wild flow analyzer trim concentration dosing' },
  { kind: 'page', title: 'Case study: crane anti-sway', url: '/loop-lab/cases/crane-antisway', subtitle: 'Loop Lab: state feedback and observers', body: 'crane trolley sway pendulum anti-sway state feedback observer kalman pole placement wind disturbance' },
  { kind: 'page', title: 'Case study: flexible shaft', url: '/loop-lab/cases/servo-resonance', subtitle: 'Loop Lab: damping a resonance', body: 'servo drive resonance two mass flexible shaft active damping notch cascade state feedback lqr' },
  { kind: 'page', title: 'Case study: magnetic levitation', url: '/loop-lab/cases/maglev-unstable', subtitle: 'Loop Lab: an unstable plant', body: 'maglev magnetic bearing levitation unstable pole placement pd setpoint weighting state feedback' },
  { kind: 'page', title: 'Case study: mixing tank', url: '/loop-lab/cases/mixing-mimo', subtitle: 'Loop Lab: interaction, decoupling and MPC', body: 'multivariable mimo interaction relative gain array rga pairing decoupler decoupling mpc model predictive control constraints mixing blending level temperature' },
  { kind: 'page', title: 'Case study: batch reactor', url: '/loop-lab/cases/batch-adaptive', subtitle: 'Loop Lab: adaptive control, ADRC and the cooling margin', body: 'batch reactor exothermic runaway semenov cooling margin adaptive self-tuning rls adrc disturbance observer' },
  { kind: 'page', title: 'Write your own controller', url: '/loop-lab/cases/write-your-own', subtitle: 'Loop Lab: Structured Text on the bench', body: 'structured text st iec 61131 scl custom controller code plc pi anti-windup bumpless' },
  { kind: 'page', title: 'Recipes', url: '/recipes', subtitle: 'Step-by-step cook mode, scaling, timers and grocery lists', body: 'cooking food meal prep kitchen ingredients' },
  { kind: 'page', title: 'Grocery list', url: '/recipes?view=list', subtitle: 'Recipes: what to buy, by aisle', body: 'shopping groceries store buy list' },
  { kind: 'page', title: 'Pantry', url: '/recipes?view=pantry', subtitle: 'Recipes: what you have at home', body: 'kitchen stock ran out have ingredients shelf leftovers' },
  { kind: 'page', title: 'Meal plan', url: '/recipes?view=week', subtitle: 'Recipes: plan the week and meal prep', body: 'dinner week planner prep' },
  { kind: 'page', title: 'Today', url: '/today', subtitle: 'Your day: question, habits, chores, workout', body: 'daily dashboard' },
  { kind: 'page', title: 'Daily questions', url: '/daily', subtitle: 'Engineering question of the day', body: 'quiz practice streak' },
  { kind: 'page', title: 'Habits', url: '/habits', subtitle: 'Habit tracker and garden', body: 'streak routine' },
  { kind: 'page', title: 'Chores', url: '/chores', subtitle: 'Household chores', body: 'cleaning household tasks' },
  { kind: 'page', title: 'Journal', url: '/journal', subtitle: 'Private daily entries and posts', body: 'diary mood writing' },
  { kind: 'page', title: 'PA Today', url: '/study', subtitle: 'Study: what’s waiting today, practice tests and missed questions', body: 'study exam quiz school pa pance review' },
  { kind: 'page', title: 'Plan', url: '/study/plan', subtitle: 'Study: what’s coming up, and the pancakes before it', body: 'planner calendar exams due dates countdown schedule syllabus' },
  { kind: 'page', title: 'Study games', url: '/study/games', subtitle: 'Study: The Night Shift, Differential, Study Snake and Trivia Death', body: 'play fun trivia party solo night shift differential puzzle snake' },
  { kind: 'page', title: 'Study practice', url: '/study/practice', subtitle: 'Study: comparison grids, Quiz me and mock patients', body: 'osce history taking grids compare partner quiz patient' },
  { kind: 'page', title: 'Differential', url: '/study/games/differential', subtitle: 'Study: a daily case, clue by clue', body: 'puzzle diagnosis clues daily' },
  { kind: 'page', title: 'Make flashcards', url: '/study/anki/cards', subtitle: 'Study: your AI writes Anki cards from your notes', body: 'anki flashcards cards prompt deck cloze make create generate' },
  { kind: 'page', title: 'Anki', url: '/study/anki', subtitle: 'Study: import your decks, and turn missed questions into cards', body: 'flashcards cards deck export import apkg' },
  { kind: 'page', title: 'PANCE map', url: '/study/map', subtitle: 'Study: every organ system, covered, studied and proven', body: 'blueprint coverage boards exam' },
  { kind: 'page', title: 'Classes', url: '/study/classes', subtitle: 'Study: what you’ve finished, and what it covers', body: 'modules courses checklist catch up' },
  { kind: 'page', title: 'Unit converter', url: '/tools#calculators', subtitle: 'Tools', body: 'calculator convert length weight temperature' },
  { kind: 'page', title: 'Movie picker', url: '/tools#movies', subtitle: 'Tools', body: 'film watch random' },
  { kind: 'page', title: 'Restaurant finder', url: '/tools#food', subtitle: 'Tools', body: 'food eat dinner' },
  { kind: 'page', title: 'Golf & disc golf', url: '/golf', subtitle: 'Score rounds, measure shots with GPS, see your stats', body: 'golf disc golf scorecard handicap gps distance basket lost disc' },
  { kind: 'page', title: 'File converter', url: '/tools#convert', subtitle: 'Tools: PDFs, photos, audio and Office files', body: 'convert pdf png jpg heic webp mp3 mp4 docx pptx zip' },
  { kind: 'page', title: 'System stats', url: '/stats', subtitle: 'Raspberry Pi temperature, memory and storage', body: 'server pi cpu' },
];
