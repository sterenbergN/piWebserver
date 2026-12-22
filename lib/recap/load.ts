// What one account did in a recap's days, counted with the same functions its own pages use, so
// a card never says something different from the page it's about. Read only (apart from the diary
// of cooked meals). The caller has already checked who's asking.

import path from 'path';
import { localMoment } from '@/lib/agenda/zone';
import { findHousehold } from '@/lib/chores/households';
import { choresOf } from '@/lib/chores/read';
import { choreXp } from '@/lib/chores/stats';
import { methodInfo } from '@/lib/coffee/model';
import { overview } from '@/lib/coffee/stats';
import { loadCoffee } from '@/lib/coffee/store';
import { questionStats, questionStreak, scoreAll } from '@/lib/daily/progress';
import { gradingMap, readUserDaily } from '@/lib/daily/store';
import { habitDays } from '@/lib/garden/load';
import { readHabits } from '@/lib/habits/store';
import { golfStats } from '@/lib/golf/stats';
import { readRoundsFor } from '@/lib/golf/store';
import { addDays, eachDay, type DateKey } from '@/lib/habits/dates';
import { completion, freezeState, habitXp, isPerfectDay } from '@/lib/habits/stats';
import { normalizeJournal } from '@/lib/journal/journal';
import { readJson } from '@/lib/json-store';
import { levelOf, noXp, XP_SOURCES } from '@/lib/progress/sources';
import { readLibrary, readProgressFile, readReadingDays } from '@/lib/reader/store';
import { loadCooked } from '@/lib/recipes/cooked-store';
import { normalizeRecipesData, type RecipesData } from '@/lib/recipes/recipes';
import { readSkillsProgress, readSkillsXp } from '@/lib/skills/store';
import { reviewDays } from '@/lib/skills/xp';
import { readProgress, readStudyXp } from '@/lib/study/store';
import { studyDays } from '@/lib/study/study';
import { getWorkoutData } from '@/lib/workout/data';
import { loadUserHistory } from '@/lib/workout/history';
import { exerciseStats, totals, type Workout } from '@/lib/workout/insights';
import { workoutXp } from '@/lib/workout/xp';
import { partyFacts } from './party';
import { recapCards, spanOf, within, type RecapCard, type RecapFacts, type RecapKind, type RecapSpan } from './recap';

export type Recap = { span: RecapSpan; cards: RecapCard[]; /** Parts that couldn't be read just now. */ failed: string[] };

/** The one that comes up most, and how often. */
function most(keys: string[]) {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top ? { key: top[0], times: top[1] } : null;
}

const isId = (id: string) => /^[\w-]{1,64}$/.test(id);

