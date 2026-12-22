// The agenda: everything on the site that has a day, as one list. Chores, planned
// meals, exams and deadlines, study planned for a day, habits, wishlist dates,
// workouts and rounds of golf. Notifications and the calendar feed are drawn from it.
//
// Pure: `buildAgenda` takes what was read (see load.ts, which reads one account's data
// and its household's) and the days wanted. Reading decides whose data it is; nothing
// here can reach another account's.

import { advance, isOpen, type ChoresData } from '@/lib/chores/chores';
import { addDays, eachDay, isDateKey, type DateKey } from '@/lib/habits/dates';
import { isActive, type HabitLink, type HabitsData } from '@/lib/habits/habits';
import { dayStatus, doneOn, habitStarts, isDueOn, isWeekly } from '@/lib/habits/stats';
import type { KitchenState } from '@/lib/recipes/kitchen';
import { isLive, type PlanData } from '@/lib/study/plan';
import type { WishlistData } from '@/lib/wishlist/model';
import { clock, localMoment } from './zone';

export const AGENDA_KINDS = ['exam', 'deadline', 'study', 'chore', 'meal', 'habit', 'wishlist', 'workout', 'golf'] as const;
export type AgendaKind = (typeof AGENDA_KINDS)[number];

export type AgendaItem = {
  /** Stays the same for the same thing on the same day, so it can be a key or a calendar id. */
  id: string;
  kind: AgendaKind;
  title: string;
  /** The person's own calendar day. An open chore keeps the day it was due, so it can be before today. */
  day: DateKey;
  /** "17:30" in their time zone. Only when `allDay` is false. */
  time?: string;
  allDay: boolean;
  /** Where it lives on this site. */
  href: string;
  /** Finished, or (for a date like an exam or a birthday) in the past. Nothing `done` is waiting on anyone. */
  done: boolean;
  /** Household chores: whose it is, or who did it. Absent when it's for anyone, and on everything that's only theirs. */
  who?: string;
  /** A few more words: "Cardiology", "3 pancakes", "4 servings". */
  detail?: string;
  /** Must not be shown to the rest of the household (gift ideas kept for someone else). Leave these off a shared screen. */
  private?: true;
};

/** What there is to build from. Anything left out just isn't in the list. */
export type AgendaSources = {
  chores?: { data: ChoresData; /** Household members' names by account id. */ names: Record<string, string> };
  meals?: { kitchen: Pick<KitchenState, 'plans'>; /** Recipe titles by id. */ titles: Map<string, string> };
  study?: PlanData;
  habits?: { data: HabitsData; /** Days each kind of linked habit was really done elsewhere on the site, ticked or not. */ linked?: Partial<Record<HabitLink, ReadonlySet<DateKey>>> };
  wishlist?: Pick<WishlistData, 'lists'>;
  workouts?: { id: string; at: string; name: string }[];
  golf?: { id: string; date: string; courseName: string; holes: number; finishedAt: string | null }[];
};

export type AgendaRange = {
  /** First and last day wanted, inclusive. */
  from: DateKey;
  to: DateKey;
  /** The person's today. */
  today: DateKey;
  timeZone: string;
  /** Whose agenda it is: decides which chores are theirs. */
  userId: string;
  /** Also open chores and study work from before `from`: they're still waiting. */
  overdue?: boolean;
  /** Everyone's chores, not only theirs and the ones for anyone. */
  household?: boolean;
};

/** Longest range anyone can ask for, so a mistake can't build years of habits. */
export const MAX_DAYS = 400;
/** A chore on a fixed calendar (bins every Monday) is shown this many times ahead at most. */
const MAX_REPEATS = 200;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function choreItems({ data, names }: NonNullable<AgendaSources['chores']>, range: AgendaRange): AgendaItem[] {
  const { from, to, today, userId } = range;
  const forThem = (person: string | null) => range.household || person === null || person === userId;
  const who = (person: string | null) => (person && names[person] ? { who: names[person] } : {});
  const items: AgendaItem[] = [];
  const byId = new Map(data.chores.map((c) => [c.id, c]));

  for (const chore of data.chores) {
    if (!isOpen(chore) || !chore.due || !forThem(chore.assignee)) continue;
    const add = (day: DateKey) => items.push({ id: `chore:${chore.id}:${day}`, kind: 'chore', title: chore.name, day, allDay: true, href: '/chores', done: false, ...who(chore.assignee) });
    if (chore.due <= to && (chore.due >= from || (range.overdue && chore.due < today))) add(chore.due);
    // On a fixed calendar the later ones are known too. One counted from the day it's done isn't: it depends when that is.
    if (!chore.repeat || chore.fromDone) continue;
    for (let n = 1, shown = 0; shown < MAX_REPEATS && n < 5000; n++) {
      const day = advance(chore.due, chore.repeat, n);
      if (day > to) break;
      // A missed one isn't owed twice: only the days from today on repeat.
      if (day < from || day <= today) continue;
      add(day);
      shown++;
    }
  }
  for (const entry of data.log) {
    const chore = byId.get(entry.choreId);
    if (!chore || entry.skipped || entry.date < from || entry.date > to || !(forThem(entry.by) || forThem(chore.assignee))) continue;
    items.push({ id: `chore-done:${entry.id}`, kind: 'chore', title: chore.name, day: entry.date, allDay: true, href: '/chores', done: true, ...who(entry.by) });
  }
  return items;
}

