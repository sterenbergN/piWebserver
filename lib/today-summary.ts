// Everything Home or Today shows on opening, read together: the pages used to ask 20-odd
// separate questions, several of them twice. The reading is done by the same functions the
// cards' own routes use, and the sums by lib/today-cards.ts, so the numbers are the same.
//
// Every read is of the caller's own account and household; the route has checked who that is.

import { choreXp } from '@/lib/chores/stats';
import { helpAnswer } from '@/lib/chores/exam-help-store';
import { readChores } from '@/lib/chores/store';
import { loadCoffee } from '@/lib/coffee/store';
import { dayAnswer, questionProgress } from '@/lib/daily/answers';
import type { DateKey } from '@/lib/habits/dates';
import { habitXp } from '@/lib/habits/stats';
import { readHabits } from '@/lib/habits/store';
import { openFollowUps, type JournalEntry } from '@/lib/journal/journal';
import { readJournal } from '@/lib/journal/store';
import { normalizeWorkId } from '@/lib/notes/items';
import { pagesTiedTo } from '@/lib/notes/store';
import { openNotes } from '@/lib/quick-notes/quick-notes';
import { readQuickNotes } from '@/lib/quick-notes/store';
import { readLibrary, readProgressFile } from '@/lib/reader/store';
import { readVisibleRecipes } from '@/lib/recipes/book';
import { emptyKitchen } from '@/lib/recipes/kitchen';
import { readKitchen } from '@/lib/recipes/kitchen-read';
import { boardSummary } from '@/lib/skills/model';
import { readSkillsSynced } from '@/lib/skills/read';
import { readSkills, readSkillsProgress } from '@/lib/skills/store';
import { skillsXp } from '@/lib/skills/xp';
import { planAnswer } from '@/lib/study/plan-answer';
import { readStudyXp } from '@/lib/study/store';
import { countUnread } from '@/lib/tickets/unread-store';
import { loadUserHistory } from '@/lib/workout/history';
import { findWorkoutUser } from '@/lib/workout/users';
import { workoutXp } from '@/lib/workout/xp';
import { choresDue, daysBefore, habitCount, progressCard, questionCard, readerCard, skillsCard, workoutCard } from './today-cards';
import { coffeeCard } from './today-coffee';
import { cardRecipes, kitchenNow } from './today-kitchen';
import type { PartName, Summary, SummaryParts, SummaryView } from './today-parts';
import { readTodayHidden, type TodayCard } from './today-prefs';

export type SummaryRequest = {
  view: SummaryView;
  /** The person's own day and time zone. */
  today: DateKey;
  timeZone: string;
  /** Signed in as the admin too: they see every recipe. */
  isAdmin?: boolean;
  /** Whose feedback tickets to count: null when they can't file any. */
  reporter?: string | null;
};

const VIEWS: Record<SummaryView, PartName[]> = {
  today: ['hidden', 'habits', 'chores', 'study', 'notes', 'kitchen', 'help', 'tickets', 'question', 'tied', 'progress', 'workout', 'skills', 'reader', 'journal', 'followUps', 'coffee', 'recipes', 'xp'],
  home: ['hidden', 'tickets', 'question', 'progress', 'workout', 'xp', 'habitCount', 'choresDue', 'wrote', 'kitchenNow', 'jots'],
};

/** On Today, the parts that belong to a card that can be taken off the page. */
const CARD_OF: Partial<Record<PartName, TodayCard>> = { question: 'question', tied: 'question', study: 'study', reader: 'reader', skills: 'skills', notes: 'notes' };

/** A talk's transcript can be long and no card shows it; the journal page gets it with the day. */
const withoutTranscripts = (entry: JournalEntry | undefined): JournalEntry | null =>
  (entry ? { ...entry, ...(entry.talks ? { talks: entry.talks.map((t) => ({ ...t, transcript: '' })) } : {}) } : null);

/** Reads once however many parts want it. */
const once = <T>(read: () => Promise<T>) => {
  let held: Promise<T> | null = null;
  return () => (held ??= read());
};

