// Everything open: the site's to-do lists side by side, soonest first. The lists stay where
// they are; this puts them in one order, counts a thing kept in two places once, and says
// which can be ticked right here. What's read, and from where, is in today-open-load.ts.

import type { AgendaItem } from '@/lib/agenda/agenda';
import { isOpen, seenNow, type ChoreAction, type ChoreSeen, type ChoresData } from '@/lib/chores/chores';
import { addDays, type DateKey } from '@/lib/habits/dates';
import type { HabitAction, HabitsData } from '@/lib/habits/habits';
import type { FollowUpTick } from '@/lib/journal/device';
import type { OpenFollowUp } from '@/lib/journal/journal';
import type { Change } from '@/lib/offline/outbox';
import type { QuickNote } from '@/lib/quick-notes/quick-notes';
import { spotId } from '@/lib/search-mine-kinds';
import type { PlanData } from '@/lib/study/plan';
import type { ItemRef } from '@/lib/worklog/parse';

/** What the page can be narrowed to, in this order. */
export const OPEN_KINDS = {
  chore: { label: 'Chores', icon: '🧹' },
  meal: { label: 'Meals', icon: '🍽️' },
  groceries: { label: 'Groceries', icon: '🛒' },
  study: { label: 'Study', icon: '🥞' },
  habit: { label: 'Habits', icon: '✅' },
  followUp: { label: 'Follow-ups', icon: '📓' },
  worklog: { label: 'Work log', icon: '🗂️' },
  note: { label: 'Quick notes', icon: '🗒️' },
  wishlist: { label: 'Wishlist', icon: '🎁' },
} as const;
export type OpenKind = keyof typeof OPEN_KINDS;

/** How a row is ticked, for the ones an existing action does in one go and can take back. */
export type OpenTick =
  /** `seen`: how the chore stood, so a tick that arrives late doesn't count twice what someone else has done. */
  | { type: 'chore'; id: string; seen: ChoreSeen }
  | { type: 'habit'; id: string; value: number; before: number }
  | { type: 'study'; id: string }
  | { type: 'followUp'; date: DateKey; talkId: string; index: number }
  | { type: 'worklog'; date: DateKey; ref: ItemRef }
  | { type: 'note'; id: string };

export type OpenItem = {
  id: string;
  kind: OpenKind;
  title: string;
  /** When it's for; null when it has no date. */
  day: DateKey | null;
  detail?: string;
  /** Where it lives. */
  href: string;
  tick?: OpenTick;
};

export type OpenSources = {
  /** Not done, from what's overdue to a couple of months out. */
  agenda?: AgendaItem[];
  chores?: { data: ChoresData; me: string; names: Record<string, string> };
  habits?: HabitsData;
  study?: Pick<PlanData, 'tasks' | 'deadlines'>;
  followUps?: OpenFollowUp[];
  worklog?: { date: DateKey; text: string; anchor: string; ref: ItemRef }[];
  /** The work log's to-dos for when there's time, which wait off its pages. */
  whenever?: { id: string; text: string }[];
  notes?: QuickNote[];
  /** Things left to buy, and meal prep still to cook this week. */
  kitchen?: { left: number; prep: { id: string; title: string; servings: number }[]; weekEnd: DateKey };
};

const shortDay = (day: DateKey) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const join = (...parts: (string | undefined | null | false)[]) => parts.filter(Boolean).join(' · ') || undefined;

