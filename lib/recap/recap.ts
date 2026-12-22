// "Your week" and "2026, your year": which days they cover, and the cards made from what was
// done in them. Pure. The facts come from load.ts, worked out with each section's own functions.
//
// Cards get saved and sent to people, so they never hold journal text, habit names or what was
// studied: only how much.

import { addDays, dayOfWeek, weekStart, type DateKey } from '@/lib/habits/dates';

export type RecapKind = 'week' | 'year';
export type RecapSpan = { kind: RecapKind; from: DateKey; to: DateKey; title: string; range: string; /** The year isn't over yet. */ soFar: boolean };

const short = (day: DateKey, year = false) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** The days a recap covers, on the person's own `today`: the last full Monday to Sunday, or this year up to today. */
export function spanOf(kind: RecapKind, today: DateKey): RecapSpan {
  if (kind === 'week') {
    const from = addDays(weekStart(today), -7);
    const to = addDays(from, 6);
    return { kind, from, to, title: 'Your week', range: `${short(from)} – ${short(to)}`, soFar: false };
  }
  // In the first week of January it's still last year people want to look back on.
  const year = Number(today.slice(0, 4)) - (today.slice(5) <= '01-07' ? 1 : 0);
  const last = `${year}-12-31`;
  const to = today < last ? today : last;
  const soFar = to < last;
  return { kind, from: `${year}-01-01`, to, title: `${year}, your year${soFar ? ' so far' : ''}`, range: `${short(`${year}-01-01`)} – ${short(to, true)}`, soFar };
}

export const within = ({ from, to }: Pick<RecapSpan, 'from' | 'to'>, day: DateKey | null | undefined): day is DateKey => !!day && day >= from && day <= to;

/** Which recaps Today should offer: the week on a Monday, the year from 20 December to 7 January. */
export function recapsOn(today: DateKey): RecapKind[] {
  const day = today.slice(5);
  return [...(day >= '12-20' || day <= '01-07' ? ['year' as const] : []), ...(dayOfWeek(today) === 1 ? ['week' as const] : [])];
}

export type RecapFacts = {
  workouts?: { count: number; sets: number; volume: number; lifts: { name: string; weight: number; reps: number }[] };
  questions?: { answered: number; solved: number; bestRun: number };
  habits?: { done: number; rate: number | null; perfectDays: number };
  chores?: { done: number; most?: { name: string; times: number } };
  meals?: { cooked: number; favourite?: { title: string; times: number }; /** Older meals than this weren't kept. */ since?: DateKey };
  books?: { finished: string[]; days: number };
  coffee?: { brews: number; method?: { name: string; times: number }; bean?: string; grams: number };
  golf?: { rounds: number; holes: number; best: { label: string; value: string }[] };
  study?: { days: number; tests: number };
  skills?: { days: number };
  journal?: { days: number };
  party?: { games: number; wins: number; favourite?: string };
  level?: { level: number; title: string; xp: number; from: { label: string; xp: number }[] };
};

