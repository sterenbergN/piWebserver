// What you'd set up in "Use your AI" (the ask, how many meals, the dates, a pasted reply), kept on
// this device so closing the sheet part way doesn't lose it: open it again and carry on.

import { daysBetween, isDateKey, localToday, weekStart, type DateKey } from '@/lib/habits/dates';
import { MAX_SERVINGS } from './recipes';

export type AiDraftMode = 'recipes' | 'week';

export type AiDraft = {
  ask: string;
  count: number;
  meals: number;
  prep: number;
  servings: number;
  usePantry: boolean;
  useMine: boolean;
  avoidRecent: boolean;
  /** Only for a week's plan, and only while it hasn't passed. */
  startDate?: DateKey;
  replyText: string;
  /** When it was last changed, so an old one can be let go. */
  savedAt: DateKey;
};

/** A draft untouched this long starts over. */
export const AI_DRAFT_DAYS = 14;

export const aiDraftKey = (mode: AiDraftMode) => `recipes:ai-draft:${mode}`;

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/** A saved draft, checked over; null when there's none worth restoring. */
export function readAiDraft(raw: unknown, today: DateKey = localToday()): AiDraft | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  const savedAt = isDateKey(d.savedAt) ? d.savedAt : null;
  if (!savedAt || daysBetween(savedAt, today) > AI_DRAFT_DAYS) return null;
  const meals = int(d.meals, 1, 21, 5);
  // A start date that's already gone by would plan the past: leave it to the usual default.
  const startDate = isDateKey(d.startDate) && d.startDate >= (d.startDate === weekStart(d.startDate) ? weekStart(today) : today) ? d.startDate : undefined;
  return {
    ask: text(d.ask, 2000),
    count: int(d.count, 1, 10, 1),
    meals,
    prep: int(d.prep, 0, Math.min(5, meals), 0),
    servings: int(d.servings, 1, MAX_SERVINGS, 4),
    usePantry: flag(d.usePantry, true),
    useMine: flag(d.useMine, true),
    avoidRecent: flag(d.avoidRecent, true),
    ...(startDate ? { startDate } : {}),
    replyText: text(d.replyText, 200_000),
    savedAt,
  };
}

