// What each card on Today and Home shows, worked out from the data behind it. The summary
// route (lib/today-summary.ts) runs these on the server; a card that has to ask for itself
// runs the same one on what its own route sends, so the two can't disagree.
// Only light imports here: Home loads this. The kitchen's sums are in today-kitchen.ts.

import { localMoment } from '@/lib/agenda/zone';
import { isOpen, type ChoresData } from '@/lib/chores/chores';
import { dueStatus } from '@/lib/chores/stats';
import type { PublicDay, QuestionStatus } from '@/lib/daily/grade';
import type { questionStats } from '@/lib/daily/progress';
import type { Track } from '@/lib/daily/types';
import { localDayOf, localToday, type DateKey } from '@/lib/habits/dates';
import { isActive, type HabitsData } from '@/lib/habits/habits';
import { isDueOn, isWeekly } from '@/lib/habits/stats';
import { writingStreak, type JournalEntry, type Mood, type OpenFollowUp } from '@/lib/journal/journal';
import { booksInProgress, readingState, type BookMeta, type Progress } from '@/lib/reader/items';
import type { BoardSummary } from '@/lib/skills/model';
import { trainingStreak } from '@/lib/workout/session-insights';

export type QuestionCardData = { id: string; title: string; track: Track; topic: string; difficulty: number; date: DateKey; boss: boolean; bonus: number; status: QuestionStatus | null };

/** The day's main question and how you did on it, without the question itself. Null on a day with none. */
export function questionCard(day: PublicDay | null | undefined, answered: Record<string, { status: QuestionStatus }> | undefined): QuestionCardData | null {
  if (!day) return null;
  const { id, title, track, topic, difficulty } = day.core;
  return { id, title, track, topic, difficulty, date: day.date, boss: !!day.boss, bonus: day.bonus.length, status: answered?.[id]?.status ?? null };
}

type Stats = ReturnType<typeof questionStats>;
export type ProgressCardData = { streak: number; doneToday: boolean; xp: number; weeks: { week: string; xp: number }[] };

export const progressCard = ({ streak, total, weeks }: Pick<Stats, 'streak' | 'total' | 'weeks'>): ProgressCardData =>
  ({ streak: streak.current, doneToday: streak.doneToday, xp: total.xp, weeks: weeks.map(({ week, xp }) => ({ week, xp })) });

export type WorkoutCardData = { today: boolean; thisWeek: number; weekStreak: number; last: { name: string; at: string } | null };

/** A moment as the clock on the wall says it in `zone`, but on this machine's clock, so "this week" is theirs and not the Pi's. */
function wallClock(at: number, zone: string) {
  const { day, minutes } = localMoment(at, zone);
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 0, minutes);
}

/** `zone`: whose clock to go by, when that isn't this machine's. */
export function workoutCard(history: { name?: string; timestamp?: string }[], zone?: string, now = new Date()): WorkoutCardData {
  const there = zone ? wallClock(now.getTime(), zone) : now;
  const times = zone
    ? history.map((w) => { const at = Date.parse(w.timestamp ?? ''); return { timestamp: Number.isFinite(at) ? wallClock(at, zone).toISOString() : '' }; })
    : history;
  const streak = trainingStreak(times, there);
  const today = localToday(there);
  const last = [...history].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))[0];
  return {
    today: times.some((w) => localDayOf(w.timestamp ?? '') === today), thisWeek: streak.workoutsThisWeek, weekStreak: streak.weekStreak,
    last: last ? { name: last.name || 'Workout', at: String(last.timestamp ?? '') } : null,
  };
}

/** Daily habits due today, and how many are done. The "3 times a week" ones aren't due on any one day. */
export function habitCount(data: HabitsData, today: DateKey) {
  const due = data.habits.filter((h) => isActive(h) && !isWeekly(h) && isDueOn(h, today));
  return { due: due.length, done: due.filter((h) => (data.log[today]?.[h.id] ?? 0) >= h.target).length };
}

/** Chores due today or late that are yours or anyone's. */
export const choresDue = (data: ChoresData, me: string | null, today: DateKey) =>
  data.chores.filter((c) => isOpen(c) && (!c.assignee || c.assignee === me) && ['overdue', 'today'].includes(dueStatus(c, today).status)).length;

export type SkillsCardData = { subjects: number; due: number; streak: number; answeredToday: number; fading: number; sme: number; step: { title: string; detail: string; href: string } | null };

export function skillsCard(board: Pick<BoardSummary, 'subjects' | 'due' | 'streak' | 'answeredToday' | 'nextSteps'>): SkillsCardData {
  const step = board.nextSteps.find((s) => s.kind !== 'review');
  return {
    subjects: board.subjects.length, due: board.due, streak: board.streak, answeredToday: board.answeredToday,
    fading: board.subjects.reduce((n, s) => n + s.fading.length, 0), sme: board.subjects.filter((s) => s.sme).length,
    step: step ? { title: step.title, detail: step.detail, href: step.href } : null,
  };
}

export type ReaderCardData = { books: number; reading: number; finished: number; current: { book: Pick<BookMeta, 'id' | 'title' | 'hasCover' | 'format'>; place: Progress } | null };

export function readerCard(books: BookMeta[], progress: Record<string, Progress>): ReaderCardData {
  const reading = booksInProgress(books, progress);
  const first = reading[0];
  return {
    books: books.length, reading: reading.length, finished: books.filter((b) => readingState(progress[b.id]) === 'finished').length,
    current: first ? { book: { id: first.id, title: first.title, hasCover: first.hasCover, format: first.format }, place: progress[first.id] } : null,
  };
}

/** Today's entry, and the days in a row with one up to yesterday: writing (or not) today adds one or doesn't. */
export type JournalCardData = { written: boolean; text: string; mood: Mood | null; talks: number; before: number };

export function journalCard(entry: Pick<JournalEntry, 'text' | 'mood' | 'talks'> | null | undefined, dates: Iterable<DateKey>, today: DateKey): JournalCardData {
  return {
    written: !!entry, text: entry?.text ?? '', mood: entry?.mood ?? null, talks: entry?.talks?.length ?? 0,
    before: writingStreak([...dates].filter((d) => d !== today), today),
  };
}

/** How many follow-ups from your journal's talks Today shows. */
export const FOLLOW_UPS_SHOWN = 3;
export type FollowUpsData = { shown: OpenFollowUp[]; total: number };
export const followUpsCard = (todo: OpenFollowUp[]): FollowUpsData => ({ shown: todo.slice(0, FOLLOW_UPS_SHOWN), total: todo.length });
