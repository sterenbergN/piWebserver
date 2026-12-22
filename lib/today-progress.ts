// "X of Y done today" at the top of Today: what counts toward the day, and what's left of it.

/** What Study has today. Nothing planned (or a day off with nothing on the plate) doesn't count. */
export type StudyDay = { left: number; done: boolean };
/** What Skills has today: questions still due, and whether today's review is done. */
export type SkillsDay = { due: number; done: boolean };

export type DayParts = {
  /** Today's question, when there is one and it's shown. */
  question?: { done: boolean } | null;
  /** Habits due today (not the weekly ones). */
  habits: { due: number; done: number };
  /** Chores: due today or overdue, and the ones finished today. */
  chores: { pending: number; done: number };
  /** The journal, once signed in. */
  journal?: { done: boolean } | null;
  study?: StudyDay | null;
  skills?: SkillsDay | null;
  /** A workout logged today. There's no schedule to be behind on, so it only ever adds. */
  workedOut?: boolean;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function dayProgress(parts: DayParts): { total: number; done: number; left: string } {
  const { question, habits, chores, journal, study, skills, workedOut } = parts;
  const items: { total: number; done: number; left: string }[] = [
    { total: question ? 1 : 0, done: question?.done ? 1 : 0, left: 'question' },
    { total: habits.due, done: habits.done, left: plural(habits.due - habits.done, 'habit') },
    { total: chores.pending + chores.done, done: chores.done, left: plural(chores.pending, 'chore') },
    { total: study ? 1 : 0, done: study?.done ? 1 : 0, left: 'study' },
    { total: skills ? 1 : 0, done: skills?.done ? 1 : 0, left: 'skills review' },
    { total: journal ? 1 : 0, done: journal?.done ? 1 : 0, left: 'journal' },
    { total: workedOut ? 1 : 0, done: workedOut ? 1 : 0, left: '' },
  ];
  const left = items.filter((i) => i.done < i.total).map((i) => i.left);
  return {
    total: items.reduce((n, i) => n + i.total, 0),
    done: items.reduce((n, i) => n + i.done, 0),
    left: left.length ? `Left: ${left.join(', ')}` : '',
  };
}

/** Study's part of the day, from the plate: null when it has nothing for today. */
export function studyDay(view: { total: number; eatenToday: number; clean: boolean }, reviewedToday: boolean): StudyDay | null {
  if (view.total > 0) return { left: view.total, done: false };
  return view.clean || view.eatenToday > 0 || reviewedToday ? { left: 0, done: true } : null;
}

/** Skills' part of the day: null when nothing's due and nothing was answered. */
export function skillsDay(board: { due: number; answeredToday: number }, enough: number): SkillsDay | null {
  const done = board.answeredToday >= enough || (board.answeredToday > 0 && board.due === 0);
  return done || board.due > 0 ? { due: board.due, done } : null;
}
