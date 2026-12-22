// Statistics over the brew log: counts, average ratings by bean, method and grind,
// best recipes, and how ratio, grind, freshness and taste notes line up with the
// ratings. Pure functions of the data, so the page and the AI coach agree.

import {
  brewRatio, daysOffRoast, grindNumber, isHomeBrew, methodInfo, type Bean, type Brew, type CoffeeData, type MethodId,
} from './model';

export type RatedBrew = Brew & { rating: number };
export const isRated = (b: Brew): b is RatedBrew => typeof b.rating === 'number' && b.rating > 0;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

export type Average = { key: string; label: string; count: number; rated: number; avg?: number };

/** Average rating of `brews` grouped by `keyOf`, most brews first. Unrated brews count but don't move the average. */
export function averageBy(brews: Brew[], keyOf: (b: Brew) => string | undefined, labelOf: (key: string) => string = (k) => k): Average[] {
  const groups = new Map<string, Brew[]>();
  for (const b of brews) {
    const key = keyOf(b);
    if (key === undefined || key === '') continue;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const rated = list.filter(isRated);
      return { key, label: labelOf(key), count: list.length, rated: rated.length, ...(rated.length ? { avg: round1(mean(rated.map((b) => b.rating))) } : {}) };
    })
    .sort((a, b) => b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0) || a.label.localeCompare(b.label));
}

/** Monday 00:00 local time of the week `date` is in. */
export function weekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type WeekCount = { week: string; label: string; count: number; avg?: number };

/** Brews per week for the last `weeks` weeks (oldest first), with each week's average rating. */
export function brewsPerWeek(brews: Brew[], now: Date, weeks = 12): WeekCount[] {
  const first = weekStart(now);
  first.setDate(first.getDate() - 7 * (weeks - 1));
  const out: WeekCount[] = [];
  for (let i = 0; i < weeks; i++) {
    const start = new Date(first);
    start.setDate(first.getDate() + 7 * i);
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    const inWeek = brews.filter((b) => { const t = new Date(b.at); return t >= start && t < end; });
    const rated = inWeek.filter(isRated);
    out.push({
      week: localDay(start),
      label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      count: inWeek.length,
      ...(rated.length ? { avg: round1(mean(rated.map((b) => b.rating))) } : {}),
    });
  }
  return out;
}

/** Days in a row, up to today (or yesterday, if today has no brew yet), with at least one brew. */
export function brewStreak(brews: Brew[], now: Date): number {
  const days = new Set(brews.map((b) => localDay(new Date(b.at))));
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(localDay(day))) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (days.has(localDay(day))) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}

/** The best brew of a set: highest rated, ties going to the most recent. */
export function bestBrew(brews: Brew[]): RatedBrew | undefined {
  let best: RatedBrew | undefined;
  for (const b of brews) {
    if (!isRated(b)) continue;
    if (!best || b.rating > best.rating || (b.rating === best.rating && b.at > best.at)) best = b;
  }
  return best;
}

export type BestRecipe = { method: MethodId; beanId?: string; brew: RatedBrew; count: number };

