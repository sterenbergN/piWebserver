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

/** The day as Markdown, to paste into a stand-up, a timesheet or an email. Struck-out lines are left off. */
export function dayMarkdown(date: string, todos: Todo[], entries: TimedEntry[], clock = formatClock) {
  const out = [`## ${longDate(date)}`, ''];
  if (todos.length) {
    out.push('### To do');
    for (const todo of todos) out.push(`- [${todo.done ? 'x' : ' '}] ${todo.text || '(unread writing)'}`);
    out.push('');
  }
  const kept = entries.filter((entry) => !entry.struck);
  if (kept.length) {
    out.push('### Log');
    for (const entry of kept) out.push(`- ${clock(entry.start)}: ${entry.text || '(unread writing)'}${entry.minutes ? ` (${formatMinutes(entry.minutes)})` : ''}`);
    const total = loggedMinutes(entries);
    if (total) out.push('', `Logged: ${formatMinutes(total)}`);
  }
  return out.join('\n').trim();
}
