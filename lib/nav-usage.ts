// How often each place is opened, on this device only: what "Your usual" in the
// Explore panel is made from. Never sent anywhere. Each visit counts for half as
// much every two weeks, so last month's habit makes way for this month's.

export type NavUsage = Record<string, { score: number; at: number }>;

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
/** Re-opening the same page within this is the same visit (reloads, back and forth). */
const SAME_VISIT_MS = 30 * 60 * 1000;
const MAX_PLACES = 40;
/** A place is part of the usual once it's worth about three recent visits. */
const MIN_SCORE = 2;
/** Fewer usual places than this isn't a pattern yet, so nothing is shown. */
const MIN_PLACES = 3;

const scoreNow = (entry: { score: number; at: number }, now: number) => entry.score * 0.5 ** (Math.max(0, now - entry.at) / HALF_LIFE_MS);

/** Whatever was stored, as valid counts. */
export function readUsage(raw: string | null): NavUsage {
  try {
    const stored = JSON.parse(raw || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(Object.entries(stored as Record<string, unknown>).flatMap(([href, value]) => {
      const { score, at } = (value ?? {}) as { score?: unknown; at?: unknown };
      return href.startsWith('/') && Number.isFinite(score) && Number.isFinite(at) && (score as number) > 0 ? [[href, { score: score as number, at: at as number }]] : [];
    }));
  } catch {
    return {};
  }
}

/** Count a visit. The same object comes back when it's still the same visit. */
export function countVisit(usage: NavUsage, href: string, now: number): NavUsage {
  const before = usage[href];
  const latest = Object.entries(usage).reduce<string | null>((last, [h, e]) => (last === null || e.at > usage[last].at ? h : last), null);
  if (before && latest === href && now - before.at < SAME_VISIT_MS) return usage;
  const next = { ...usage, [href]: { score: Math.round(((before ? scoreNow(before, now) : 0) + 1) * 1000) / 1000, at: now } };
  const kept = Object.entries(next).sort(([a, x], [b, y]) => Number(b === href) - Number(a === href) || scoreNow(y, now) - scoreNow(x, now)).slice(0, MAX_PLACES);
  return Object.fromEntries(kept);
}

/** The places opened most, best first; empty until there's enough to go on. */
export function usualPlaces(usage: NavUsage, now: number, allowed: (href: string) => boolean, limit = 6): string[] {
  const usual = Object.entries(usage)
    .filter(([href]) => allowed(href))
    .map(([href, entry]) => ({ href, score: scoreNow(entry, now) }))
    .filter((p) => p.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.href.localeCompare(b.href));
  return usual.length < MIN_PLACES ? [] : usual.slice(0, limit).map((p) => p.href);
}
