// When a flashcard drilled here comes back: the same widening days as missed
// questions (REVIEW_DAYS). Anki still keeps its own schedule; this one only orders
// the drills on this site. The day's marks are kept on the card, so its next day
// is always worked out from how it stood that morning: marking it again doesn't
// push it further out, sending a mark twice changes nothing, and undoing a mis-tap
// puts it back exactly. Pure.

import { addDays, type DateKey } from '../habits/dates';
import type { AnkiCard, CardDeck, DrillGrade } from './cards';
import type { PracticeData } from './practice';
import { REVIEW_DAYS } from './study';

type Standing = {
  /** Where it is in REVIEW_DAYS. */
  box: number;
  dueOn: DateKey;
  /** The last mark, and the day it was given. */
  grade: DrillGrade;
  on: DateKey;
};
export type CardDrill = Standing & {
  /** That day's marks, by the id the browser gave each. */
  marks: { id: string; grade: DrillGrade }[];
  /** How it stood before that day. */
  before?: Standing;
};

/** One tap in a drill: a grade, or taking one back. */
export type DrillMark = { id: string; cardId: string; grade?: DrillGrade; undo?: true };

export const DRILL_GRADES: DrillGrade[] = ['again', 'hard', 'good', 'easy'];
const LAST_BOX = REVIEW_DAYS.length - 1;
const MAX_MARKS = 40;
export const MAX_SENT = 500;

/** The day's lowest mark decides: forgotten once and right a minute later is still one to see tomorrow. */
function settle(before: Standing | undefined, marks: CardDrill['marks'], on: DateKey): CardDrill {
  const worst = Math.min(...marks.map((m) => DRILL_GRADES.indexOf(m.grade)));
  const from = before?.box ?? -1;
  const box = worst === 0 ? 0 : Math.min(LAST_BOX, Math.max(0, from + worst - 1));
  return { box, dueOn: addDays(on, REVIEW_DAYS[box]), grade: marks[marks.length - 1].grade, on, marks, ...(before ? { before } : {}) };
}

const standing = ({ box, dueOn, grade, on }: Standing): Standing => ({ box, dueOn, grade, on });

export function markCard(drill: CardDrill | undefined, id: string, grade: DrillGrade, today: DateKey): CardDrill {
  if (drill?.marks.some((m) => m.id === id)) return drill;
  // A phone whose day is behind the last mark's still adds to that day.
  if (drill && drill.on >= today) return settle(drill.before, [...drill.marks, { id, grade }].slice(-MAX_MARKS), drill.on);
  return settle(drill && standing(drill), [{ id, grade }], today);
}

/** Take a mark back. Undefined when the card had never been drilled before it. */
export function unmarkCard(drill: CardDrill | undefined, id: string): CardDrill | undefined {
  if (!drill?.marks.some((m) => m.id === id)) return drill;
  const marks = drill.marks.filter((m) => m.id !== id);
  if (marks.length) return settle(drill.before, marks, drill.on);
  return drill.before && { ...drill.before, marks: [] };
}

/**
 * Save a drill's taps, in order. `drilled` counts each day's cards, once each,
 * for XP. True if any was a grade, which makes it a day studied.
 */
export function saveMarks(data: Pick<PracticeData, 'drilled'>, deck: CardDeck, marks: unknown[], today: DateKey): boolean {
  const cards = new Map(deck.cards.map((c) => [c.id, c]));
  let graded = false;
  for (const raw of marks.slice(0, MAX_SENT)) {
    const mark = raw as DrillMark | null;
    // A card taken out of the deck since: nothing to keep.
    const card = typeof mark?.cardId === 'string' ? cards.get(mark.cardId) : undefined;
    if (!card || typeof mark?.id !== 'string' || !/^[\w-]{1,40}$/.test(mark.id)) continue;
    const was = card.drill;
    if (mark.undo) card.drill = unmarkCard(was, mark.id);
    else if (mark.grade && DRILL_GRADES.includes(mark.grade)) {
      card.drill = markCard(was, mark.id, mark.grade, today);
      graded = true;
    }
    const [before, after] = [was?.marks.length ? was.on : null, card.drill?.marks.length ? card.drill.on : null];
    if (before !== after) {
      if (after) data.drilled[after] = (data.drilled[after] ?? 0) + 1;
      // Undone: that day's count goes back down. A new day leaves the last one's alone.
      else if (before) data.drilled[before] = Math.max(0, (data.drilled[before] ?? 0) - 1);
    }
    if (!card.drill) delete card.drill;
  }
  return graded;
}

export const isDue = (card: Pick<AnkiCard, 'drill'>, today: DateKey) => !!card.drill && card.drill.dueOn <= today;

/** For "6 due · 12 not drilled yet". */
export function drillCounts(cards: Pick<AnkiCard, 'drill'>[], today: DateKey) {
  return { due: cards.filter((c) => isDue(c, today)).length, undrilled: cards.filter((c) => !c.drill).length };
}

/** Due first (the longest overdue at the top), then ones never drilled, then the rest as they come due. */
export function dueFirst<T extends Pick<AnkiCard, 'drill'>>(cards: readonly T[], today: DateKey): T[] {
  const rank = (c: T) => (isDue(c, today) ? 0 : c.drill ? 2 : 1);
  return [...cards].sort((a, b) => rank(a) - rank(b) || (a.drill?.dueOn ?? '').localeCompare(b.drill?.dueOn ?? ''));
}
