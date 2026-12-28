import type { Dropped } from './kept';
import type { Clock, LogEntry, Todo } from './parse';

// The log as a timeline, worked out where the person is (the browser), since a written "2:15"
// means 2:15 where they are, and a page doesn't say am or pm: it's whichever is nearer to when
// it was written down. Each entry runs until the next one starts, or to the time it gave.

export type TimedEntry = LogEntry & { start: number; minutes: number | null };

/** Longer than this between two entries is a gap (lunch, the evening), not time spent. */
const LONGEST_MS = 4 * 60 * 60_000;

/** When `clock` was on `date` (YYYY-MM-DD, local), choosing am or pm by whichever is nearer `near`. */
export function clockOn(date: string, clock: Clock, near: number) {
  const [y, mo, d] = date.split('-').map(Number);
  const at = (h: number) => new Date(y, mo - 1, d, h, clock.m).getTime();
  if (clock.pm === true) return at((clock.h % 12) + 12);
  if (clock.pm === false) return at(clock.h % 12);
  if (clock.h > 12 || clock.h === 0) return at(clock.h);
  const morning = at(clock.h % 12);
  const afternoon = at((clock.h % 12) + 12);
  return Math.abs(morning - near) <= Math.abs(afternoon - near) ? morning : afternoon;
}

export function timeline(date: string, log: LogEntry[]): TimedEntry[] {
  const live = log.map((entry) => ({ ...entry, start: entry.clock ? clockOn(date, entry.clock, entry.at) : entry.at }));
  const counted = live.filter((entry) => !entry.struck);
  return live.map((entry) => {
    let minutes: number | null = null;
    if (!entry.struck) {
      const end = entry.until
        ? clockOn(date, entry.until, entry.start)
        : counted[counted.indexOf(entry) + 1]?.start;
      if (end !== undefined && end > entry.start && end - entry.start <= LONGEST_MS) minutes = Math.round((end - entry.start) / 60_000);
    }
    return { ...entry, minutes };
  });
}

export const formatMinutes = (minutes: number) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`);

export const formatClock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** The time logged in a day: every entry's span added up. */
export const loggedMinutes = (entries: TimedEntry[]) => entries.reduce((sum, entry) => sum + (entry.minutes ?? 0), 0);

/** The day's entries as a bar: from the first to the end of the last, each a part of it in percent. Null without any lengths. */
export function daySpan(entries: TimedEntry[]) {
  const timed = entries.filter((entry) => entry.minutes);
  if (!timed.length) return null;
  const endOf = (entry: TimedEntry) => entry.start + entry.minutes! * 60_000;
  const from = Math.min(...timed.map((entry) => entry.start));
  const to = Math.max(...timed.map(endOf));
  const part = (ms: number) => (ms / (to - from)) * 100;
  return { from, to, parts: timed.map((entry) => ({ entry, left: part(entry.start - from), width: part(entry.minutes! * 60_000) })) };
}

/** The time logged against each to-do, by its anchor, through the entries tied to it. */
export function todoMinutes(entries: TimedEntry[], ties: Record<string, string>) {
  const out: Record<string, number> = {};
  for (const entry of entries) {
    const todo = ties[entry.anchor];
    if (todo && !entry.struck) out[todo] = (out[todo] ?? 0) + (entry.minutes ?? 0);
  }
  return out;
}

const shortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** The to-dos that matter most first, otherwise as they are on the page. */
export const byPriority = (todos: Todo[]) => [...todos].sort((a, b) => b.priority - a.priority);

/** The day as Markdown, to paste into a stand-up, a timesheet or an email. Struck-out lines are left off. */
export function dayMarkdown(date: string, todos: Todo[], entries: TimedEntry[], ties: Record<string, string> = {}, clock = formatClock, kept: { notes?: Record<string, string>; dropped?: Dropped[] } = {}) {
  const out = [`## ${longDate(date)}`, ''];
  const spent = todoMinutes(entries, ties);
  const named = new Map(todos.map((todo) => [todo.anchor, todo.text]));
  if (todos.length) {
    out.push('### To do');
    for (const todo of todos) {
      const mark = todo.done ? 'x' : todo.moved ? '>' : ' ';
      const extra = [spent[todo.anchor] ? formatMinutes(spent[todo.anchor]) : '', todo.movedTo && !todo.done ? `moved to ${shortDate(todo.movedTo)}` : ''].filter(Boolean).join(', ');
      out.push(`- [${mark}] ${todo.priority ? `${'!'.repeat(todo.priority)} ` : ''}${todo.text || '(unread writing)'}${extra ? ` (${extra})` : ''}`);
      if (kept.notes?.[todo.anchor]) out.push(`  - ${kept.notes[todo.anchor]}`);
    }
    out.push('');
  }
  const live = entries.filter((entry) => !entry.struck);
  if (live.length) {
    out.push('### Log');
    for (const entry of live) {
      const extra = [entry.minutes ? formatMinutes(entry.minutes) : '', named.get(ties[entry.anchor] ?? '') ? `for: ${named.get(ties[entry.anchor])}` : ''].filter(Boolean).join(', ');
      out.push(`- ${clock(entry.start)}: ${entry.text || '(unread writing)'}${extra ? ` (${extra})` : ''}`);
    }
    const total = loggedMinutes(entries);
    if (total) out.push('', `Logged: ${formatMinutes(total)}`);
  }
  if (kept.dropped?.length) out.push(...(live.length ? [''] : []), '### Taken off', ...kept.dropped.map((item) => `- ${item.text || '(unread writing)'}: ${item.note}`));
  return out.join('\n').trim();
}