export type RecapCardId = 'cover' | 'quiet' | 'all' | keyof RecapFacts;
export type RecapCard = { id: RecapCardId; icon: string; title: string; /** The one big number or name. */ big: string; caption: string; lines: { label: string; value: string }[]; note?: string };

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const many = (n: number, one: string, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
type Line = RecapCard['lines'][number] | false | '' | undefined | null;
const card = (id: RecapCardId, icon: string, title: string, n: number, one: string, more: string, lines: Line[], note?: string): RecapCard =>
  ({ id, icon, title, big: num(n), caption: n === 1 ? one : more, lines: lines.filter((l): l is RecapCard['lines'][number] => !!l).slice(0, 4), ...(note ? { note } : {}) });

/** The cards worth showing, in order. Nothing is ever a zero: a part with nothing in it has no card. */
export function recapCards(facts: RecapFacts, span: RecapSpan): RecapCard[] {
  const { workouts, questions, habits, chores, meals, books, coffee, golf, study, skills, journal, party, level } = facts;
  const cards: RecapCard[] = [];
  if (workouts?.count) {
    cards.push(card('workouts', '🏋️', 'Workouts', workouts.count, 'workout', 'workouts', [
      ...workouts.lifts.slice(0, 3).map((l) => ({ label: l.name, value: `${num(l.weight)} lb × ${l.reps}` })),
      workouts.volume > 0 && { label: 'Lifted in all', value: `${num(workouts.volume)} lb` },
    ], workouts.lifts.length ? 'The heaviest sets are listed.' : undefined));
  }
  if (questions?.answered) {
    cards.push(card('questions', '🧠', 'Daily questions', questions.answered, 'question answered', 'questions answered', [
      questions.solved > 0 && { label: 'Solved', value: num(questions.solved) },
      questions.bestRun > 1 && { label: 'Best streak', value: many(questions.bestRun, 'day') },
    ]));
  }
  if (habits?.done) {
    cards.push(card('habits', '✅', 'Habits', habits.done, 'habit kept', 'habits kept', [
      habits.rate !== null && habits.rate >= 0.5 && { label: 'Of what was due', value: `${Math.round(habits.rate * 100)}%` },
      habits.perfectDays > 0 && { label: 'Days with everything done', value: num(habits.perfectDays) },
    ]));
  }
  if (chores?.done) {
    cards.push(card('chores', '🧹', 'Chores', chores.done, 'chore done', 'chores done', [
      chores.most && chores.most.times > 1 && { label: `Most often: ${chores.most.name}`, value: many(chores.most.times, 'time') },
    ]));
  }
  if (meals?.cooked) {
    cards.push(card('meals', '🍳', 'From your kitchen', meals.cooked, 'meal cooked at home', 'meals cooked at home', [
      meals.favourite && meals.favourite.times > 1 && { label: `Favourite: ${meals.favourite.title}`, value: many(meals.favourite.times, 'time') },
    ], meals.since ? `Counted since ${short(meals.since)}.` : undefined));
  }
  if (books && (books.finished.length || books.days)) {
    const done = books.finished.length;
    cards.push(done
      ? card('books', '📚', 'Reading', done, 'book finished', 'books finished', [
        ...books.finished.slice(0, 3).map((title) => ({ label: title, value: '✓' })),
        books.days > 0 && { label: 'Days you read', value: num(books.days) },
      ])
      : card('books', '📚', 'Reading', books.days, 'day with a book', 'days with a book', []));
  }
  if (coffee?.brews) {
    cards.push(card('coffee', '☕', 'Coffee', coffee.brews, 'cup brewed', 'cups brewed', [
      coffee.method && { label: `Mostly ${coffee.method.name}`, value: many(coffee.method.times, 'time') },
      coffee.bean && { label: 'Favourite beans', value: coffee.bean },
      coffee.grams > 0 && { label: 'Coffee used', value: `${num(coffee.grams)} g` },
    ]));
  }
  if (golf?.rounds) cards.push(card('golf', '⛳', 'Golf', golf.rounds, 'round played', 'rounds played', [...golf.best, golf.holes > 0 && { label: 'Holes', value: num(golf.holes) }]));
  if (study?.days) cards.push(card('study', '🩺', 'Study', study.days, 'day of studying', 'days of studying', [study.tests > 0 && { label: 'Tests finished', value: num(study.tests) }]));
  if (skills?.days) cards.push(card('skills', '🎯', 'Skills', skills.days, 'day of practice', 'days of practice', []));
  if (party?.games) {
    cards.push(card('party', '🎉', 'Party games', party.games, 'game played', 'games played', [
      party.wins > 0 && { label: 'Won', value: num(party.wins) },
      party.favourite && { label: 'Played most', value: party.favourite },
    ]));
  }
  if (journal?.days) cards.push(card('journal', '📔', 'Journal', journal.days, 'day written down', 'days written down', []));

  if (!cards.length) {
    return [{ id: 'quiet', icon: '🌱', title: span.title, big: span.kind === 'week' ? 'A quiet week' : 'A quiet start', caption: span.kind === 'week' ? 'Those are good too. Whatever you do this week will be here next Monday.' : 'Nothing to look back on yet. Anything you do on the site will turn up here.', lines: [] }];
  }
  // Every number again on one card, which is the one to save.
  const all = cards.map((c) => ({ label: `${c.icon} ${c.caption.charAt(0).toUpperCase()}${c.caption.slice(1)}`, value: c.big }));
  if (level && level.xp > 0) {
    cards.push({
      id: 'level', icon: '⭐', title: 'Your level today', big: `Level ${level.level}`, caption: level.title,
      lines: [{ label: 'XP in all', value: num(level.xp) }, ...[...level.from].filter((f) => f.xp > 0).sort((a, b) => b.xp - a.xp).slice(0, 3).map((f) => ({ label: f.label, value: `${num(f.xp)} XP` }))],
    });
  }
  return [
    { id: 'cover', icon: span.kind === 'week' ? '🗓️' : '🎆', title: span.range, big: span.title, caption: cards.length > 4 ? 'You kept busy. Here’s what you did.' : 'Here’s what you did.', lines: [] },
    ...cards,
    ...(all.length > 2 ? [{ id: 'all' as const, icon: '🧾', title: span.range, big: span.title, caption: '', lines: all.slice(0, 12) }] : []),
  ];
}

/** Colours per card, on screen and in the saved picture. White words on both ends of each. */
export const RECAP_LOOKS: Record<RecapCardId, { from: string; to: string; accent: string }> = {
  cover: { from: '#5b21b6', to: '#9d174d', accent: '#fde68a' },
  quiet: { from: '#166534', to: '#0f172a', accent: '#bbf7d0' },
  workouts: { from: '#9a3412', to: '#431407', accent: '#fed7aa' },
  questions: { from: '#1e3a8a', to: '#0f172a', accent: '#93c5fd' },
  habits: { from: '#065f46', to: '#0f172a', accent: '#6ee7b7' },
  chores: { from: '#155e75', to: '#082f49', accent: '#a5f3fc' },
  meals: { from: '#991b1b', to: '#450a0a', accent: '#fecaca' },
  books: { from: '#6b21a8', to: '#2e1065', accent: '#e9d5ff' },
  coffee: { from: '#78350f', to: '#291305', accent: '#fcd34d' },
  golf: { from: '#166534', to: '#052e16', accent: '#bbf7d0' },
  study: { from: '#115e59', to: '#042f2e', accent: '#99f6e4' },
  skills: { from: '#9f1239', to: '#4c0519', accent: '#fecdd3' },
  party: { from: '#86198f', to: '#3b0764', accent: '#f5d0fe' },
  journal: { from: '#475569', to: '#0f172a', accent: '#cbd5e1' },
  level: { from: '#854d0e', to: '#422006', accent: '#fde047' },
  all: { from: '#1e1037', to: '#0b1a2e', accent: '#c4b5fd' },
};
