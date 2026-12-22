// Reads what an account (and its household, as sums) has done, for the garden. Read only
// apart from the diary of cooked meals. The caller has already checked who's asking.

import path from 'path';
import { localMoment } from '@/lib/agenda/zone';
import { findHousehold, type Household } from '@/lib/chores/households';
import { choresOf } from '@/lib/chores/read';
import { readUserDaily } from '@/lib/daily/store';
import { type DateKey } from '@/lib/habits/dates';
import { emptyHabitsData, isActive, isDone, normalizeHabitsData, type HabitsData } from '@/lib/habits/habits';
import { freezeState, plantState } from '@/lib/habits/stats';
import { readJson } from '@/lib/json-store';
import { readReadingDays } from '@/lib/reader/store';
import { loadCooked } from '@/lib/recipes/cooked-store';
import { readSkillsProgress } from '@/lib/skills/store';
import { reviewDays } from '@/lib/skills/xp';
import { readPlan, readProgress } from '@/lib/study/store';
import { studyDays } from '@/lib/study/study';
import { loadUserHistory } from '@/lib/workout/history';
import { addCounts, countDays, GARDEN_KINDS, growAreas, type GardenCounts, type GardenKind, type GardenPlant, type GardenView } from './garden';

const isId = (id: string) => /^[\w-]{1,64}$/.test(id);

export async function readHabits(userId: string, today: DateKey): Promise<HabitsData> {
  if (!isId(userId)) throw new Error('Invalid account');
  return normalizeHabitsData(await readJson(path.join(process.cwd(), '.data', 'habits', `${userId}.json`), emptyHabitsData()), today);
}

/** Every day a habit was done, once for each habit. */
export function habitDays({ habits, log }: HabitsData): DateKey[] {
  return Object.entries(log).flatMap(([day, values]) => habits.filter((h) => isDone(h, values[h.id])).map(() => day));
}

export function plantsOf(data: HabitsData, today: DateKey): GardenPlant[] {
  const { frozen } = freezeState(data, today);
  return data.habits.filter(isActive).map((habit) => {
    const { stage, stageName, mood, wateredToday, total, toNext } = plantState(habit, data.log, today, frozen);
    return { id: habit.id, name: habit.name, emoji: habit.emoji, color: habit.color, stage, stageName, mood, watered: wateredToday, total, toNext };
  });
}

/** What's a person's own. Chores and meals are the household's, so they're counted once for all of it. */
const OWN: { [K in GardenKind]?: (userId: string, today: DateKey, timeZone: string) => Promise<Iterable<DateKey>> } = {
  habits: async (userId, today) => habitDays(await readHabits(userId, today)),
  study: async (userId) => new Set([...studyDays(await readProgress(userId)), ...Object.keys((await readPlan(userId)).eatenOn)]),
  skills: async (userId) => reviewDays(await readSkillsProgress(userId)),
  workouts: async (userId, _today, timeZone) => (await loadUserHistory(userId)).map((w) => Date.parse(w.timestamp)).filter(Number.isFinite).map((at) => localMoment(at, timeZone).day),
  reading: (userId) => readReadingDays(userId),
  // Opening the solution without an answer isn't answering, as in Question stats.
  questions: async (userId) => (await readUserDaily(userId)).attempts.filter((a) => a.responses !== null).map((a) => a.answeredOn),
};

type Read = { counts: GardenCounts; failed: GardenKind[] };

async function readAll(sources: [GardenKind, () => Promise<Iterable<DateKey>>][]): Promise<Read> {
  const counts: GardenCounts = {};
  const failed: GardenKind[] = [];
  await Promise.all(sources.map(async ([kind, load]) => {
    try {
      counts[kind] = countDays(await load());
    } catch (error) {
      console.error(`Garden: couldn't read ${kind}:`, error instanceof Error ? error.message : 'unknown error');
      failed.push(kind);
    }
  }));
  return { counts, failed };
}

const readOwn = (userId: string, today: DateKey, timeZone: string) =>
  readAll((Object.keys(OWN) as GardenKind[]).map((kind) => [kind, () => OWN[kind]!(userId, today, timeZone)]));

const choreDays = async (household: Pick<Household, 'id'>, today: DateKey, by?: string) =>
  (await choresOf(household.id, today)).log.filter((e) => !e.skipped && (!by || e.by === by)).map((e) => e.date);

const readShared = (household: Pick<Household, 'id'> | null, userId: string, today: DateKey) => readAll([
  ...(household ? [['chores', () => choreDays(household, today)] as [GardenKind, () => Promise<DateKey[]>]] : []),
  ['meals', async () => (await loadCooked({ householdId: household?.id ?? null, userId }, today)).map((m) => m.on)],
]);

/** The household's garden: only totals per kind come out of it. */
export async function loadHouseholdAreas(household: Pick<Household, 'id' | 'members'>, { today, timeZone }: { today: DateKey; timeZone: string }) {
  const read = await Promise.all([...household.members.filter(isId).map((id) => readOwn(id, today, timeZone)), readShared(household, household.members[0] ?? '', today)]);
  const failed = GARDEN_KINDS.filter((kind) => read.some((r) => r.failed.includes(kind)));
  // A sum with someone missing would look like the garden had shrunk.
  return { areas: growAreas(addCounts(read.map((r) => r.counts)), today).filter((a) => !failed.includes(a.kind)), failed };
}

/** One account's garden, and the one it shares. Whose habits are drawn one by one is decided here: only `userId`'s. */
export async function loadGarden(userId: string, when: { today: DateKey; timeZone: string }): Promise<GardenView> {
  if (!isId(userId)) throw new Error('Invalid account');
  const { today, timeZone } = when;
  const household = await findHousehold(userId);
  const shares = household && household.members.length > 1;
  const [own, shared, myChores, plants, together] = await Promise.all([
    readOwn(userId, today, timeZone),
    readShared(household, userId, today),
    household ? readAll([['chores', () => choreDays(household, today, userId)]]) : { counts: { chores: { total: 0, last: null } } as GardenCounts, failed: [] as GardenKind[] },
    readHabits(userId, today).then((data) => plantsOf(data, today), () => []),
    shares ? loadHouseholdAreas(household, when) : null,
  ]);
  const counts = { ...shared.counts, ...own.counts, ...myChores.counts };
  // In their own garden each habit is its own plant, so there's no border for them all.
  return {
    plants,
    areas: growAreas(counts, today, GARDEN_KINDS.filter((k) => k !== 'habits')),
    household: together && { members: household!.members.length, areas: together.areas },
    failed: GARDEN_KINDS.filter((k) => [own, shared, myChores].some((r) => r.failed.includes(k)) || together?.failed.includes(k)),
  };
}
