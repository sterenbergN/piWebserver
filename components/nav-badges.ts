import { readDeviceChores } from '@/components/chores/useChores';
import { readPiStats } from '@/components/home/pi-stats';
import { loadHabitCount, loadQuestion, loadWorkout } from '@/components/today/cards';
import { sharedJson, summaryPart } from '@/components/today/first-load';
import { normalizeChoresData, type ChoresData } from '@/lib/chores/chores';
import { localToday } from '@/lib/habits/dates';
import { readLocalKitchen } from '@/lib/recipes/grocery-client';
import { normalizeKitchen } from '@/lib/recipes/kitchen';
import { normalizeQuickNotes, openNotes } from '@/lib/quick-notes/quick-notes';
import { choresDue as countChoresDue } from '@/lib/today-cards';
import { kitchenNow as tonightAndList } from '@/lib/today-kitchen';
import { readTodayHidden } from '@/lib/today-prefs';
import { formatRelativeDay } from '@/lib/workout/session-insights';

// What's waiting on each page, and what's going on in each room, for the rooms.
// Each is on its own, so one failing just leaves its place without a label.

export type NavBadges = Record<string, string>;

const json = (url: string) => sharedJson<any>(url);

const WHO = 'rooms';

async function habitsLeft() {
  const { due, done } = await loadHabitCount(WHO);
  return due - done;
}

async function choresDue(today: string) {
  const part = await summaryPart('choresDue', WHO);
  if (part) return part.count;
  const body = await json(`/api/chores?today=${today}`);
  const data: ChoresData = body?.success ? normalizeChoresData(body.data, today) : readDeviceChores(today);
  return countChoresDue(data, body?.household?.me ?? null, today);
}

async function questionOpen(today: string) {
  const [question, hidden] = await Promise.all([
    loadQuestion(today, WHO),
    summaryPart('hidden', WHO).then(async (part) => part?.cards ?? readTodayHidden((await json('/api/today'))?.hidden)),
  ]);
  return !!question && !hidden.includes('question') && !question.status;
}

async function journalOpen(today: string) {
  const part = await summaryPart('journal', WHO);
  if (part) return !part.written;
  const body = await json(`/api/journal?date=${today}`);
  return Boolean(body?.success && !body.entry);
}

async function kitchenNow(today: string) {
  const part = await summaryPart('kitchenNow', WHO);
  if (part) return part;
  const [recipes, synced] = await Promise.all([json('/api/recipes'), json('/api/recipes/kitchen')]);
  if (!Array.isArray(recipes?.recipes)) return { left: 0, tonight: '' };
  return tonightAndList(recipes.recipes, synced?.kitchen ? normalizeKitchen(synced.kitchen) : readLocalKitchen(), today);
}

async function quickNotesOpen() {
  const part = await summaryPart('jots', WHO);
  if (part) return part.open;
  const body = await json('/api/quick-notes');
  return body?.success ? openNotes(normalizeQuickNotes(body.data)).length : 0;
}

async function lastLift() {
  const last = (await loadWorkout(WHO))?.last;
  return last?.at ? formatRelativeDay(last.at) : '';
}

async function piTemperature() {
  const temp = (await readPiStats())?.temp;
  return typeof temp === 'string' && temp !== 'N/A' && temp !== 'Unknown' ? temp : '';
}

/** Counts by page, and a line on what's going on in each room right now. */
export type NavInfo = { badges: NavBadges; status: Record<string, string> };

let cache: { at: number; info: Promise<NavInfo> } | null = null;

export function loadNavInfo(): Promise<NavInfo> {
  if (cache && Date.now() - cache.at < 60_000) return cache.info;
  const today = localToday();
  const count = (n: number) => (n > 0 ? String(n) : '');
  const info = (async (): Promise<NavInfo> => {
    const [habits, chores, question, journal, kitchen, lifted, temp, jots] = await Promise.all([
      habitsLeft().catch(() => 0), choresDue(today).catch(() => 0), questionOpen(today).catch(() => false),
      journalOpen(today).catch(() => false), kitchenNow(today).catch(() => ({ left: 0, tonight: '' })), lastLift().catch(() => ''), piTemperature().catch(() => ''),
      quickNotesOpen().catch(() => 0),
    ]);
    const toDo = habits + chores + (question ? 1 : 0) + (journal ? 1 : 0);
    return {
      badges: {
        '/habits': count(habits), '/chores': count(chores), '/daily': question ? 'New' : '',
        '/journal': journal ? 'Write' : '', '/recipes?view=list': count(kitchen.left),
        '/quick-notes': count(jots),
      },
      status: {
        day: toDo ? `${toDo} thing${toDo === 1 ? '' : 's'} to do today` : '',
        kitchen: kitchen.tonight ? `🍽️ Tonight: ${kitchen.tonight}` : kitchen.left ? `🛒 ${kitchen.left} to buy` : '',
        gym: lifted ? `Last lift: ${lifted}` : '',
        workshop: temp ? `🟢 The Pi is up, at ${temp}` : '',
      },
    };
  })();
  cache = { at: Date.now(), info };
  return info;
}
