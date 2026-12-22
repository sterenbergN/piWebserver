// One garden for the whole site. Each part of it is grown from real records: the more
// that's been done, the bigger it gets, and it never shrinks. A part nobody has touched
// for a while only rests. What's in season follows the real date.
//
// Pure: load.ts reads the records.

import { addDays, type DateKey } from '@/lib/habits/dates';

export const GARDEN_KINDS = ['habits', 'chores', 'study', 'skills', 'workouts', 'reading', 'meals', 'questions'] as const;
export type GardenKind = (typeof GARDEN_KINDS)[number];

/** One habit's own plant, as on Habits. Only ever its owner's. */
export type GardenPlant = { id: string; name: string; emoji: string; color: number; stage: number; stageName: string; mood: 'thriving' | 'okay' | 'wilting'; watered: boolean; total: number; toNext: number };
export type GardenArea = { kind: GardenKind; total: number; stage: number; /** Total needed for the next stage; null when it's as big as it gets. */ nextAt: number | null; stageAt: number; resting: boolean };
export type GardenView = {
  plants: GardenPlant[];
  areas: GardenArea[];
  /** Everyone's together, as totals per kind and nothing else. Null when they live alone. */
  household: { members: number; areas: GardenArea[] } | null;
  /** Kinds that couldn't be read just now, so a gap isn't taken for nothing done. */
  failed: GardenKind[];
};

type About = {
  icon: string;
  /** What it is in the garden. */
  name: string;
  /** What it counts: "12 chores done". */
  one: string;
  many: string;
  /** What makes it grow. */
  grows: string;
  href: string;
  open: string;
  /** How much it takes to reach each of the seven stages. */
  at: readonly number[];
};

export const GARDEN_ABOUT: Record<GardenKind, About> = {
  habits: { icon: '🌷', name: 'Flower border', one: 'habit check-in', many: 'habit check-ins', grows: 'Check off a habit', href: '/habits', open: 'Open Habits', at: [0, 1, 25, 100, 250, 600, 1200] },
  chores: { icon: '🥕', name: 'Vegetable patch', one: 'chore done', many: 'chores done', grows: 'Do a chore', href: '/chores', open: 'Open Chores', at: [0, 1, 8, 25, 60, 130, 260] },
  study: { icon: '🌳', name: 'Study tree', one: 'day of study', many: 'days of study', grows: 'Finish a practice test, answer reviews or eat a pancake', href: '/study', open: 'Open Study', at: [0, 1, 5, 15, 35, 80, 150] },
  skills: { icon: '🍁', name: 'Skills tree', one: 'day of practice', many: 'days of practice', grows: 'Answer three or more Skills questions in a day', href: '/skills', open: 'Open Skills', at: [0, 1, 5, 15, 35, 80, 150] },
  workouts: { icon: '🪨', name: 'Rock garden', one: 'workout', many: 'workouts', grows: 'Finish a workout', href: '/workout', open: 'Open Workout', at: [0, 1, 5, 15, 35, 80, 150] },
  reading: { icon: '🌼', name: 'Reading meadow', one: 'day of reading', many: 'days of reading', grows: 'Read a few pages, or listen to a book', href: '/reader', open: 'Open the Reader', at: [0, 1, 5, 15, 35, 80, 150] },
  meals: { icon: '🌿', name: 'Herb bed', one: 'meal cooked', many: 'meals cooked', grows: 'Cook a meal and tick it off', href: '/recipes?view=week', open: 'Open the meal plan', at: [0, 1, 5, 15, 40, 90, 180] },
  questions: { icon: '🪷', name: 'Pond', one: 'question answered', many: 'questions answered', grows: 'Answer the question of the day', href: '/daily', open: 'Open Questions', at: [0, 1, 5, 20, 50, 120, 250] },
};

/** How long a part keeps looking lively after the last thing that fed it. */
export const LIVELY_DAYS = 14;

/** What the records say about one kind: how much ever, and the last day of it. */
export type GardenCount = { total: number; last: DateKey | null };
export type GardenCounts = Partial<Record<GardenKind, GardenCount>>;

export function growArea(kind: GardenKind, { total, last }: GardenCount, today: DateKey): GardenArea {
  const { at } = GARDEN_ABOUT[kind];
  const stage = at.reduce((s, needed, i) => (total >= needed ? i : s), 0);
  return { kind, total, stage, stageAt: at[stage], nextAt: at[stage + 1] ?? null, resting: total > 0 && (last === null || last < addDays(today, 1 - LIVELY_DAYS)) };
}

export const growAreas = (counts: GardenCounts, today: DateKey, kinds: readonly GardenKind[] = GARDEN_KINDS) =>
  kinds.flatMap((kind) => (counts[kind] ? [growArea(kind, counts[kind], today)] : []));

const later = (a: DateKey | null, b: DateKey | null) => (a === null || (b !== null && b > a) ? b : a);

/** Several people's counts as one. Only sums come out, so nothing says who did what. */
export function addCounts(all: GardenCounts[]): GardenCounts {
  const sum: GardenCounts = {};
  for (const counts of all) for (const kind of GARDEN_KINDS) {
    const more = counts[kind];
    if (more) sum[kind] = { total: (sum[kind]?.total ?? 0) + more.total, last: later(sum[kind]?.last ?? null, more.last) };
  }
  return sum;
}

export function countDays(days: Iterable<DateKey>): GardenCount {
  let total = 0;
  let last: DateKey | null = null;
  for (const day of days) { total++; last = later(last, day); }
  return { total, last };
}

export const countText = (kind: GardenKind, n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? GARDEN_ABOUT[kind].one : GARDEN_ABOUT[kind].many}`;

/** What a part of the garden is and what would make it grow, in a sentence or two. */
export function areaWords({ kind, total, nextAt, resting }: GardenArea): { is: string; grows: string } {
  const { grows, name } = GARDEN_ABOUT[kind];
  if (!total) return { is: 'Bare soil for now.', grows: `${grows} and something comes up.` };
  return {
    is: `Grown from ${countText(kind, total)}.${resting ? ` The ${name.toLowerCase()} is resting: it keeps everything it has grown.` : ''}`,
    grows: nextAt === null ? 'It’s as big as it gets.' : `${grows}. ${(nextAt - total).toLocaleString('en-US')} more and it’s bigger.`,
  };
}

// ── Seasons and the light ──────────────────────────────────────────────────────

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

/** The northern hemisphere's, by whole months. */
export const seasonOf = (day: DateKey): Season => (['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'] as const)[Number(day.slice(5, 7)) - 1];

export type Sky = 'night' | 'dawn' | 'day' | 'dusk';
/** About when it's light, in minutes past midnight: sunrise and sunset. */
const LIGHT: Record<Season, [number, number]> = { winter: [450, 1005], spring: [390, 1185], summer: [345, 1240], autumn: [420, 1100] };

export function skyAt(minutes: number, season: Season): Sky {
  const [rise, set] = LIGHT[season];
  if (minutes < rise - 40 || minutes >= set + 45) return 'night';
  if (minutes < rise + 50) return 'dawn';
  return minutes >= set - 50 ? 'dusk' : 'day';
}

export const SEASON_WORDS: Record<Season, string> = { winter: 'Winter. There’s snow on everything.', spring: 'Spring. The trees are in blossom.', summer: 'Summer. Everything’s in leaf.', autumn: 'Autumn. The leaves are turning.' };
