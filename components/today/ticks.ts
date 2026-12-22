'use client';

import { localToday } from '@/lib/habits/dates';
import type { OpenTick } from '@/lib/today-open';
import { send, setFollowUp } from './follow-ups';

// Ticking things off from Today and /open, each through the action its own page uses, and
// taking the tick back.

const entryId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Tick it. Throws with a message worth showing if it didn't save; answers with how to take it back. */
export async function tickOff(tick: OpenTick): Promise<() => Promise<unknown>> {
  const today = localToday();
  switch (tick.type) {
    case 'chore': {
      const id = entryId();
      await send('POST', '/api/chores', { action: { type: 'done', id: tick.id, date: today, entryId: id }, today });
      return () => send('POST', '/api/chores', { action: { type: 'undo', entryId: id }, today });
    }
    case 'habit': {
      const log = (value: number) => send('POST', '/api/habits', { action: { type: 'log', habitId: tick.id, date: today, value }, today });
      await log(tick.value);
      return () => log(tick.before);
    }
    case 'study':
      await send('POST', '/api/study/plan', { action: 'eat', id: tick.id, count: 1, today });
      return () => send('POST', '/api/study/plan', { action: 'uneat', id: tick.id, today });
    case 'followUp':
      await setFollowUp(tick, true);
      return () => setFollowUp(tick, false);
    case 'worklog': {
      const set = (done: boolean) => send('POST', '/api/worklog', { action: 'done', date: tick.date, ref: tick.ref, done });
      await set(true);
      return () => set(false);
    }
    case 'note': {
      const set = (done: boolean) => send('POST', '/api/quick-notes', { action: { type: 'done', ids: [tick.id], done } });
      await set(true);
      return () => set(false);
    }
  }
}
