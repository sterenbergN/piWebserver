// The parts of the one answer Home and Today load from (GET /api/today/summary), as types
// both sides share. Each part is on its own: one that couldn't be read says so, and its
// card asks for itself. A card taken off Today isn't read, so its part isn't there at all.

import type { HouseholdInfo } from '@/components/chores/useChores';
import type { PlanState } from '@/components/study/usePlan';
import type { HelpState } from '@/components/study/ExamHelpBanner';
import type { ChoresData } from '@/lib/chores/chores';
import type { DateKey } from '@/lib/habits/dates';
import type { HabitsData } from '@/lib/habits/habits';
import type { TiedPage } from '@/lib/notes/store';
import type { XpSources } from '@/lib/progress/sources';
import type { QuickNotesData } from '@/lib/quick-notes/quick-notes';
import type { KitchenState } from '@/lib/recipes/kitchen';
import type { FollowUpsData, JournalCardData, ProgressCardData, QuestionCardData, ReaderCardData, SkillsCardData, WorkoutCardData } from './today-cards';
import type { CoffeeCardData } from './today-coffee';
import type { CardRecipes } from './today-kitchen';
import type { TodayCard } from './today-prefs';

export type SummaryView = 'today' | 'home';

export type SummaryParts = {
  /** Cards taken off Today. */
  hidden: { cards: TodayCard[] };
  // What the page's own hooks load, whole: they go on to change it.
  habits: { data: HabitsData };
  chores: { data: ChoresData; household: HouseholdInfo };
  study: PlanState;
  notes: { data: QuickNotesData };
  kitchen: { kitchen: KitchenState | null; household: HouseholdInfo };
  help: HelpState;
  tickets: { unread: number };
  // Only what the cards show.
  question: { card: QuestionCardData | null };
  /** Your pages in Notes for today's question. */
  tied: { question: string; pages: TiedPage[] };
  progress: ProgressCardData;
  workout: WorkoutCardData;
  skills: SkillsCardData;
  reader: ReaderCardData;
  journal: JournalCardData;
  followUps: FollowUpsData;
  coffee: CoffeeCardData;
  recipes: CardRecipes;
  xp: XpSources;
  // Home's counts.
  habitCount: { due: number; done: number };
  choresDue: { count: number };
  kitchenNow: { left: number; tonight: string };
  jots: { open: number };
};
export type PartName = keyof SummaryParts;

export type Summary = { today: DateKey; parts: { [K in PartName]?: { ok: true; data: SummaryParts[K] } | { ok: false } } };
