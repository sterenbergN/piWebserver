'use client';

import type { HabitInput } from '@/lib/habits/habits';
import { localToday } from '@/lib/habits/dates';
import type { BecameKind, QuickNote } from '@/lib/quick-notes/quick-notes';
import { parsePriority } from '@/lib/worklog/parse';
import { becamePath, choreFrom, dueWords, groceriesFrom, oneLine } from '@/lib/quick-notes/turn-into';

// Making a quick note into something else, through each feature's own API. Each answers
// with where it went, what to say, and how to take it back; a failure throws with a message.

export type Turned = {
  kind: BecameKind; path: string; text: string;
  /** Take back what was made. Missing when there was nothing new to make. */
  remove?: () => Promise<void>;
};

const newId = () => `qn${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

async function post<T>(url: string, body: unknown, failed: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Couldn’t reach the site. Check your connection and try again.'); }
  const answer = await res.json().catch(() => ({}));
  if (!res.ok || !answer.success) throw new Error(answer.message || failed);
  return answer as T;
}

async function chore(note: QuickNote): Promise<Turned> {
  const today = localToday();
  const input = choreFrom(note, today);
  const id = newId();
  const { data } = await post<{ data: { chores: { id: string }[] } }>('/api/chores', { action: { type: 'save', chore: input, newId: id }, today }, 'Couldn’t save the chore.');
  if (!data.chores.some((c) => c.id === id)) throw new Error('Couldn’t save the chore.');
  return {
    kind: 'chore', path: becamePath('chore', id),
    text: `Now a chore: ${input.name}${input.due ? `, ${input.repeat ? 'every week from' : 'due'} ${dueWords(input.due, today)}` : ''}`,
    remove: async () => { await post('/api/chores', { action: { type: 'delete', id }, today: localToday() }, 'Couldn’t remove the chore.'); },
  };
}

async function grocery(note: QuickNote): Promise<Turned> {
  const { changeGroceryList } = await import('@/lib/recipes/grocery-client');
  const items = groceriesFrom(note.text).map((text) => ({ id: newId(), text }));
  const kitchen = await changeGroceryList(items.map((item) => ({ type: 'list-item', ...item })));
  const added = items.filter((item) => kitchen.listItems.some((i) => i.id === item.id));
  const already = items.length - added.length;
  return {
    kind: 'grocery', path: becamePath('grocery', ''),
    text: !added.length ? `Already on the grocery list: ${items.map((i) => i.text).join(', ')}`
      : `On the grocery list: ${added.map((i) => i.text).join(', ')}${already ? ` (${already} already there)` : ''}`,
    remove: added.length ? async () => { await changeGroceryList(added.map(({ id }) => ({ type: 'list-item-remove', id }))); } : undefined,
  };
}

async function lookup(note: QuickNote): Promise<Turned> {
  const { skillsPost } = await import('@/components/skills/api');
  const question = oneLine(note.text, 500);
  const { id } = await skillsPost<{ id: string }>('add-inquiry', {
    question, status: 'open', context: [question.endsWith('…') ? note.text : '', note.from ? `Jotted down on ${note.from.title || note.from.path}` : 'From a quick note'].filter(Boolean).join('\n\n'),
  });
  return { kind: 'lookup', path: becamePath('lookup', id), text: `In your lookups: ${question}`, remove: async () => { await skillsPost('remove-inquiry', { inquiryId: id }); } };
}

type WorklogTodo = { text: string; done: boolean; at: number; ref: { page: string; text?: string; line?: number } };

async function worklog(note: QuickNote): Promise<Turned> {
  const date = localToday();
  const text = oneLine(note.text, 300);
  const { day } = await post<{ day: { todos: WorklogTodo[] } }>('/api/worklog', { action: 'add-todo', date, text }, 'Couldn’t write it on today’s page.');
  // The line just typed: the latest that says this (a "!" at its start goes in the margin).
  const words = parsePriority(text).rest;
  const line = day.todos.filter((t) => t.text === words && !t.done && t.ref.text).sort((a, b) => b.at - a.at)[0];
  return {
    kind: 'worklog', path: becamePath('worklog', date), text: `On today’s work log: ${text}`,
    remove: line && (async () => { await post('/api/worklog', { action: 'remove', date, ref: line.ref }, 'Couldn’t take it off the page.'); }),
  };
}

export async function habitFrom(input: HabitInput): Promise<Turned> {
  const id = newId();
  const { data } = await post<{ data: { habits: { id: string }[] } }>('/api/habits', { action: { type: 'save', habit: input, newId: id }, today: localToday() }, 'Couldn’t save the habit.');
  if (!data.habits.some((h) => h.id === id)) throw new Error('Couldn’t save the habit.');
  return {
    kind: 'habit', path: becamePath('habit', id), text: `Now a habit: ${input.name}`,
    remove: async () => { await post('/api/habits', { action: { type: 'delete', id }, today: localToday() }, 'Couldn’t remove the habit.'); },
  };
}

/** Everything but a habit, which needs its editor first. */
export const turnInto = (kind: Exclude<BecameKind, 'habit'>, note: QuickNote) => ({ chore, grocery, lookup, worklog })[kind](note);
