'use client';

import { deviceProgress, readDeviceAttempts } from '@/components/daily/useDaily';
import type { PublicDay, QuestionStatus } from '@/lib/daily/grade';
import { localToday, type DateKey } from '@/lib/habits/dates';
import { normalizeHabitsData } from '@/lib/habits/habits';
import type { XpSource, XpSources } from '@/lib/progress/sources';
import { deviceXp, xpElsewhere } from '@/components/progress/otherXp';
import { habitCount, progressCard, questionCard, workoutCard, type ProgressCardData, type QuestionCardData, type WorkoutCardData } from '@/lib/today-cards';
import { sharedJson, summaryPart } from './first-load';

// What Home and Today both show: from the page's first answer, or else worked out here
// from the part's own route, or from this device for someone without an account.

type DailyBody = { signedIn?: boolean; day?: PublicDay | null; answered?: Record<string, { status: QuestionStatus }> };

/** The day's question. Null: there isn't one, or it couldn't be had. */
export async function loadQuestion(today: DateKey, who = ''): Promise<QuestionCardData | null> {
  const part = await summaryPart('question', who);
  if (part) return part.card;
  const body = await sharedJson<DailyBody>(`/api/daily?today=${today}`);
  const card = questionCard(body?.day, body?.answered);
  if (card && !body?.signedIn) card.status = readDeviceAttempts().find((a) => a.questionId === card.id)?.result.status ?? null;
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
  const part = await summaryPart('habitCount', who);
  if (part) return part;
  const today = localToday();
  const body = account ? await sharedJson<{ data?: unknown }>(`/api/habits?today=${today}`) : null;
  let stored = body?.data;
  if (!body) {
    try { stored = JSON.parse(localStorage.getItem('habits:device') || 'null'); } catch { /* nothing kept */ }
  }
  return habitCount(normalizeHabitsData(stored, today), today);
}

/** XP from everywhere but `mine`, which the page works out itself. A visitor's is all on this device. */
export const loadXp = async (account: boolean, ...mine: XpSource[]): Promise<XpSources> => (account ? (await summaryPart('xp')) ?? xpElsewhere(...mine) : deviceXp());
