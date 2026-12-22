'use client';

import { tickFollowUp } from '@/components/journal/kept';
import { add } from '@/components/offline/outbox';
import type { HabitAction } from '@/lib/habits/habits';
import type { ChoreAction } from '@/lib/chores/chores';
import { localToday } from '@/lib/habits/dates';
import type { OpenTick } from '@/lib/today-open';

// Ticking things off from /open, each through the action its own page uses, and taking the
// tick back. Chores, habits and the journal go through the queue that keeps changes until
// there's a connection (components/offline/outbox.ts); the others are sent straight away.

const entryId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** One change through a page's own action. Throws with a message worth showing if it didn't save. */
async function send(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const answer = await res?.json().catch(() => null);
  if (!res?.ok || !answer?.success) throw new Error(answer?.message || 'That didn’t save. Try again.');
}

/** Tick it. Throws with a message worth showing if it didn't save; answers with how to take it back. */
export async function tickOff(tick: OpenTick, label: string): Promise<() => Promise<void>> {
  const today = localToday();
  switch (tick.type) {
    case 'chore': {
      const id = entryId();
      const change = (action: ChoreAction) => add({ lane: 'chores', day: today, label, body: { action } });
      change({ type: 'done', id: tick.id, date: today, entryId: id, seen: tick.seen });
      return async () => change({ type: 'undo', entryId: id });
    }
    case 'habit': {
      const log = (value: number) => {
        const action: HabitAction = { type: 'log', habitId: tick.id, date: today, value };
        add({ lane: 'habits', day: today, label, key: `log:${tick.id}:${today}`, body: { action } });
      };
      log(tick.value);
      return async () => log(tick.before);
    }
    case 'followUp': {
      const set = (done: boolean) => tickFollowUp(tick.date, tick.talkId, tick.index, done, label);
      set(true);
      return async () => set(false);
    }
    case 'study':
      await send('/api/study/plan', { action: 'eat', id: tick.id, count: 1, today });
      return () => send('/api/study/plan', { action: 'uneat', id: tick.id, today });
    case 'worklog': {
      const set = (done: boolean) => send('/api/worklog', { action: 'done', date: tick.date, ref: tick.ref, done });
      await set(true);
      return () => set(false);
    }
    case 'note': {
      const set = (done: boolean) => send('/api/quick-notes', { action: { type: 'done', ids: [tick.id], done } });
      await set(true);
      return () => set(false);
    }
  }
}
