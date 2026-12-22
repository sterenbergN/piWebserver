// Reads one account's data for the agenda. It never makes a household or moves a kitchen
// (as opening those pages does), since it runs in the background with nobody there.

import path from 'path';
import { choresFile, findHousehold } from '@/lib/chores/households';
import { emptyChoresData, normalizeChoresData } from '@/lib/chores/chores';
import { readUserDaily } from '@/lib/daily/store';
import { listRoundSummaries } from '@/lib/golf/store';
import { isDateKey, type DateKey } from '@/lib/habits/dates';
import { emptyHabitsData, isActive, normalizeHabitsData, type HabitLink } from '@/lib/habits/habits';
import { readJson } from '@/lib/json-store';
import { normalizeKitchen } from '@/lib/recipes/kitchen';
import { householdKitchenFile, personalKitchenFile } from '@/lib/recipes/kitchen-store';
import { DEFAULT_RECIPES } from '@/lib/recipes/recipes';
import { readSkillsProgress } from '@/lib/skills/store';
import { reviewDays } from '@/lib/skills/xp';
import { readPlan, readProgress } from '@/lib/study/store';
import { studyDays } from '@/lib/study/study';
import { loadWishlist } from '@/lib/wishlist/store';
import { loadUserHistory } from '@/lib/workout/history';
import { loadUsersData } from '@/lib/workout/users';
import { AGENDA_KINDS, buildAgenda, type AgendaItem, type AgendaKind, type AgendaRange, type AgendaSources } from './agenda';
import { localMoment } from './zone';

const isId = (id: string) => /^[\w-]{1,64}$/.test(id);
const userFile = (folder: string, userId: string) => path.join(process.cwd(), '.data', folder, `${userId}.json`);

async function loadChores(userId: string, today: DateKey): Promise<AgendaSources['chores']> {
  const household = await findHousehold(userId);
  if (!household) return undefined;
  const data = normalizeChoresData(await readJson(choresFile(household.id), emptyChoresData()), today);
  const users = (await loadUsersData()).users.filter((u) => household.members.includes(u.id));
  return { data, names: Object.fromEntries(users.map((u) => [u.id, String(u.username || 'Someone')])) };
}

async function loadMeals(userId: string, today: DateKey): Promise<AgendaSources['meals']> {
  const household = await findHousehold(userId);
  // A kitchen from before they were shared stays in the personal file until it's next opened.
  const stored = (household ? await readJson<unknown>(householdKitchenFile(household.id), null) : null) ?? await readJson<unknown>(personalKitchenFile(userId), null);
  if (!stored) return undefined;
  const book = await readJson<{ recipes?: { id?: unknown; title?: unknown }[] }>(path.join(process.cwd(), '.data', 'recipes', 'recipes.json'), { recipes: DEFAULT_RECIPES });
  const titles = new Map((Array.isArray(book.recipes) ? book.recipes : []).filter((r) => typeof r?.id === 'string' && typeof r.title === 'string').map((r) => [r.id as string, r.title as string]));
  return { kitchen: normalizeKitchen(stored, today), titles };
}

/** Days a habit's other half was done, for ticks from before the server made them as things happen (lib/habits/sync.ts). */
async function linkedDays(link: HabitLink, userId: string, timeZone: string): Promise<Set<DateKey>> {
  switch (link) {
    case 'workout':
      return new Set((await loadUserHistory(userId)).map((w) => Date.parse(w.timestamp)).filter(Number.isFinite).map((at) => localMoment(at, timeZone).day));
    case 'daily-question':
      return new Set((await readUserDaily(userId)).attempts.filter((a) => a.meta?.core && a.answeredOn === a.date).map((a) => a.date));
    case 'journal': // Only which days have an entry; nothing written there goes any further.
      return new Set(Object.keys((await readJson<{ entries?: Record<string, unknown> }>(userFile('journal', userId), {})).entries ?? {}).filter(isDateKey));
    case 'study':
      return new Set([...studyDays(await readProgress(userId)), ...Object.keys((await readPlan(userId)).eatenOn)]);
    case 'skills':
      return new Set(reviewDays(await readSkillsProgress(userId)));
    default: // golf, reading, food, coffee: newer than ticking on the server, so the habit itself always says.
      return new Set();
  }
}

async function loadHabits(userId: string, today: DateKey, timeZone: string): Promise<AgendaSources['habits']> {
  const data = normalizeHabitsData(await readJson(userFile('habits', userId), emptyHabitsData()), today);
  const linked: NonNullable<NonNullable<AgendaSources['habits']>['linked']> = {};
  for (const link of new Set(data.habits.filter(isActive).flatMap((h) => h.link ?? []))) {
    // A link that can't be read costs its own tick, not every habit.
    linked[link] = await linkedDays(link, userId, timeZone).catch(() => new Set<DateKey>());
  }
  return { data, linked };
}

export type AgendaRequest = Omit<AgendaRange, 'userId'> & { /** Only these kinds; everything when left out. */ kinds?: readonly AgendaKind[] };
export type Agenda = { items: AgendaItem[]; /** Kinds whose data couldn't be read just now, so an empty list isn't taken for "nothing on". */ failed: AgendaKind[] };

/**
 * One account's agenda. The caller has already checked who's asking. A file that can't
 * be read costs only its own kinds.
 */
export async function loadAgenda(userId: string, { kinds = AGENDA_KINDS, ...range }: AgendaRequest): Promise<Agenda> {
  if (!isId(userId)) throw new Error('Invalid account');
  const { today, timeZone } = range;
  const sources: AgendaSources = {};
  const failed: AgendaKind[] = [];
  const read = async <K extends keyof AgendaSources>(name: K, makes: AgendaKind[], load: () => Promise<AgendaSources[K]>) => {
    if (!makes.some((k) => kinds.includes(k))) return;
    try {
      sources[name] = await load();
    } catch (error) {
      console.error(`Agenda: couldn't read ${name}:`, error instanceof Error ? error.message : 'unknown error');
      failed.push(...makes.filter((k) => kinds.includes(k)));
    }
  };
  await Promise.all([
    read('chores', ['chore'], () => loadChores(userId, today)),
    read('meals', ['meal'], () => loadMeals(userId, today)),
    read('study', ['exam', 'deadline', 'study'], () => readPlan(userId)),
    read('habits', ['habit'], () => loadHabits(userId, today, timeZone)),
    read('wishlist', ['wishlist'], () => loadWishlist(userId)),
    read('workouts', ['workout'], async () => (await loadUserHistory(userId)).map((w) => ({ id: String(w.id), at: String(w.timestamp), name: String(w.type?.name || w.name || 'Workout') }))),
    read('golf', ['golf'], () => listRoundSummaries(userId)),
  ]);
  return { items: buildAgenda(sources, { ...range, userId }).filter((i) => kinds.includes(i.kind)), failed };
}
