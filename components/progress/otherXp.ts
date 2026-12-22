'use client';

import { keep, known } from '@/components/offline/outbox';
import { localToday } from '@/lib/habits/dates';
import { normalizeHabitsData } from '@/lib/habits/habits';
import { habitXp } from '@/lib/habits/stats';
import { questionStats, scoreAll, type Attempt } from '@/lib/daily/progress';
import { normalizeChoresData } from '@/lib/chores/chores';
import { choreXp } from '@/lib/chores/stats';
import { noXp, XP_SOURCES, type XpSource, type XpSources } from '@/lib/progress/sources';

// The profile level adds up XP from every source in lib/progress/sources.ts. Each
// page works out its own XP and fetches the others' here: from the account when
// signed in, from this device otherwise.

function fromStorage<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

// What's kept on this device for someone without an account.
const deviceHabitsXp = (today = localToday()) => habitXp(normalizeHabitsData(fromStorage('habits:device'), today), today);
const deviceChoresXp = (today = localToday()) => choreXp(normalizeChoresData(fromStorage('chores:device'), today), null);
function deviceQuestionsXp(today = localToday()) {
  const attempts = fromStorage<{ attempts: Attempt[] }>('daily:device')?.attempts ?? [];
  return questionStats(scoreAll(Array.isArray(attempts) ? attempts : [], new Map()), today).total.xp;
}

/** Every source for a visitor: the rest only accounts have. */
export const deviceXp = (): XpSources => ({ ...noXp(), questions: deviceQuestionsXp(), habits: deviceHabitsXp(), chores: deviceChoresXp() });

/** A route's answer. Null: the site couldn't be reached, or couldn't say. */
async function ask(url: string): Promise<Record<string, any> | 'signed-out' | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status === 401) return 'signed-out';
    const body = res.ok ? await res.json() : null;
    return body?.success ? body : null;
  } catch {
    return null;
  }
}

async function habitsXpElsewhere(): Promise<number | null> {
  const today = localToday();
  const body = await ask(`/api/habits?today=${today}`);
  return body === 'signed-out' ? deviceHabitsXp(today) : body && habitXp(normalizeHabitsData(body.data, today), today);
}

async function questionsXpElsewhere(): Promise<number | null> {
  const today = localToday();
  const body = await ask(`/api/daily/progress?today=${today}`);
  return body === 'signed-out' ? deviceQuestionsXp(today) : body && body.stats.total.xp;
}

/** XP for the chores you did (in a shared household, only your own). */
async function choresXpElsewhere(): Promise<number | null> {
  const today = localToday();
  const body = await ask(`/api/chores?today=${today}`);
  return body === 'signed-out' ? deviceChoresXp(today) : body && choreXp(normalizeChoresData(body.data, today), body.household?.me ?? null);
}

/** One number from an endpoint only accounts have (those features live on the account), 0 without it. */
async function accountXp(url: string): Promise<number | null> {
  const body = await ask(url);
  return body === 'signed-out' ? 0 : body && body.xp;
}

const ELSEWHERE: Record<XpSource, () => Promise<number | null>> = {
  questions: questionsXpElsewhere,
  habits: habitsXpElsewhere,
  chores: choresXpElsewhere,
  workouts: () => accountXp('/api/workout/xp'),
  study: () => accountXp('/api/study/xp'),
  skills: () => accountXp('/api/skills/xp'),
};

/** The account's XP by source as last heard, so the level holds with no connection. Signing out clears it. */
const KEPT = 'xp';
export const keepXp = (xp: Partial<XpSources>) => keep(KEPT, { ...known<Partial<XpSources>>(KEPT), ...xp });

/**
 * The XP from every source but `mine`, the ones this page works out itself (left at 0 here).
 * Null when one can't be had and was never kept: a level without it would be too low, and
 * then look like a level gained.
 */
export async function xpElsewhere(...mine: XpSource[]): Promise<XpSources | null> {
  const got: Partial<XpSources> = {};
  const wanted = XP_SOURCES.filter((s) => !mine.includes(s.key)).map((s) => s.key);
  await Promise.all(wanted.map(async (key) => { const xp = await ELSEWHERE[key](); if (xp !== null) got[key] = xp; }));
  const xp = { ...known<Partial<XpSources>>(KEPT), ...got };
  if (Object.keys(got).length) keepXp(got);
  if (wanted.some((key) => typeof xp[key] !== 'number')) return null;
  return { ...noXp(), ...Object.fromEntries(wanted.map((key) => [key, xp[key]])) };
}
