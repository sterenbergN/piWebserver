// Reads one account's open things for /open. The route has checked who's asking. A list that
// can't be read is named in `failed` and costs only itself. The journal's follow-ups are read
// here, for their owner alone; they aren't in the agenda, the calendar or notifications.

import { loadAgenda } from '@/lib/agenda/load';
import { readChores } from '@/lib/chores/store';
import { addDays, type DateKey } from '@/lib/habits/dates';
import { readHabits } from '@/lib/habits/store';
import { openFollowUps } from '@/lib/journal/journal';
import { readJournal } from '@/lib/journal/store';
import { openNotes } from '@/lib/quick-notes/quick-notes';
import { readQuickNotes } from '@/lib/quick-notes/store';
import { readVisibleRecipes } from '@/lib/recipes/book';
import { emptyKitchen, mealsToday } from '@/lib/recipes/kitchen';
import { readKitchen } from '@/lib/recipes/kitchen-read';
import { readPlan } from '@/lib/study/store';
import { readRepeats } from '@/lib/worklog/kept';
import { sameWords } from '@/lib/worklog/parse';
import { openTodos } from '@/lib/worklog/store';
import { kitchenNow } from './today-kitchen';
import { openItems, type OpenItem, type OpenKind, type OpenSources } from './today-open';

/** How far ahead it looks. */
export const OPEN_DAYS = 60;

export type OpenList = { today: DateKey; items: OpenItem[]; /** What couldn't be read just now. */ failed: OpenKind[] };

const AGENDA_AS: Record<string, OpenKind> = { exam: 'study', deadline: 'study', study: 'study', chore: 'chore', meal: 'meal', wishlist: 'wishlist', habit: 'habit' };

export async function loadOpen(userId: string, { today, timeZone, isAdmin = false }: { today: DateKey; timeZone: string; isAdmin?: boolean }): Promise<OpenList> {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  const sources: OpenSources = {};
  const failed = new Set<OpenKind>();
  const read = async (kinds: OpenKind[], load: () => Promise<void>) => {
    try {
      await load();
    } catch (error) {
      // Not the message: it can quote what's in the file.
      console.error(`Everything open: ${kinds[0]} couldn't be read (${error instanceof Error ? error.name : 'unknown'})`);
      for (const kind of kinds) failed.add(kind);
    }
  };
  // First, by themselves: opening the chores or the kitchen can move meals' chores along, and the agenda reads both.
  await read(['chore'], async () => {
    const { data, household } = await readChores(userId, today);
    sources.chores = { data, me: userId, names: Object.fromEntries(household.members.map((m) => [m.id, m.name])) };
  });
  await read(['groceries', 'meal'], async () => {
    const [{ kitchen: held }, book] = await Promise.all([readKitchen(userId, today), readVisibleRecipes({ userId, isAdmin })]);
    const kitchen = held ?? emptyKitchen();
    const { week, prep } = mealsToday(book, kitchen, today);
    sources.kitchen = { left: kitchenNow(book, kitchen, today).left, prep: prep.map(({ entry, recipe }) => ({ id: entry.id, title: recipe.title, servings: entry.servings })), weekEnd: addDays(week, 6) };
  });
  await Promise.all([
    read(['chore', 'meal', 'study', 'wishlist', 'habit'], async () => {
      const [ahead, habits] = await Promise.all([
        loadAgenda(userId, { from: today, to: addDays(today, OPEN_DAYS), today, timeZone, overdue: true, kinds: ['exam', 'deadline', 'study', 'chore', 'meal', 'wishlist'] }),
        loadAgenda(userId, { from: today, to: today, today, timeZone, kinds: ['habit'] }), // only today's: tomorrow's aren't waiting yet
      ]);
      sources.agenda = [...ahead.items, ...habits.items];
      for (const kind of [...ahead.failed, ...habits.failed]) if (AGENDA_AS[kind]) failed.add(AGENDA_AS[kind]);
    }),
    read(['habit'], async () => { sources.habits = await readHabits(userId, today); }),
    read(['study'], async () => { sources.study = await readPlan(userId); }),
    read(['followUp'], async () => { sources.followUps = openFollowUps(await readJournal(userId), today); }),
    read(['worklog'], async () => { 
      sources.worklog = await openTodos(userId, today);
      // One that's on a page already is there as itself.
      const onPage = new Set(sources.worklog.map((t) => sameWords(t.text)));
      sources.whenever = (await readRepeats(userId)).filter((r) => r.every === 'whenever' && !onPage.has(sameWords(r.text)));
    }),
    read(['note'], async () => { sources.notes = openNotes(await readQuickNotes(userId)); }),
  ]);
  return { today, items: openItems(sources, today), failed: [...failed] };
}
