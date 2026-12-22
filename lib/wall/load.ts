import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { loadAgenda } from '@/lib/agenda/load';
import { localMoment } from '@/lib/agenda/zone';
import { choresOf } from '@/lib/chores/read';
import type { Household } from '@/lib/chores/households';
import type { GardenArea } from '@/lib/garden/garden';
import { loadHouseholdAreas } from '@/lib/garden/load';
import { addDays, type DateKey } from '@/lib/habits/dates';
import { readJson } from '@/lib/json-store';
import { currentWeek, groceriesLeft, normalizeKitchen } from '@/lib/recipes/kitchen';
import { householdKitchenFile } from '@/lib/recipes/kitchen-store';
import { normalizeRecipesData, type RecipesData } from '@/lib/recipes/recipes';
import { loadUsersData } from '@/lib/workout/users';
import { WALL_KINDS, wallDays, wallGarden, type WallData } from './wall';

type Home = Pick<Household, 'id' | 'members'>;

/** How warm and how busy the Pi is. Null where the machine doesn't say (a PC). */
async function readPi(): Promise<WallData['pi']> {
  const temp = Number(await fs.readFile('/sys/class/thermal/thermal_zone0/temp', 'utf8').catch(() => ''));
  // The load average needs no reading before it, so this doesn't disturb the numbers on Pi stats.
  const load = process.platform === 'win32' ? null : Math.min(100, Math.round((os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100));
  return { temp: temp > 0 ? Math.round(temp / 1000) : null, load };
}

async function leftToBuy(home: Home, today: DateKey) {
  const [kitchen, book] = await Promise.all([
    readJson<unknown>(householdKitchenFile(home.id), null),
    readJson<RecipesData | null>(path.join(process.cwd(), '.data', 'recipes', 'recipes.json'), null),
  ]);
  const recipes = normalizeRecipesData(book).recipes.filter((r) => !r.private || (!!r.ownerId && home.members.includes(r.ownerId)));
  return groceriesLeft(recipes, normalizeKitchen(kitchen, today), currentWeek(today), today);
}

// The garden reads everyone's whole history and hardly changes: every ten minutes is plenty.
const GARDEN_MS = 10 * 60_000;
const gardens = new Map<string, { at: number; members: string; today: DateKey; areas: GardenArea[] }>();

async function gardenFor(home: Home, when: { today: DateKey; timeZone: string }, now: number) {
  const kept = gardens.get(home.id);
  const members = home.members.join();
  if (kept && now - kept.at < GARDEN_MS && kept.today === when.today && kept.members === members) return kept.areas;
  const areas = wallGarden((await loadHouseholdAreas(home, when)).areas);
  gardens.set(home.id, { at: now, members, today: when.today, areas });
  return areas;
}

const buildId = () => fs.readFile(path.join(process.cwd(), 'build-info.json'), 'utf-8').then((t) => String(JSON.parse(t).id ?? 'dev')).catch(() => 'dev');

/** Everything on one household's wall. The caller has already checked the link. */
export async function loadWall(home: Home, timeZone: string, now = Date.now()): Promise<WallData> {
  const today = localMoment(now, timeZone).day;
  const [agenda, chores, users, groceries, garden, pi, build] = await Promise.all([
    loadAgenda(home.members[0], { from: today, to: addDays(today, 6), today, timeZone, kinds: WALL_KINDS, household: true, overdue: true }),
    choresOf(home.id, today).catch(() => null),
    loadUsersData().catch(() => ({ users: [] })),
    leftToBuy(home, today).catch(() => null),
    gardenFor(home, { today, timeZone }, now).catch(() => []),
    readPi(),
    buildId(),
  ]);
  const names = Object.fromEntries(users.users.filter((u) => home.members.includes(u.id)).map((u) => [u.id, String(u.username || 'Someone')]));
  return {
    day: today, timeZone, at: now, ...wallDays(agenda.items, chores ?? { chores: [], log: [] }, names, today),
    groceries, garden, pi, build,
    missing: [...(agenda.failed.includes('chore') || !chores ? ['chores' as const] : []), ...(agenda.failed.includes('meal') ? ['meals' as const] : [])],
  };
}
