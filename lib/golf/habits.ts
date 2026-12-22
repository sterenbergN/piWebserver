import { dayAtOffset } from '@/lib/habits/dates';
import { tickLinkedHabits } from '@/lib/habits/sync';
import type { Round } from './types';

/** A finished round ticks the linked habit of everyone who played it, on the day it was played. Someone only keeping score didn't play. */
export async function tickGolfHabits(round: Round, tzOffset: unknown, only?: string) {
  if (!round.finishedAt) return;
  const day = dayAtOffset(round.date, tzOffset);
  for (const id of new Set(round.players.map((p) => p.userId))) {
    if (id && (!only || id === only)) await tickLinkedHabits(id, 'golf', day);
  }
}
