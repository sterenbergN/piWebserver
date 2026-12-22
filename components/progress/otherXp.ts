'use client';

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

async function habitsXpElsewhere(): Promise<number> {
  const today = localToday();
  try {
    const res = await fetch(`/api/habits?today=${today}`, { cache: 'no-store' });
    if (res.ok) {
      const body = await res.json();
      return body.success ? habitXp(normalizeHabitsData(body.data, today), today) : 0;
    }
    if (res.status !== 401) return 0;
  } catch {
    return 0;
  }
  return deviceHabitsXp(today);
}

async function questionsXpElsewhere(): Promise<number> {
  const today = localToday();
  try {
    const res = await fetch(`/api/daily/progress?today=${today}`, { cache: 'no-store' });
    if (res.ok) {
      const body = await res.json();
      return body.success ? body.stats.total.xp : 0;
    }
    if (res.status !== 401) return 0;
  } catch {
    return 0;
  }
  return deviceQuestionsXp(today);
}

/** XP for the chores you did (in a shared household, only your own). */
async function choresXpElsewhere(): Promise<number> {
  const today = localToday();
  try {
    const res = await fetch(`/api/chores?today=${today}`, { cache: 'no-store' });
    if (res.ok) {
      const body = await res.json();
      return body.success ? choreXp(normalizeChoresData(body.data, today), body.household?.me ?? null) : 0;
    }
    if (res.status !== 401) return 0;
  } catch {
    return 0;
  }
  return deviceChoresXp(today);
}

/** One number from an endpoint only accounts have (those features live on the account), 0 without it. */
async function accountXp(url: string): Promise<number> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return 0;
    const body = await res.json();
    return body.success ? body.xp : 0;
  } catch {
    return 0;
  }
}

const ELSEWHERE: Record<XpSource, () => Promise<number>> = {
  questions: questionsXpElsewhere,
  habits: habitsXpElsewhere,
  chores: choresXpElsewhere,
  workouts: () => accountXp('/api/workout/xp'),
  study: () => accountXp('/api/study/xp'),
  skills: () => accountXp('/api/skills/xp'),
};

/** The XP from every source but `mine`, the ones this page works out itself (left at 0 here). */
export async function xpElsewhere(...mine: XpSource[]): Promise<XpSources> {
  const out = noXp();
  await Promise.all(XP_SOURCES.filter((s) => !mine.includes(s.key)).map(async ({ key }) => { out[key] = await ELSEWHERE[key](); }));
  return out;
}