export async function loadSummary(userId: string, { view, today, timeZone, isAdmin = false, reporter = null }: SummaryRequest): Promise<Summary> {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  const hidden = once(async () => readTodayHidden((await findWorkoutUser(userId))?.todayHidden));
  const habits = once(() => readHabits(userId, today));
  const chores = once(() => readChores(userId, today));
  const day = once(() => dayAnswer(userId, today));
  const progress = once(async () => (await questionProgress(userId, today)).stats);
  const history = once(() => loadUserHistory(userId));
  const journal = once(() => readJournal(userId));
  const kitchen = once(() => readKitchen(userId, today));
  const book = once(() => readVisibleRecipes({ userId, isAdmin }));
  // With its card shown, the read that also brings in what the Reader knows; otherwise only what the XP needs.
  const skills = once(async () => {
    if (view === 'today' && !(await hidden()).includes('skills')) return readSkillsSynced(userId);
    const [data, answers] = await Promise.all([readSkills(userId), readSkillsProgress(userId)]);
    return { data, progress: answers };
  });

  const read: { [K in PartName]: () => Promise<SummaryParts[K]> } = {
    hidden: async () => ({ cards: await hidden() }),
    habits: async () => ({ data: await habits() }),
    chores,
    study: async () => {
      const answer = await planAnswer(userId, today);
      // The card never shows the calendar's events, and there can be hundreds.
      return { ...answer, plan: { ...answer.plan, calendar: { ...answer.plan.calendar, events: [] } } };
    },
    notes: async () => ({ data: await readQuickNotes(userId) }),
    kitchen,
    help: () => helpAnswer(userId, today),
    tickets: async () => ({ unread: reporter ? await countUnread(reporter) : 0 }),
    question: async () => { const { day: questions, answered } = await day(); return { card: questionCard(questions, answered) }; },
    tied: async () => {
      const core = (await day()).day?.core;
      const question = core ? normalizeWorkId(core.id) : '';
      return { question, pages: question ? await pagesTiedTo(userId, [question]) : [] };
    },
    progress: async () => progressCard(await progress()),
    workout: async () => workoutCard(await history(), timeZone),
    skills: async () => { const { data, progress: answers } = await skills(); return skillsCard(boardSummary(data, answers, today)); },
    reader: async () => { const [library, places] = await Promise.all([readLibrary(userId), readProgressFile(userId)]); return readerCard(library.books, places); },
    journal: async () => { const { entries } = await journal(); return { entry: withoutTranscripts(entries[today]), before: daysBefore(Object.keys(entries), today) }; },
    followUps: async () => ({ todo: openFollowUps(await journal(), today) }),
    coffee: async () => coffeeCard(await loadCoffee(userId)),
    recipes: async () => { const [recipes, { kitchen: held }] = await Promise.all([book(), kitchen()]); return cardRecipes(recipes, held ?? emptyKitchen(), today); },
    xp: async () => {
      const [stats, habitData, { data: choreData }, workouts, study, { data, progress: answers }] = await Promise.all([progress(), habits(), chores(), history(), readStudyXp(userId), skills()]);
      return { questions: stats.total.xp, habits: habitXp(habitData, today), chores: choreXp(choreData, userId), workouts: workoutXp(workouts), study, skills: skillsXp(data, answers) };
    },
    habitCount: async () => habitCount(await habits(), today),
    choresDue: async () => ({ count: choresDue((await chores()).data, userId, today) }),
    kitchenNow: async () => { const [recipes, { kitchen: held }] = await Promise.all([book(), kitchen()]); return kitchenNow(recipes, held ?? emptyKitchen(), today); },
    wrote: async () => ({ today: !!(await journal()).entries[today] }),
    jots: async () => ({ open: openNotes(await readQuickNotes(userId)).length }),
  };

  const parts: Partial<Record<PartName, { ok: true; data: unknown } | { ok: false }>> = {};
  await Promise.all(VIEWS[view].map(async (name) => {
    try {
      const card = view === 'today' ? CARD_OF[name] : undefined;
      if (card && (await hidden()).includes(card)) return;
      parts[name] = { ok: true, data: await read[name]() };
    } catch (error) {
      // Its card asks its own route next, which reports what's wrong. Not the message here: it can quote what's in the file.
      console.error(`Today summary: ${name} couldn't be read (${error instanceof Error ? error.name : 'unknown'})`);
      parts[name] = { ok: false };
    }
  }));
  return { account: userId, today, parts: parts as Summary['parts'] };
}