/** Meals planned for a day. Meal prep has no day of its own, so it isn't here. */
function mealItems({ kitchen, titles }: NonNullable<AgendaSources['meals']>, { from, to }: AgendaRange): AgendaItem[] {
  return Object.entries(kitchen.plans).flatMap(([week, entries]) => entries.flatMap((entry): AgendaItem[] => {
    if (entry.day === null) return [];
    const day = addDays(week, entry.day);
    const title = titles.get(entry.recipeId);
    if (!title || day < from || day > to) return [];
    return [{ id: `meal:${entry.id}`, kind: 'meal', title, day, allDay: true, href: '/recipes?view=week', done: entry.cooked === true, detail: plural(entry.servings, 'serving') }];
  }));
}

function studyItems(plan: PlanData, range: AgendaRange): AgendaItem[] {
  const { from, to, today } = range;
  const items: AgendaItem[] = [];
  for (const d of plan.deadlines) {
    // Gone from her calendar: she hasn't decided about it yet, so it isn't announced as if it were on.
    if (d.gone || d.dueOn < from || d.dueOn > to) continue;
    const test = d.kind === 'exam' || d.kind === 'quiz' || d.kind === 'practical';
    items.push({ id: `exam:${d.id}`, kind: test ? 'exam' : 'deadline', title: d.title, day: d.dueOn, allDay: true, href: '/study/plan', done: d.dueOn < today, ...(d.course ? { detail: d.course } : {}) });
  }
  for (const task of plan.tasks) {
    if (!isLive(plan, task, today)) continue;
    for (const [day, left] of Object.entries(task.plate)) {
      if (left <= 0 || day > to || (day < from && !(range.overdue && day < today))) continue;
      items.push({ id: `study:${task.id}:${day}`, kind: 'study', title: task.title, day, allDay: true, href: '/study', done: false, detail: plural(left, 'pancake') });
    }
  }
  return items;
}

/** Habits on the days they're due. Ones done "3 times a week" aren't due on any one day, so they aren't here. */
function habitItems({ data, linked }: NonNullable<AgendaSources['habits']>, { from, to, today }: AgendaRange): AgendaItem[] {
  const starts = habitStarts(data.habits, data.log);
  const none = new Set<DateKey>();
  const days = eachDay(from, to);
  return data.habits.flatMap((habit) => {
    if (isWeekly(habit)) return [];
    const start = starts.get(habit.id)!;
    return days.flatMap((day): AgendaItem[] => {
      const due = day > today ? isActive(habit) && isDueOn(habit, day) : isDueOn(habit, day) && dayStatus(habit, data.log, day, today, none, start) !== 'off';
      if (!due) return [];
      const done = doneOn(data.log, day, habit) || (!!habit.link && !!linked?.[habit.link]?.has(day));
      return [{ id: `habit:${habit.id}:${day}`, kind: 'habit', title: habit.name, day, allDay: true, href: '/habits', done }];
    });
  });
}

function wishlistItems({ lists }: NonNullable<AgendaSources['wishlist']>, { from, to, today }: AgendaRange): AgendaItem[] {
  return lists.flatMap((list): AgendaItem[] => {
    if (!list.date || list.date < from || list.date > to) return [];
    const what = list.occasion || list.name;
    const forSomeone = list.kind === 'for';
    return [{
      id: `wishlist:${list.id}`, kind: 'wishlist', title: forSomeone && list.person && !what.includes(list.person) ? `${list.person}: ${what}` : what,
      day: list.date, allDay: true, href: '/wishlist', done: list.date < today, ...(forSomeone ? { private: true as const } : {}),
    }];
  });
}

function workoutItems(workouts: NonNullable<AgendaSources['workouts']>, { from, to, timeZone }: AgendaRange): AgendaItem[] {
  return workouts.flatMap((w): AgendaItem[] => {
    const at = Date.parse(w.at);
    if (!Number.isFinite(at)) return [];
    const { day, minutes } = localMoment(at, timeZone);
    if (day < from || day > to) return [];
    return [{ id: `workout:${w.id}`, kind: 'workout', title: w.name, day, time: clock(minutes), allDay: false, href: '/workout', done: true }];
  });
}

function golfItems(rounds: NonNullable<AgendaSources['golf']>, { from, to }: AgendaRange): AgendaItem[] {
  return rounds.filter((r) => r.date >= from && r.date <= to)
    .map((r) => ({ id: `golf:${r.id}`, kind: 'golf', title: r.courseName || 'Golf', day: r.date, allDay: true, href: '/golf', done: !!r.finishedAt, detail: plural(r.holes, 'hole') }));
}

/** Everything in the range, by day; in a day, exams first, then by kind, then name, with timed things last in order. */
export function buildAgenda(sources: AgendaSources, wanted: AgendaRange): AgendaItem[] {
  const last = addDays(wanted.from, MAX_DAYS - 1);
  const range = wanted.to > last ? { ...wanted, to: last } : wanted;
  const items = [
    ...(sources.chores ? choreItems(sources.chores, range) : []),
    ...(sources.meals ? mealItems(sources.meals, range) : []),
    ...(sources.study ? studyItems(sources.study, range) : []),
    ...(sources.habits ? habitItems(sources.habits, range) : []),
    ...(sources.wishlist ? wishlistItems(sources.wishlist, range) : []),
    ...(sources.workouts ? workoutItems(sources.workouts, range) : []),
    ...(sources.golf ? golfItems(sources.golf, range) : []),
    // A damaged row with no real date costs itself, not the whole agenda.
  ].filter((i) => isDateKey(i.day));
  const rank = (i: AgendaItem) => AGENDA_KINDS.indexOf(i.kind);
  return items.sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '').localeCompare(b.time ?? '') || rank(a) - rank(b) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

/** What's still waiting on them today: due today, or a chore or study work left from before. */
export function openToday(items: AgendaItem[], today: DateKey): AgendaItem[] {
  return items.filter((i) => !i.done && (i.day === today || (i.day < today && (i.kind === 'chore' || i.kind === 'study'))));
}