/** Every open thing once, soonest first, the undated last. */
export function openItems(sources: OpenSources, today: DateKey): OpenItem[] {
  const out: OpenItem[] = [];
  const chores = sources.chores?.data.chores.filter(isOpen) ?? [];
  // A meal on the plan can have a chore to cook it: one thing to do, ticked by its chore.
  const choreTick = (id: string) => ({ tick: { type: 'chore' as const, id, seen: seenNow(sources.chores!.data, id) } });
  const cooking = new Map(chores.flatMap((c) => (c.meal ? [[c.meal.id, c] as const] : [])));
  const seen = new Set<string>();
  /** The first of something that comes round again is the one to do. */
  const first = (key: string) => !seen.has(key) && !!seen.add(key);

  const agenda = [...(sources.agenda ?? [])].filter((i) => !i.done).sort((a, b) => a.day.localeCompare(b.day));
  const meals = new Set(agenda.flatMap((i) => (i.kind === 'meal' ? [i.id.split(':')[1]] : [])).concat(sources.kitchen?.prep.map((m) => m.id) ?? []));

  const meal = (id: string, title: string, day: DateKey, detail?: string) => {
    if (!first(`meal:${id}`)) return;
    const chore = cooking.get(id);
    const theirs = chore?.assignee && chore.assignee !== sources.chores?.me;
    out.push({
      id: `meal:${id}`, kind: 'meal', title, day, href: '/recipes?view=week', detail: join(detail, theirs && `${sources.chores?.names[chore.assignee!] ?? 'Someone else'} is cooking`),
      ...(chore && !theirs ? choreTick(chore.id) : {}),
    });
  };

  // Work planned for a deadline stands for it, so the two aren't counted as two things.
  const tasks = new Map((sources.study?.tasks ?? []).map((t) => [t.id, t]));
  const deadlines = new Map((sources.study?.deadlines ?? []).map((d) => [d.id, d]));
  const workedOn = new Set(agenda.flatMap((i) => (i.kind === 'study' ? tasks.get(i.id.split(':')[1])?.deadlineId ?? [] : [])));

  for (const item of agenda) {
    const id = item.id.split(':')[1];
    if (item.kind === 'chore') {
      const chore = chores.find((c) => c.id === id);
      if (chore?.meal && meals.has(chore.meal.id)) continue;
      if (first(`chore:${id}`)) out.push({ id: `chore:${id}`, kind: 'chore', title: item.title, day: item.day, href: `/chores#${spotId(id)}`, detail: item.detail, ...(chore ? choreTick(id) : {}) });
    } else if (item.kind === 'meal') {
      meal(id, item.title, item.day, item.detail);
    } else if (item.kind === 'study') {
      if (!first(`study:${id}`)) continue;
      const days = agenda.filter((i) => i.kind === 'study' && i.id.split(':')[1] === id);
      const deadline = deadlines.get(tasks.get(id)?.deadlineId ?? '');
      const plate = tasks.get(id)?.plate ?? {};
      const due = Object.entries(plate).filter(([day]) => day <= today);
      out.push({
        id: `study:${id}`, kind: 'study', title: item.title, day: item.day, href: `/study/plan#${spotId(id)}`,
        detail: join(item.detail, days.length > 1 && `${days.length} days planned`, deadline && `for ${deadline.title}, ${shortDay(deadline.dueOn)}`),
        // One pancake, today's, goes back exactly where it was. More, or older ones, are moved about by the plan itself.
        ...(due.length === 1 && due[0][0] === today && due[0][1] === 1 ? { tick: { type: 'study' as const, id } } : {}),
      });
    } else if (item.kind === 'exam' || item.kind === 'deadline') {
      if (!workedOn.has(id)) out.push({ id: `deadline:${id}`, kind: 'study', title: item.title, day: item.day, href: `/study/plan#${spotId(id)}`, detail: join(item.kind === 'exam' ? 'Exam' : 'Due', item.detail) });
    } else if (item.kind === 'habit') {
      const habit = sources.habits?.habits.find((h) => h.id === id);
      out.push({
        id: `habit:${id}`, kind: 'habit', title: item.title, day: item.day, href: `/habits#${spotId(id)}`, detail: item.detail,
        ...(habit ? { tick: { type: 'habit' as const, id, value: habit.target, before: sources.habits?.log[today]?.[id] ?? 0 } } : {}),
      });
    } else if (item.kind === 'wishlist') {
      out.push({ id: item.id, kind: 'wishlist', title: item.title, day: item.day, href: '/wishlist', detail: item.detail });
    }
  }

  for (const prep of sources.kitchen?.prep ?? []) meal(prep.id, prep.title, sources.kitchen!.weekEnd, 'Meal prep, any day this week');
  // Chores with no date: the agenda has nowhere to put them.
  for (const chore of chores) {
    if (chore.due || (chore.assignee && chore.assignee !== sources.chores?.me) || (chore.meal && meals.has(chore.meal.id))) continue;
    out.push({ id: `chore:${chore.id}`, kind: 'chore', title: chore.name, day: null, href: `/chores#${spotId(chore.id)}`, ...choreTick(chore.id) });
  }
  if (sources.kitchen?.left) out.push({ id: 'groceries', kind: 'groceries', title: `${sources.kitchen.left} thing${sources.kitchen.left === 1 ? '' : 's'} to buy`, day: null, href: '/recipes?view=list', detail: 'Grocery list' });
  for (const f of sources.followUps ?? []) {
    out.push({ id: `followUp:${f.date}:${f.talkId}:${f.index}`, kind: 'followUp', title: f.text, day: null, href: `/journal?date=${f.date}`, detail: join(f.when, `from ${shortDay(f.date)}`), tick: { type: 'followUp', date: f.date, talkId: f.talkId, index: f.index } });
  }
  for (const t of sources.worklog ?? []) out.push({ id: `worklog:${t.date}:${t.anchor}`, kind: 'worklog', title: t.text, day: t.date, href: `/worklog?date=${t.date}`, tick: { type: 'worklog', date: t.date, ref: t.ref } });
  for (const w of sources.whenever ?? []) out.push({ id: `worklog-whenever:${w.id}`, kind: 'worklog', title: w.text, day: null, href: '/worklog', detail: 'When there’s time' });
  for (const n of sources.notes ?? []) out.push({ id: `note:${n.id}`, kind: 'note', title: n.text, day: null, href: `/quick-notes#${spotId(n.id)}`, tick: { type: 'note', id: n.id } });

  // Stable, so what shares a day keeps the order above.
  return out.sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999'));
}

