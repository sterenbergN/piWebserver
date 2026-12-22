import { isDateKey, type DateKey } from '@/lib/habits/dates';
import { publicDay } from './grade';
import { questionStats, scoreAll } from './progress';
import { answeredView, gradingMap, readDay, readFeedback, readUserDaily } from './store';

// What the daily question's routes answer with, also read by Today's summary.

/** A day's questions as this person may see them: answered ones come with their key and grade. */
export async function dayAnswer(userId: string | null, date: DateKey) {
  const day = isDateKey(date) ? await readDay(date) : null;
  const answered: Record<string, ReturnType<typeof answeredView>> = {};
  /** Checks already used on questions not finished yet. */
  const tries: Record<string, number> = {};
  if (day && userId) {
    const [{ attempts, pending }, { entries }] = await Promise.all([readUserDaily(userId), readFeedback()]);
    for (const q of [day.core, ...day.bonus]) if (pending?.[q.id]) tries[q.id] = pending[q.id];
    for (const q of [day.core, ...day.bonus]) {
      const attempt = attempts.find((a) => a.questionId === q.id);
      if (attempt) answered[q.id] = answeredView(q, attempt, entries.find((e) => e.questionId === q.id && e.userId === userId));
    }
  }
  return { day: day ? publicDay(day) : null, answered, tries };
}

/** Every answer scored, with the stats worked out from them. */
export async function questionProgress(userId: string, today: DateKey) {
  const [{ attempts, leaderboard }, questions] = await Promise.all([readUserDaily(userId), gradingMap()]);
  const scored = scoreAll(attempts, questions);
  return { scored, leaderboard: !!leaderboard, stats: questionStats(scored, today) };
}