/** The best brew for each bean and method pairing that has a rated brew, best first. */
export function bestRecipes(data: CoffeeData): BestRecipe[] {
  const groups = new Map<string, Brew[]>();
  for (const b of data.brews.filter(isHomeBrew)) {
    const key = `${b.method}|${b.beanId ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  const out: BestRecipe[] = [];
  for (const list of groups.values()) {
    const best = bestBrew(list);
    if (best) out.push({ method: best.method, beanId: best.beanId, brew: best, count: list.length });
  }
  return out.sort((a, b) => b.brew.rating - a.brew.rating || b.brew.at.localeCompare(a.brew.at));
}

export type Point = { x: number; y: number; id: string };

/** Ratio against rating for rated brews. */
export const ratioPoints = (brews: Brew[]): Point[] => brews.filter(isRated).filter(isHomeBrew).map((b) => ({ x: brewRatio(b), y: b.rating, id: b.id }));

/** Grind (its number) against rating for rated brews whose setting has a number. */
export function grindPoints(brews: Brew[]): Point[] {
  const out: Point[] = [];
  for (const b of brews.filter(isRated)) {
    const g = grindNumber(b.grindSetting);
    if (g !== undefined) out.push({ x: g, y: b.rating, id: b.id });
  }
  return out;
}

export const FRESHNESS_BUCKETS = [
  { label: '0–6 days', min: 0, max: 6 },
  { label: '7–13', min: 7, max: 13 },
  { label: '14–20', min: 14, max: 20 },
  { label: '21–34', min: 21, max: 34 },
  { label: '35+', min: 35, max: Infinity },
];

/** Average rating by days off roast, for beans with a roast date. */
export function freshnessRatings(data: CoffeeData, brews: Brew[] = data.brews) {
  const beans = new Map(data.beans.map((b) => [b.id, b]));
  return FRESHNESS_BUCKETS.map((bucket) => {
    const ratings = brews.filter(isRated).flatMap((b) => {
      const days = daysOffRoast(b, b.beanId ? beans.get(b.beanId) : undefined);
      return days !== undefined && days >= bucket.min && days <= bucket.max ? [b.rating] : [];
    });
    return { label: bucket.label, count: ratings.length, ...(ratings.length ? { avg: round1(mean(ratings)) } : {}) };
  });
}

export type TagTrend = { tag: string; count: number; recent: number; avg?: number };

/**
 * How often each taste note comes up: overall, in the last 30 days, and the
 * average rating of the brews it was on. Most used first.
 */
export function tasteTrends(brews: Brew[], now: Date, limit = 16): TagTrend[] {
  const cutoff = now.getTime() - 30 * 86_400_000;
  const map = new Map<string, { count: number; recent: number; ratings: number[] }>();
  for (const b of brews) {
    for (const tag of b.tasteNotes) {
      const t = map.get(tag) ?? { count: 0, recent: 0, ratings: [] };
      t.count++;
      if (Date.parse(b.at) >= cutoff) t.recent++;
      if (isRated(b)) t.ratings.push(b.rating);
      map.set(tag, t);
    }
  }
  return [...map.entries()]
    .map(([tag, t]) => ({ tag, count: t.count, recent: t.recent, ...(t.ratings.length ? { avg: round1(mean(t.ratings)) } : {}) }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

/**
 * Average rating by a binned value (ratio to the nearest 0.5, grind number,
 * temperature to the nearest degree), for spotting where the good brews cluster.
 */
export function ratingByBin(brews: Brew[], valueOf: (b: Brew) => number | undefined, bin: number) {
  const map = new Map<number, number[]>();
  for (const b of brews.filter(isRated)) {
    const v = valueOf(b);
    if (v === undefined) continue;
    const key = Math.round(Math.round(v / bin) * bin * 100) / 100;
    map.set(key, [...(map.get(key) ?? []), b.rating]);
  }
  return [...map.entries()].map(([value, ratings]) => ({ value, count: ratings.length, avg: round1(mean(ratings)) })).sort((a, b) => a.value - b.value);
}

export type Overview = {
  total: number;
  rated: number;
  avg?: number;
  thisWeek: number;
  streak: number;
  unrated: number;
  favouriteBean?: { bean: Bean; avg: number; count: number };
  favouriteMethod?: { method: MethodId; count: number };
  coffeeGrams: number;
};

/** The headline numbers. */
export function overview(data: CoffeeData, now: Date): Overview {
  const brews = data.brews;
  const rated = brews.filter(isRated);
  const start = weekStart(now).getTime();
  const byBean = averageBy(brews, (b) => b.beanId).filter((a) => a.avg !== undefined && a.rated >= 2);
  const fav = byBean.sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count)[0];
  const favBean = fav && data.beans.find((b) => b.id === fav.key);
  const byMethod = averageBy(brews, (b) => b.method)[0];
  return {
    total: brews.length,
    rated: rated.length,
    ...(rated.length ? { avg: round1(mean(rated.map((b) => b.rating))) } : {}),
    thisWeek: brews.filter((b) => Date.parse(b.at) >= start).length,
    streak: brewStreak(brews, now),
    unrated: brews.filter((b) => !isRated(b)).length,
    ...(favBean && fav.avg !== undefined ? { favouriteBean: { bean: favBean, avg: fav.avg, count: fav.count } } : {}),
    ...(byMethod ? { favouriteMethod: { method: byMethod.key as MethodId, count: byMethod.count } } : {}),
    coffeeGrams: Math.round(brews.reduce((s, b) => s + b.dose, 0)),
  };
}

/** The brews of one bean with one method (either may be left open), newest first. */
export function brewsFor(data: CoffeeData, opts: { method?: MethodId; beanId?: string }): Brew[] {
  return data.brews.filter((b) => (!opts.method || b.method === opts.method) && (!opts.beanId || b.beanId === opts.beanId));
}

/** The method label, for tables. */
export const methodLabel = (id: string) => methodInfo(id).label;

// ---- Pours ----------------------------------------------------------------------

export type PourStep = {
  /** "Bloom", "Pour 1"… */
  label: string;
  /** How many brews had this step. */
  count: number;
  /** Average time from the start when it ended, seconds. */
  endsAt: number;
  /** Average length of the step itself, seconds. */
  takes: number;
  /** Average scale weight after it, grams (when typed). */
  grams?: number;
  /** Average end time in the brews rated 4 or more, when there are any. */
  bestEndsAt?: number;
  /** When the timer knew when pours began (VjgW5586, eiCaroqK): the average start, time spent pouring, and rest before it. */
  startsAt?: number;
  pouring?: number;
  rest?: number;
};

/**
 * The timer's pour marks for one method, step by step: when each pour ended on average, how
 * long it took, the weight it went to, and the same timing in the best-rated brews. Once some
 * brews know when a step's pour began, its times come from those, so start and stop agree.
 */
export function pourSteps(brews: Brew[], method: MethodId): { brews: number; steps: PourStep[] } {
  const logged = brews.filter((b) => b.method === method && b.pourLog?.length);
  const bloom = methodInfo(method).fields.includes('bloom');
  const longest = Math.max(0, ...logged.map((b) => b.pourLog!.length));
  const steps: PourStep[] = [];
  for (let i = 0; i < longest; i++) {
    const at = logged.filter((b) => b.pourLog!.length > i);
    // A first mark is the bloom only when the brew went on to pour after it.
    const isBloom = bloom && i === 0 && at.some((b) => b.pourLog!.length > 1);
    const started = at.filter((b) => b.pourLog![i].start !== undefined);
    const timed = started.length ? started : at;
    const before = (b: Brew) => (i ? b.pourLog![i - 1].t : 0);
    const ends = timed.map((b) => b.pourLog![i].t);
    const lengths = timed.map((b) => b.pourLog![i].t - before(b));
    const grams = at.map((b) => b.pourLog![i].g).filter((g): g is number => g !== undefined);
    const best = timed.filter((b) => (b.rating ?? 0) >= 4).map((b) => b.pourLog![i].t);
    const startsAt = started.map((b) => b.pourLog![i].start!);
    const pouring = started.map((b) => b.pourLog![i].t - b.pourLog![i].start!);
    const rest = i ? started.map((b) => Math.max(0, b.pourLog![i].start! - before(b))) : [];
    steps.push({
      label: isBloom ? 'Bloom' : `Pour ${bloom && longest > 1 ? i : i + 1}`,
      count: at.length,
      endsAt: Math.round(mean(ends)),
      takes: Math.round(mean(lengths)),
      ...(grams.length ? { grams: Math.round(mean(grams)) } : {}),
      ...(best.length ? { bestEndsAt: Math.round(mean(best)) } : {}),
      ...(started.length ? { startsAt: Math.round(mean(startsAt)), pouring: Math.round(mean(pouring)) } : {}),
      ...(rest.length ? { rest: Math.round(mean(rest)) } : {}),
    });
  }
  return { brews: logged.length, steps };
}