/** Without what this device has already ticked and not sent yet: the server's list doesn't know. */
export function withoutUnsent(items: OpenItem[], changes: Change[], today: DateKey): OpenItem[] {
  const doneChores = new Map<string, string>();
  const logged = new Map<string, number>();
  const followUps = new Map<string, boolean>();
  for (const { lane, body } of changes) {
    if (lane === 'chores') {
      const action = body.action as ChoreAction;
      if (action.type === 'done' || action.type === 'skip') doneChores.set(action.id, action.entryId ?? '');
      if (action.type === 'undo') for (const [id, entry] of doneChores) if (entry === action.entryId) doneChores.delete(id);
    } else if (lane === 'habits') {
      const action = body.action as HabitAction;
      if (action.type === 'log' && action.date === today) logged.set(action.habitId, action.value);
    } else if (body.op === 'tick') {
      const tick = body as unknown as FollowUpTick;
      followUps.set(`${tick.talkId}:${tick.followUp}`, tick.done);
    }
  }
  return items.filter(({ tick }) =>
    tick?.type === 'chore' ? !doneChores.has(tick.id)
      : tick?.type === 'habit' ? (logged.get(tick.id) ?? 0) < tick.value
        : tick?.type === 'followUp' ? !followUps.get(`${tick.talkId}:${tick.index}`)
          : true);
}

export const OPEN_GROUPS = { overdue: 'Overdue', today: 'Today', week: 'This week', later: 'Later', none: 'No date' } as const;
export type OpenGroup = keyof typeof OPEN_GROUPS;

/** "This week" is the next six days, so it doesn't run out on a Sunday. */
export const groupOf = (day: DateKey | null, today: DateKey): OpenGroup =>
  day === null ? 'none' : day < today ? 'overdue' : day === today ? 'today' : day <= addDays(today, 6) ? 'week' : 'later';

/** The groups with something in them, in order. */
export const groupOpen = (items: OpenItem[], today: DateKey) =>
  (Object.keys(OPEN_GROUPS) as OpenGroup[]).map((group) => ({ group, label: OPEN_GROUPS[group], items: items.filter((i) => groupOf(i.day, today) === group) })).filter((g) => g.items.length);

/** The kinds there are, with how many of each. */
export const countKinds = (items: OpenItem[]) =>
  (Object.keys(OPEN_KINDS) as OpenKind[]).map((kind) => ({ kind, ...OPEN_KINDS[kind], count: items.filter((i) => i.kind === kind).length })).filter((k) => k.count);
