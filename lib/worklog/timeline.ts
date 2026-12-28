import type { Dropped } from './kept';
import type { Clock, LogEntry, Todo } from './parse';

// The log as a timeline, worked out where the person is (the browser), since a written "2:15"
// means 2:15 where they are, and a page doesn't say am or pm: it's whichever is nearer to when
// it was written down. How long an entry took:
//   "9:00 drawing"         started then: runs until the next thing is started
//   "9:00-10:15 drawing"   just that long
//   "-2:15 call with Ana"  finished then: no length, and what was going on carries on around it
// Breaks aren't time worked. They pause what was going on, as does anything logged with both its
// times once it was over (a call, say): an entry written before its end was moved on to instead,
// so what came before it stopped there.

export type Span = { from: number; to: number };
export type TimedEntry = LogEntry & {
  /** When it started, or for a `point` when it was finished. */
  start: number;
  /** When it ended, if it says. */
  end?: number;
  /** Finished then, with no start given. */
  point: boolean;
  /** A break: its time isn't counted as work. */
  rest: boolean;
  /** Started, and nothing's been started since. */
  running: boolean;
  /** The time it had to itself, in pieces when something paused it. */
  parts: Span[];
  minutes: number | null;
};

/** Longer than this between two entries is a gap (lunch, the evening), not time spent. */
const LONGEST_MS = 4 * 60 * 60_000;

/**
 * When `clock` was on `date` (YYYY-MM-DD, local), choosing am or pm by whichever is nearer `near`.
 * Written down on another day, that says nothing: it's whichever is nearer the middle of a working day.
 */
export function clockOn(date: string, clock: Clock, near: number) {
  const [y, mo, d] = date.split('-').map(Number);
  const at = (h: number) => new Date(y, mo - 1, d, h, clock.m).getTime();
  if (clock.pm === true) return at((clock.h % 12) + 12);
  if (clock.pm === false) return at(clock.h % 12);
  if (clock.h > 12 || clock.h === 0) return at(clock.h);
  const morning = at(clock.h % 12);
  const afternoon = at((clock.h % 12) + 12);
  const by = new Date(near).toDateString() === new Date(y, mo - 1, d).toDateString() ? near : new Date(y, mo - 1, d, 13).getTime();
  return Math.abs(morning - by) <= Math.abs(afternoon - by) ? morning : afternoon;
}

/** When something that started at `from` ended: the first time the clock said that after it ("8:00-5:00" is 5pm). */
export function endOn(date: string, clock: Clock, from: number) {
  const near = clockOn(date, clock, from);
  const later = clock.pm === undefined && near <= from ? clockOn(date, { ...clock, pm: true }, from) : near;
  return clock.h <= 12 && later > from ? later : near;
}

/** Whether an entry's words are a break's: "Lunch", "Coffee break", and not "Lunch with the vendor". */
export const soundsLikeBreak = (text: string) => /^(?:(?:had|took|on|a|my|the|quick|short|long|coffee|tea|lunch|dinner)\s+)*(?:lunch|break|dinner|breakfast|lunchtime|coffee)\s*[.!]*$/i.test(text.trim());

const without = (parts: Span[], cut: Span) => parts.flatMap(({ from, to }) => [{ from, to: Math.min(to, cut.from) }, { from: Math.max(from, cut.to), to }].filter((part) => part.to > part.from));

