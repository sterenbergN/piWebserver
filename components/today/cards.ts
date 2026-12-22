'use client';

import { deviceProgress, readDeviceAttempts } from '@/components/daily/useDaily';
import type { PublicDay, QuestionStatus } from '@/lib/daily/grade';
import { localToday, type DateKey } from '@/lib/habits/dates';
import { normalizeHabitsData, type HabitsData } from '@/lib/habits/habits';
import { normalizeChoresData } from '@/lib/chores/chores';
import { readDeviceChores } from '@/components/chores/useChores';
import { dayOnDevice } from '@/components/journal/kept';
import { changesHere, known, load } from '@/components/offline/outbox';
import { choresView, habitsView, type KnownChores } from '@/lib/offline/views';
import type { XpSource, XpSources } from '@/lib/progress/sources';
import { deviceXp, keepXp, xpElsewhere } from '@/components/progress/otherXp';
import { choresDue, habitCount, progressCard, questionCard, workoutCard, type ProgressCardData, type QuestionCardData, type WorkoutCardData } from '@/lib/today-cards';
import { shared, sharedJson, summaryPart } from './first-load';

// What Home and Today both show: from the page's first answer, or else worked out here
// from the part's own route, or from this device for someone without an account.

type DailyBody = { signedIn?: boolean; day?: PublicDay | null; answered?: Record<string, { status: QuestionStatus }> };

/** The day's question. Null: there isn't one. Throws if it couldn't be had. */
export async function loadQuestion(today: DateKey, who = ''): Promise<QuestionCardData | null> {
  const part = await summaryPart('question', who);
  if (part) return part.card;
  const body = await sharedJson<DailyBody>(`/api/daily?today=${today}`);
  if (!body) throw new Error('No answer');
  const card = questionCard(body.day, body.answered);
  if (card && !body.signedIn) card.status = readDeviceAttempts().find((a) => a.questionId === card.id)?.result.status ?? null;
  return card;
}

/** The question streak, XP and weeks. Null when an account's couldn't be had. */
export async function loadProgress(today: DateKey, account: boolean): Promise<ProgressCardData | null> {
  if (!account) return progressCard(deviceProgress(today).stats);
  const part = await summaryPart('progress');
  if (part) return part;
  const body = await sharedJson<{ success?: boolean; stats: Parameters<typeof progressCard>[0] }>(`/api/daily/progress?today=${today}`);
  return body?.success ? progressCard(body.stats) : null;
}

/** Where workouts stand (accounts only). */
export async function loadWorkout(who = ''): Promise<WorkoutCardData | null> {
  const part = await summaryPart('workout', who);
  if (part) return part;
  const body = await sharedJson<{ history?: Parameters<typeof workoutCard>[0] }>('/api/workout/history');
  return Array.isArray(body?.history) ? workoutCard(body.history) : null;
}

/** Habits due today and done, from the account or else this device (which is all a visitor has). */
export async function loadHabitCount(who = '', account = true): Promise<{ due: number; done: number }> {
  const today = localToday();
  const part = account ? await summaryPart('habitCount', who) : null;
  if (part && !unsent('habits')) return part;
  let stored: unknown = account ? await habitsNow(today) : null;
  if (!stored) {
    if (part) return part;
    try { stored = JSON.parse(localStorage.getItem('habits:device') || 'null'); } catch { /* nothing kept */ }
  }
  return habitCount(normalizeHabitsData(stored, today), today);
}

const unsent = (lane: 'habits' | 'chores') => changesHere().some((c) => c.lane === lane);

/** The account's habits with this device's unsent changes on top; as last kept here when the site can't be reached. Null: signed out, or nothing's kept. */
async function habitsNow(today: DateKey): Promise<HabitsData | null> {
  const url = `/api/habits?today=${today}`;
  const got = await shared(`now ${url}`, () => load(url));
  if (got === 'signed-out') return null;
  const data = got ? normalizeHabitsData(got.ok.data, today) : known<HabitsData>('habits');
  return data && habitsView(data, changesHere());
}

/** Chores due today or late, from the account or else this device. */
export async function loadChoresDue(who = ''): Promise<number> {
  const today = localToday();
  const part = await summaryPart('choresDue', who);
  if (part && !unsent('chores')) return part.count;
  const url = `/api/chores?today=${today}`;
  const got = await shared(`now ${url}`, () => load(url));
  const held = got === 'signed-out' ? null : got ? (got.ok as unknown as KnownChores<{ me: string } | null>) : known<KnownChores<{ me: string } | null>>('chores');
  if (!held) return part?.count ?? choresDue(readDeviceChores(today), null, today);
  return choresDue(choresView(normalizeChoresData(held.data, today), changesHere()), held.household?.me ?? null, today);
}

/** Whether today's journal entry is still to write (accounts only). */
export async function loadJournalOpen(who = ''): Promise<boolean> {
  const today = localToday();
  const part = await summaryPart('wrote', who);
  const got = part ? { ok: { entry: part.today || null } } : await load(`/api/journal?date=${today}`);
  if (got === 'signed-out') return false;
  const here = dayOnDevice(today);
  if (here.unsent) return !here.entry;
  return got ? !got.ok.entry : here.seen && !here.entry;
}

/** XP from everywhere but `mine`, which the page works out itself. A visitor's is all on this device. Null: it couldn't be had. */
export async function loadXp(account: boolean, ...mine: XpSource[]): Promise<XpSources | null> {
  if (!account) return deviceXp();
  const part = await summaryPart('xp');
  if (part) keepXp(part);
  return part ?? xpElsewhere(...mine);
}
