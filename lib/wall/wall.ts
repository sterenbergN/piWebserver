// What the wall screen shows, and when it does what. Pure, shared by the page and the server.
//
// Anyone in the room (and anyone with the link) can read it, so it only ever holds what the
// household shares: meals, chores, how much is left to buy, and the garden's shapes. Exams,
// wishlists, habits, notes and the journal belong to one person and are never in it.

import type { AgendaItem, AgendaKind } from '@/lib/agenda/agenda';
import type { Chore, ChoreEntry } from '@/lib/chores/chores';
import type { GardenArea } from '@/lib/garden/garden';
import { addDays, daysBetween, type DateKey } from '@/lib/habits/dates';

/** The only kinds of the agenda that are the household's own. */
export const WALL_KINDS = ['chore', 'meal'] as const satisfies readonly AgendaKind[];

export type WallDinner = { title: string; /** Who has its chore, if someone does. */ who?: string; cooked: boolean };
export type WallChore = { title: string; who?: string; /** Days late. */ late: number; done: boolean };
export type WallComing = { day: DateKey; icon: string; title: string; who?: string };
export type WallData = {
  day: DateKey;
  timeZone: string;
  /** When it was put together, by the Pi's clock. */
  at: number;
  dinner: WallDinner[];
  chores: WallChore[];
  coming: WallComing[];
  /** Things left to buy; null when the list couldn't be read. */
  groceries: number | null;
  garden: GardenArea[];
  pi: { temp: number | null; load: number | null };
  /** The release that's running: a new one means the page is out of date. */
  build: string;
  /** Parts that couldn't be read just now. */
  missing: ('chores' | 'meals')[];
};

export const COMING_DAYS = 6;
const mealId = (item: AgendaItem) => item.id.slice('meal:'.length);

/** The household's days for the wall. Anything that isn't the household's is dropped, whatever was passed in. */
export function wallDays(items: AgendaItem[], { chores, log }: { chores: Pick<Chore, 'id' | 'meal' | 'assignee' | 'repeat'>[]; log: Pick<ChoreEntry, 'id' | 'choreId'>[] }, names: Record<string, string>, today: DateKey): Pick<WallData, 'dinner' | 'chores' | 'coming'> {
  const shared = items.filter((i) => !i.private && (WALL_KINDS as readonly AgendaKind[]).includes(i.kind));
  const meals = shared.filter((i) => i.kind === 'meal');
  const onPlan = new Set(meals.map(mealId));
  const cookOf = new Map(chores.flatMap((c) => (c.meal ? [[c.meal.id, c.assignee ? names[c.assignee] : undefined] as const] : [])));
  // A meal and the chore to cook it are one thing, and "every day" chores aren't news.
  const byId = new Map(chores.map((c) => [c.id, c]));
  const doneIn = new Map(log.map((e) => [e.id, e.choreId]));
  const choreOf = (i: AgendaItem) => {
    const [what, id] = i.id.split(':');
    return byId.get(what === 'chore' ? id : doneIn.get(id) ?? '');
  };
  const jobs = shared.filter((i) => i.kind === 'chore' && !onPlan.has(choreOf(i)?.meal?.id ?? ''));
  const often = (i: AgendaItem) => { const r = choreOf(i)?.repeat; return !!r && r.unit === 'day' && r.every < 4; };
  const who = (name: string | undefined) => (name ? { who: name } : {});
  return {
    dinner: meals.filter((i) => i.day === today).map((i) => ({ title: i.title, ...who(cookOf.get(mealId(i))), cooked: i.done })),
    chores: jobs.filter((i) => (i.done ? i.day === today : i.day <= today))
      .map((i) => ({ title: i.title, ...who(i.who), late: i.done ? 0 : Math.max(0, daysBetween(i.day, today)), done: i.done }))
      .sort((a, b) => Number(a.done) - Number(b.done) || b.late - a.late),
    coming: [...meals.map((i) => ({ i, icon: '🍳', name: cookOf.get(mealId(i)) })), ...jobs.filter((i) => !i.done && !often(i)).map((i) => ({ i, icon: '🧹', name: i.who }))]
      .filter(({ i }) => i.day > today && i.day <= addDays(today, COMING_DAYS))
      .sort((a, b) => a.i.day.localeCompare(b.i.day))
      .map(({ i, icon, name }) => ({ day: i.day, icon, title: i.title, ...who(name) })),
  };
}

/** Only shapes for the wall: no counts. Nothing planted yet isn't worth the room. */
export const wallGarden = (areas: GardenArea[]): GardenArea[] => areas.filter((a) => a.stage > 0).map(({ kind, stage, resting }) => ({ kind, stage, resting, total: 0, stageAt: 0, nextAt: null }));

/** From 10 in the evening to half past 6 the screen is dimmed. */
export const isDimmed = (minutes: number) => minutes >= 22 * 60 || minutes < 6 * 60 + 30;

/** When nobody's looking: a new release loads itself between 3 and 5 in the morning. */
export const isQuiet = (minutes: number) => minutes >= 3 * 60 && minutes < 5 * 60;

/** Whether the page should load itself again: a different release is running and it's a quiet time. */
export const shouldReload = (opened: string | null, running: string, minutes: number) => opened !== null && opened !== running && isQuiet(minutes);

export const SHIFT_MINUTES = 3;
/** Where the page sits, in pixels: it creeps round a small loop so no line stays in one place all year. */
export function shiftAt(at: number): { x: number; y: number } {
  const step = Math.floor(at / (SHIFT_MINUTES * 60_000)) % 16;
  const angle = (step / 16) * 2 * Math.PI;
  return { x: Math.round(Math.cos(angle) * 8), y: Math.round(Math.sin(angle) * 6) };
}

/** Older than this and the page says since when. */
export const STALE_MS = 3 * 60_000;
