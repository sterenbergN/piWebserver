'use client';

import { localToday } from '@/lib/habits/dates';
import type { OpenFollowUp } from '@/lib/journal/journal';

/** One change through a page's own action. Throws with a message worth showing if it didn't save. */
export async function send<T>(method: 'POST' | 'PATCH', url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const answer = await res?.json().catch(() => null);
  if (!res?.ok || !answer?.success) throw new Error(answer?.message || 'That didn’t save. Try again.');
  return answer;
}

/** Mark a follow-up from a journal talk done, or not. Answers with what's still open. */
export const setFollowUp = async (f: Pick<OpenFollowUp, 'date' | 'talkId' | 'index'>, done: boolean) =>
  (await send<{ todo: OpenFollowUp[] }>('PATCH', '/api/journal', { date: f.date, talkId: f.talkId, followUp: f.index, done, today: localToday() })).todo;