export async function loadRecap(userId: string, kind: RecapKind, { today, timeZone }: { today: DateKey; timeZone: string }): Promise<Recap> {
  if (!isId(userId)) throw new Error('Invalid account');
  const span = spanOf(kind, today);
  const dayOf = (at: string | number | null | undefined) => {
    const ms = typeof at === 'number' ? at : Date.parse(at ?? '');
    return Number.isFinite(ms) ? localMoment(ms, timeZone).day : null;
  };
  const failed: string[] = [];
  const read = async <T>(label: string, load: () => Promise<T>): Promise<T | undefined> => {
    try { return await load(); } catch (error) {
      console.error(`Recap: couldn't read ${label}:`, error instanceof Error ? error.message : 'unknown error');
      failed.push(label);
      return undefined;
    }
  };

  const xp = noXp();
  const household = await findHousehold(userId).catch(() => null);
  const [workouts, questions, habits, chores, meals, books, coffee, golf, study, skills, journal, party] = await Promise.all([
    read('workouts', async (): Promise<RecapFacts['workouts']> => {
      const history = (await loadUserHistory(userId)).filter((w): w is typeof w & Workout => typeof w.timestamp === 'string');
      xp.workouts = workoutXp(history);
      const inSpan = history.filter((w) => within(span, dayOf(w.timestamp)));
      const { lifts } = await getWorkoutData<{ lifts?: { id: string; name?: string }[] }>('lifts.json', { lifts: [] });
      const heaviest = exerciseStats(inSpan, 'all', { lifts: Object.fromEntries((lifts ?? []).map((l) => [l.id, l])) }).flatMap((stat) => {
        const sets = stat.sessions.flatMap((s) => s.sets).map((s) => ({ weight: Number(s.weight) || 0, reps: Number(s.reps) }));
        const top = sets.sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
        return top?.weight > 0 ? [{ name: stat.name, ...top }] : [];
      });
      const { workouts: count, sets, volume } = totals(inSpan, 0);
      return { count, sets, volume, lifts: heaviest.sort((a, b) => b.weight - a.weight).slice(0, 3) };
    }),
    read('questions', async (): Promise<RecapFacts['questions']> => {
      const { attempts } = await readUserDaily(userId);
      const scored = scoreAll(attempts, await gradingMap());
      xp.questions = scored.reduce((sum, a) => sum + a.xp, 0);
      const { total } = questionStats(scored.filter((a) => within(span, a.answeredOn)), span.to);
      return { answered: total.answered, solved: total.solved, bestRun: questionStreak(attempts.filter((a) => within(span, a.date)), span.to).best };
    }),
    read('habits', async (): Promise<RecapFacts['habits']> => {
      const data = await readHabits(userId, today);
      xp.habits = habitXp(data, today);
      const done = habitDays(data).filter((d) => within(span, d));
      const first = done.reduce((a, b) => (b < a ? b : a), span.to);
      return {
        done: done.length,
        rate: completion(data.habits, data.log, span.from, span.to, today, freezeState(data, today).frozen).rate,
        // Nothing was perfect before the first thing was done, so a new account isn't walked from January.
        perfectDays: done.length ? eachDay(first, span.to).filter((d) => isPerfectDay(data, d)).length : 0,
      };
    }),
    read('chores', async (): Promise<RecapFacts['chores']> => {
      if (!household) return undefined;
      const data = await choresOf(household.id, today);
      xp.chores = choreXp(data, userId);
      const mine = data.log.filter((e) => !e.skipped && e.by === userId && within(span, e.date));
      const top = most(mine.map((e) => e.choreId));
      const name = top && data.chores.find((c) => c.id === top.key)?.name;
      return { done: mine.length, ...(top && name ? { most: { name, times: top.times } } : {}) };
    }),
    read('meals', async (): Promise<RecapFacts['meals']> => {
      const all = await loadCooked({ householdId: household?.id ?? null, userId }, today);
      const cooked = all.filter((m) => within(span, m.on));
      const top = most(cooked.flatMap((m) => (m.recipeId ? [m.recipeId] : [])));
      const book = top && normalizeRecipesData(await readJson<RecipesData | null>(path.join(process.cwd(), '.data', 'recipes', 'recipes.json'), null));
      const recipe = book?.recipes.find((r) => r.id === top!.key && (!r.private || r.ownerId === userId));
      // The kitchen used to forget meals after half a year, so a count that starts late says so.
      const first = all[0]?.on;
      return {
        cooked: cooked.length,
        ...(recipe ? { favourite: { title: recipe.title, times: top!.times } } : {}),
        ...(first && kind === 'year' && first > addDays(span.from, 31) ? { since: first } : {}),
      };
    }),
    read('reading', async (): Promise<RecapFacts['books']> => {
      const [library, progress, days] = await Promise.all([readLibrary(userId), readProgressFile(userId), readReadingDays(userId)]);
      const finished = library.books.filter((b) => within(span, dayOf(progress[b.id]?.finishedAt)));
      return { finished: finished.map((b) => b.title), days: days.filter((d) => within(span, d)).length };
    }),
    read('coffee', async (): Promise<RecapFacts['coffee']> => {
      const data = await loadCoffee(userId);
      const made = overview({ ...data, brews: data.brews.filter((b) => within(span, dayOf(b.at))) }, new Date());
      const method = made.favouriteMethod;
      return {
        brews: made.total, grams: made.coffeeGrams,
        ...(method ? { method: { name: methodInfo(method.method, data.methods).label, times: method.count } } : {}),
        ...(made.favouriteBean ? { bean: made.favouriteBean.bean.name } : {}),
      };
    }),
    read('golf', async (): Promise<RecapFacts['golf']> => {
      const rounds = (await readRoundsFor(userId)).filter((r) => within(span, dayOf(r.date)));
      const both = [golfStats(rounds, userId, 'golf'), golfStats(rounds, userId, 'disc')];
      const best = both.flatMap((s) => ([18, 9] as const).flatMap((holes) => {
        const round = s.best[holes];
        if (!round) return [];
        const toPar = round.toPar === 0 ? 'even' : round.toPar > 0 ? `+${round.toPar}` : String(round.toPar);
        return [{ label: `Best ${s.sport === 'disc' ? 'disc golf ' : ''}${holes} holes`, value: `${round.strokes} (${toPar})` }];
      }));
      return { rounds: both[0].rounds + both[1].rounds, holes: both[0].holes + both[1].holes, best: best.slice(0, 3) };
    }),
    read('study', async (): Promise<RecapFacts['study']> => {
      const progress = await readProgress(userId);
      xp.study = await readStudyXp(userId);
      return { days: studyDays(progress).filter((d) => within(span, d)).length, tests: progress.attempts.filter((a) => within(span, a.finishedOn)).length };
    }),
    read('skills', async (): Promise<RecapFacts['skills']> => {
      xp.skills = await readSkillsXp(userId);
      return { days: reviewDays(await readSkillsProgress(userId)).filter((d) => within(span, d)).length };
    }),
    // Only which days have an entry; what they say goes no further than this line.
    read('journal', async (): Promise<RecapFacts['journal']> => ({ days: Object.keys(normalizeJournal(await readJson<unknown>(path.join(process.cwd(), '.data', 'journal', `${userId}.json`), { entries: {} })).entries).filter((d) => within(span, d)).length })),
    read('party games', () => partyFacts(userId, span, timeZone)),
  ]);

  const { level, title, xp: total } = levelOf(xp);
  // With a part missing the level would be too low, so it's left out.
  const whole = !failed.some((f) => (['workouts', 'questions', 'habits', 'chores', 'study', 'skills']).includes(f));
  const facts: RecapFacts = {
    workouts, questions, habits, chores, meals, books, coffee, golf, study, skills, journal, party,
    ...(whole ? { level: { level, title, xp: total, from: XP_SOURCES.map((s) => ({ label: s.label, xp: xp[s.key] })) } } : {}),
  };
  return { span, cards: recapCards(facts, span), failed };
}
