// Workouts' share of the site-wide level, worked out from the saved history like
// the other sources. A full session is worth about as much as a good day of study.

import { calcAverage1RM } from './analytics';
import { exerciseKey } from './exercises';

export const WORKOUT_XP = {
  /** Finishing a session of at least MIN_SETS sets. */
  session: 10,
  /** Each set, up to MAX_SETS of them. */
  set: 2,
  /** Beating your best on a lift, up to MAX_RECORDS a session. */
  record: 5,
  /** The most one day can earn. */
  dayCap: 50,
};
export const MIN_SETS = 4;
const MAX_SETS = 15;
const MAX_RECORDS = 2;

type LoggedSet = { weight?: unknown; reps?: unknown };
export type XpWorkout = {
  timestamp?: string;
  logs?: Record<string, LoggedSet[]>;
  liftMeta?: Record<string, { name?: string; exercise?: string; stationType?: string; stationId?: string } | undefined>;
  gymId?: string;
  isDeload?: boolean;
};

const setsOf = (sets: unknown): LoggedSet[] => (Array.isArray(sets) ? sets.filter((s) => Number(s?.reps) > 0) : []);

/** XP for one person's workouts, in any order. Days are counted in UTC: the history doesn't say where you were, and every page has to agree. */
export function workoutXp(history: XpWorkout[]) {
  const best = new Map<string, number>();
  const days = new Map<string, number>();
  const at = (w: XpWorkout) => Date.parse(w.timestamp ?? '');
  for (const w of history.filter((x) => Number.isFinite(at(x))).sort((a, b) => at(a) - at(b))) {
    let sets = 0;
    let records = 0;
    // The same lift done twice in a session can only be one record.
    const lifts = new Map<string, number>();
    for (const [liftId, raw] of Object.entries(w.logs ?? {})) {
      const done = setsOf(raw);
      sets += done.length;
      const meta = w.liftMeta?.[liftId];
      // Machines differ between gyms, so a best only counts against the same one.
      const key = [(meta && exerciseKey(meta)) || liftId, w.gymId ?? '', meta?.stationId ?? ''].join('|');
      const top = Math.max(0, ...done.map((s) => (Number(s.weight) > 0 ? calcAverage1RM(Number(s.weight), Number(s.reps)) : 0)).filter(Number.isFinite));
      lifts.set(key, Math.max(lifts.get(key) ?? 0, top));
    }
    for (const [key, top] of lifts) {
      const before = best.get(key) ?? 0;
      // The first time sets the mark; after that it takes more than 1% to beat it, as in Progress.
      if (before > 0 && top > before * 1.01 && !w.isDeload) records++;
      best.set(key, Math.max(before, top));
    }
    let xp = Math.min(sets, MAX_SETS) * WORKOUT_XP.set;
    // A couple of sets is a start, not a session.
    if (sets >= MIN_SETS) xp += WORKOUT_XP.session + Math.min(records, MAX_RECORDS) * WORKOUT_XP.record;
    const day = new Date(at(w)).toISOString().slice(0, 10);
    days.set(day, Math.min(WORKOUT_XP.dayCap, (days.get(day) ?? 0) + xp));
  }
  return [...days.values()].reduce((sum, xp) => sum + xp, 0);
}