/** The day's entries in the order they happened, each with the time it took. `breaks` says which are breaks where their words don't. */
export function timeline(date: string, log: LogEntry[], breaks: Record<string, boolean> = {}): TimedEntry[] {
  const all = log.map((entry): TimedEntry => {
    const point = !entry.clock && !!entry.until;
    const start = entry.clock ? clockOn(date, entry.clock, entry.at) : entry.until ? clockOn(date, entry.until, entry.at) : entry.at;
    const end = entry.clock && entry.until ? endOn(date, entry.until, start) : undefined;
    return { ...entry, start, ...(end !== undefined ? { end } : {}), point, rest: breaks[entry.anchor] ?? soundsLikeBreak(entry.text), running: false, parts: [], minutes: null };
  }).sort((a, b) => a.start - b.start);
  const counted = all.filter((entry) => !entry.struck && !entry.point);
  // Something moved on to, rather than a pause in what was going on.
  const movedOn = (entry: TimedEntry) => !entry.rest && (entry.end === undefined || entry.at < entry.end - 60_000);
  const spans = counted.map((entry, i): Span => {
    const next = () => counted.slice(i + 1).find((later) => movedOn(later) || (entry.rest && later.end === undefined))?.start ?? Infinity;
    return { from: entry.start, to: Math.max(entry.start, entry.end ?? next()) };
  });
  counted.forEach((entry, i) => {
    entry.running = entry.end === undefined && spans[i].to === Infinity;
    // Where two overlap, the time is the later one's.
    entry.parts = spans.slice(i + 1).reduce(without, [spans[i]].filter((span) => span.to > span.from))
      .filter((part) => part.to !== Infinity && (entry.end !== undefined || part.to - part.from <= LONGEST_MS));
    entry.minutes = Math.round(entry.parts.reduce((sum, part) => sum + part.to - part.from, 0) / 60_000) || null;
  });
  return all;
}

/** A time as it's written in the time column: "2:15", with am or pm only when it would be read as the other half of the day. */
function writeClock(date: string, at: number, near: number, read = clockOn) {
  const time = new Date(at);
  const clock = { h: time.getHours() % 12 || 12, m: time.getMinutes() };
  const text = `${clock.h}:${String(clock.m).padStart(2, '0')}`;
  return read(date, clock, near) === new Date(at).setSeconds(0, 0) ? text : `${text}${time.getHours() < 12 ? 'am' : 'pm'}`;
}

/** An entry's times as they're written before it: "1:55-2:15", "1:55", or "-2:15" for finished then. `near` is when it was written down. */
export function writeTimes(date: string, { from, to }: { from?: number; to?: number }, near: number) {
  const start = from === undefined ? '' : writeClock(date, from, near);
  return to === undefined ? start : `${start}-${from === undefined ? writeClock(date, to, near) : writeClock(date, to, from, endOn)}`;
}

export const formatMinutes = (minutes: number) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`);

export const formatClock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** The time worked in a day: every entry's, less the breaks. */
export const loggedMinutes = (entries: TimedEntry[]) => entries.reduce((sum, entry) => sum + (entry.rest ? 0 : entry.minutes ?? 0), 0);

/** The day's entries as a bar: from the first to the end of the last, each piece of time a part of it in percent. Null without any. */
export function daySpan(entries: TimedEntry[]) {
  const spans = entries.flatMap((entry) => entry.parts.map((part) => ({ entry, ...part })));
  if (!spans.length) return null;
  const from = Math.min(...spans.map((span) => span.from));
  const to = Math.max(...spans.map((span) => span.to));
  const share = (ms: number) => (ms / (to - from)) * 100;
  return { from, to, parts: spans.map((span) => ({ ...span, left: share(span.from - from), width: share(span.to - span.from) })) };
}

/** The time logged against each to-do, by its anchor, through the entries tied to it. */
export function todoMinutes(entries: TimedEntry[], ties: Record<string, string>) {
  const out: Record<string, number> = {};
  for (const entry of entries) {
    const todo = ties[entry.anchor];
    if (todo && !entry.struck && !entry.rest) out[todo] = (out[todo] ?? 0) + (entry.minutes ?? 0);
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
      const extra = [entry.minutes ? formatMinutes(entry.minutes) : '', entry.rest ? 'break' : entry.point ? 'finished' : '', named.get(ties[entry.anchor] ?? '') ? `for: ${named.get(ties[entry.anchor])}` : ''].filter(Boolean).join(', ');
      out.push(`- ${clock(entry.start)}: ${entry.text || '(unread writing)'}${extra ? ` (${extra})` : ''}`);
    }
    const total = loggedMinutes(entries);
    if (total) out.push('', `Logged: ${formatMinutes(total)}`);
  }
  if (kept.dropped?.length) out.push(...(live.length ? [''] : []), '### Taken off', ...kept.dropped.map((item) => `- ${item.text || '(unread writing)'}: ${item.note}`));
  return out.join('\n').trim();
}
