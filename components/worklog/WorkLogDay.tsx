'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { addDays, dayOfWeek, eachDay, localToday, weekStart } from '@/lib/habits/dates';
import type { Clock, ItemRef, LogEntry, Priority, Todo } from '@/lib/worklog/parse';
import { EVERY, type Every, type RepeatNow } from '@/lib/worklog/repeats';
import type { Removed, WorklogDay } from '@/lib/worklog/store';
import { byPriority, dayMarkdown, daySpan, formatClock, formatMinutes, loggedMinutes, longDate, timeline, todoMinutes, writeTimes, type TimedEntry } from '@/lib/worklog/timeline';
import { entryToLog, LOG_KINDS, LogKindPick, TimesEdit, type LogKind, type Took } from './WorkLogTimes';
import { EverySelect, RepeatSheet, UpNext } from './WorkLogRepeats';
import './worklog.css';

// A day of the work log, formatted: the to-dos with their ticks, and the log as a timeline with
// how long each thing took. It's all read off the handwritten pages in Notes, and what's done
// here (a to-do typed in, a tick, a move to another day, a correction, a line removed) goes back
// onto those pages. Which entries were for which to-do, notes, and to-dos that come round again
// have no place on the paper, so they're kept apart (lib/worklog/kept.ts).

type Status = 'loading' | 'ready' | 'signed-out' | 'error';

const refKey = (ref: ItemRef) => ('ink' in ref ? `${ref.page}:ink:${ref.ink}` : `${ref.page}:text:${ref.text}:${ref.line}`);
const asWritten = (clock: Clock) => `${clock.h}:${String(clock.m).padStart(2, '0')}${clock.pm === true ? 'pm' : clock.pm === false ? 'am' : ''}`;
/** The line as it reads on the page, time and all, to correct. */
const lineOf = (item: Todo | LogEntry) => {
  if ('bangs' in item) return `${item.bangs.words ? `${'!'.repeat(item.priority)} ` : ''}${item.text}`;
  return item.clock || item.until ? `${item.clock ? asWritten(item.clock) : ''}${item.until ? `-${asWritten(item.until)}` : ''} ${item.text}` : item.text;
};
const PRIORITY = ['', 'Important', 'Do first'] as const;
/** What the "!" button does next: "!", then "!!", then back to nothing. */
const nextPriority = (priority: Priority) => ((priority + 1) % 3) as Priority;
const shortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
/** The next weekday after `date`: where "Next work day" puts a to-do. */
const nextWorkDay = (date: string) => {
  let next = addDays(date, 1);
  while (dayOfWeek(next) === 0 || dayOfWeek(next) === 6) next = addDays(next, 1);
  return next;
};

async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/worklog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({})) as { success?: boolean; message?: string; day?: WorklogDay; page?: { notebook: string; page: string }; carried?: number; removed?: Removed[]; put?: number; repeats?: RepeatNow[] };
  if (!res.ok || !out.success) throw new Error(out.message || 'That didn’t save. Try again.');
  return out;
}

const notesHref = (notebook: string, page: string, date: string) =>
  `/notes?notebook=${encodeURIComponent(notebook)}&page=${encodeURIComponent(page)}&from=${encodeURIComponent(`/worklog?date=${date}`)}`;

export default function WorkLogDay({ date, onDate, compact = false, beforeLoad, onChanged, onPage, onMorePage }: {
  date: string;
  /** Moving to another day; without it there's no way to (Notes shows the page's own day). */
  onDate?: (date: string) => void;
  /** Beside the page in Notes: no button to go and write. */
  compact?: boolean;
  /** Notes sends its writing up first, so what's read is what's on the page. */
  beforeLoad?: () => Promise<unknown>;
  /** Something here changed the pages: Notes fetches them, so the page beside the panel shows it at once. */
  onChanged?: () => void;
  /** In Notes: go to one of the day's pages there, rather than opening Notes. */
  onPage?: (page: string) => void;
  /** In Notes: add the day's next page there, where it shows at once (one made here would wait for a sync). */
  onMorePage?: () => void;
}) {
  const [day, setDay] = useState<WorklogDay | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [todoText, setTodoText] = useState('');
  const [logText, setLogText] = useState('');
  const [logFor, setLogFor] = useState('');
  const [logKind, setLogKind] = useState<LogKind>('start');
  const [took, setTook] = useState<Took>('');
  /** The entry whose times are being put right. */
  const [timing, setTiming] = useState<string | null>(null);
  /** How often the to-do being typed comes round; "" is just the once. */
  const [every, setEvery] = useState<Every | ''>('');
  const [repeats, setRepeats] = useState<RepeatNow[]>([]);
  const [managing, setManaging] = useState(false);
  /** The to-do whose note is being written; `asked` when they went to it, rather than it being offered on a tick. */
  const [noting, setNoting] = useState<{ anchor: string; asked: boolean } | null>(null);
  /** What was just taken off, while there's a chance to say why. */
  const [gone, setGone] = useState<{ anchor: string; kind: 'todo' | 'log'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [today, setToday] = useState('');
  /** Every day with a page, newest first. Kept while another day loads, so the week strip holds still. */
  const [loggedDays, setLoggedDays] = useState<string[]>([]);
  const toast = useToast();
  const polls = useRef(0);
  const wanted = useRef(date);
  wanted.current = date;
  /** The day whose repeating to-dos have been asked for, so a failure isn't tried over and over. */
  const askedDue = useRef('');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setStatus((held) => (held === 'ready' ? held : 'loading'));
    try {
      if (beforeLoad) await beforeLoad().catch(() => {});
      const res = await fetch(`/api/worklog?date=${date}`, { cache: 'no-store' });
      if (res.status === 401) { setStatus('signed-out'); return; }
      const body = await res.json().catch(() => ({})) as { success?: boolean; day?: WorklogDay; message?: string };
      if (!res.ok || !body.success || !body.day) throw new Error(body.message || 'The work log couldn’t be reached.');
      if (wanted.current !== date) return;
      setDay(body.day);
      setLoggedDays(body.day.days);
      setStatus('ready');
    } catch (error) {
      if (quiet) return;
      setProblem(error instanceof Error ? error.message : 'The work log couldn’t be reached.');
      setStatus('error');
    }
  }, [date, beforeLoad]);

  const loadRepeats = useCallback(async () => {
    const res = await fetch(`/api/worklog?date=${date}&repeats=1`, { cache: 'no-store' }).catch(() => null);
    const body = await res?.json().catch(() => null) as { success?: boolean; repeats?: RepeatNow[] } | null;
    if (body?.success && body.repeats && wanted.current === date) setRepeats(body.repeats);
  }, [date]);

  useEffect(() => {
    setToday(localToday());
    setDay(null);
    setMoving(null);
    setTiming(null);
    setNoting(null);
    setGone(null);
    setLogFor('');
    polls.current = 0;
    askedDue.current = '';
    void load();
    void loadRepeats();
  }, [load, loadRepeats]);

  // New writing is being read: look again shortly, for a couple of minutes at most.
  useEffect(() => {
    if (!day?.reading || polls.current > 40) return;
    const t = setTimeout(() => { polls.current += 1; void load(true); }, 3000);
    return () => clearTimeout(t);
  }, [day, load]);

  // Coming back to the tab (from writing in Notes): look again.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') { polls.current = 0; void load(true); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  /** A change's answer, unless they've gone to another day since. */
  const show = (next?: WorklogDay) => {
    onChanged?.();
    if (!next || next.date !== wanted.current) return;
    setDay(next);
    setLoggedDays(next.days);
    polls.current = 0;
  };
  const change = async (body: Record<string, unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      const out = await call({ date, ...body });
      show(out.day);
      return out;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t save.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  // Today's daily and monthly to-dos go onto its page the first time it's looked at.
  const due = !!day?.due && day.date === date && date === today;
  useEffect(() => {
    if (!due || askedDue.current === date) return;
    askedDue.current = date;
    void change({ action: 'due' }).then(() => loadRepeats());
  }, [due, date]);

  /** A change to the to-dos that come round again: the day may have changed, and the list has. */
  const changeRepeats = async (body: Record<string, unknown>) => {
    askedDue.current = '';
    const out = await change(body);
    await loadRepeats();
    return out;
  };
  const stopRepeating = async (repeat: RepeatNow) => {
    if (!await changeRepeats({ action: 'repeat-remove', id: repeat.id })) return;
    const { text, every: often, last, priority } = repeat;
    toast.show(`“${text}” won’t come round again.`, {
      action: { label: 'Undo', run: () => void changeRepeats({ action: 'repeat-add', text: `${'!'.repeat(priority ?? 0)} ${text}`, every: often, last }) },
    });
  };

  const entries = day ? timeline(date, day.log, day.breaks) : [];

  const goToPage = (notebook: string, page: string) => {
    if (onPage) onPage(page);
    else window.location.assign(notesHref(notebook, page, date));
  };
  const write = async (action: 'open' | 'more-page') => {
    if (action === 'more-page' && onMorePage) { onMorePage(); return; }
    const out = await change({ action });
    if (out?.page) goToPage(out.page.notebook, out.page.page);
  };

  const copy = async () => {
    if (!day) return;
    try {
      await navigator.clipboard.writeText(dayMarkdown(date, byPriority(day.todos), timeline(date, day.log, day.breaks), day.ties, undefined, day));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setProblem('Copying isn’t allowed here.');
    }
  };

  const addTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = todoText.trim();
    if (!text) return;
    if (!every) {
      if (await change({ action: 'add-todo', text })) setTodoText('');
      return;
    }
    if (!await changeRepeats({ action: 'repeat-add', text, every })) return;
    setTodoText('');
    setEvery('');
    toast.show(every === 'whenever' ? 'Kept for when there’s time.' : `Comes round ${EVERY[every].label.toLowerCase().replace('mon to fri', 'Monday to Friday')}.`);
  };
  const tickOff = async (todo: Todo, done: boolean) => {
    const out = await change({ action: 'done', ref: todo.ref, done });
    if (out) setNoting(done ? { anchor: todo.anchor, asked: false } : null);
  };
  const addLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = logText.trim();
    if (!text && logKind !== 'rest') return;
    // Today's entries are for now; another day's go without a time unless one is typed.
    const { problem: unclear, ...entry } = entryToLog({ text, kind: logKind, took, date, isToday: date === today, entries, now: Date.now() });
    if (unclear) { setProblem(unclear); return; }
    if (await change({ action: 'add-log', ...entry, todo: (logKind !== 'rest' && logFor) || null })) {
      // Each entry picks its own to-do: one left set ties the next entry without asking.
      setLogText('');
      setLogFor('');
      setLogKind('start');
      setTook('');
    }
  };
  /** What's going on now has finished (at least a minute after it started). */
  const finish = (entry: TimedEntry) => {
    const from = new Date(entry.start).setSeconds(0, 0);
    const to = Math.max(new Date().setSeconds(0, 0), from + 60_000);
    void change({ action: 'times', ref: entry.ref, clock: writeTimes(date, { from, to }, entry.at) });
  };
  const move = async (todo: Todo, to: string) => {
    if (!to || to === date) return;
    if (await change({ action: 'move', ref: todo.ref, to })) setMoving(null);
  };

  /** Take a line off its page, with a moment to put it back. `from` is its day, when that isn't the one shown. */
  const remove = async (item: { ref: ItemRef; text: string; anchor: string }, kind: 'todo' | 'log', from = date) => {
    const out = await change({ action: 'remove', date: from, ref: item.ref, view: date });
    const { removed } = out ?? {};
    if (!removed) return;
    if (wanted.current === date) setGone({ anchor: item.anchor, kind, text: item.text });
    toast.show(item.text ? `Removed “${item.text.length > 60 ? `${item.text.slice(0, 59)}…` : item.text}”.` : 'Removed.', {
      action: {
        label: 'Undo',
        run: () => {
          setGone(null);
          call({ action: 'restore', date: from, removed, anchor: item.anchor, view: wanted.current }).then((back) => show(back.day))
            .catch((error) => toast.show(error instanceof Error ? error.message : 'That couldn’t be put back.'));
        },
      },
    });
  };

  if (status === 'signed-out') {
    return (
      <div className="wl-card wl-empty">
        <p>The work log is kept on your account, in Notes. Sign in to start one.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
      </div>
    );
  }

  const todos = byPriority(day?.todos ?? []);
  // A to-do moved to another day is that day's business now.
  const counted = day?.todos.filter((todo) => todo.done || !todo.movedTo) ?? [];
  const done = counted.filter((todo) => todo.done).length;
  const total = loggedMinutes(entries);
  const running = date === today ? entries.filter((entry) => entry.running).pop() : undefined;
  const span = daySpan(entries);
  const logged = new Set(loggedDays);
  const spent = day ? todoMinutes(entries, day.ties) : {};
  const empty = !!day && !day.todos.length && !day.log.length;
  const named = todos.filter((todo) => todo.text);
  const lastPage = day?.pages[day.pages.length - 1];

  // Each to-do with time against it gets a colour, shared by its row, its entries and the bar.
  // There are eight; any past that stay grey, since a colour used twice would mislead.
  const coloured = day?.todos.filter((todo) => entries.some((entry) => day.ties[entry.anchor] === todo.anchor)).map((todo) => todo.anchor) ?? [];
  const tint = (anchor?: string): React.CSSProperties | undefined => {
    const at = anchor ? coloured.indexOf(anchor) : -1;
    return at >= 0 && at < 8 ? { background: `var(--habit-${at + 1})` } : undefined;
  };

  const removeButton = (item: { ref: ItemRef; text: string; anchor: string }, kind: 'todo' | 'log', from?: string) => (
    <button type="button" className="wl-icon is-remove" title="Remove it" aria-label={`Remove “${item.text || 'unread writing'}”`} disabled={busy} onClick={() => void remove(item, kind, from)}>×</button>
  );

  const priorityButton = (todo: Todo, className: string) => {
    const next = nextPriority(todo.priority);
    return (
      <button type="button" className={className} data-level={todo.priority || undefined} disabled={busy} onClick={() => void change({ action: 'priority', ref: todo.ref, priority: next })}
        title={todo.priority ? `${PRIORITY[todo.priority]}. Tap for ${next ? `“${PRIORITY[next].toLowerCase()}”` : 'normal'}` : 'Mark it important (twice for “do first”)'}
        aria-label={`“${todo.text || 'unread writing'}”: ${PRIORITY[todo.priority] || 'normal'}. Make it ${PRIORITY[next].toLowerCase() || 'normal'}`}>
        {'!'.repeat(todo.priority || 1)}
      </button>
    );
  };

  const writeNote = (todo: Todo) => setNoting({ anchor: todo.anchor, asked: true });
  /** Under a to-do: its note, or the box to write one in. */
  const noteOf = (todo: Todo) => {
    const note = day?.notes[todo.anchor] ?? '';
    if (noting?.anchor === todo.anchor) {
      return (
        <EditLine key={todo.anchor} className="wl-edit is-note" label="Note" placeholder="Add a note (optional)" initial={note} focus={noting.asked} max={500}
          onDone={(text) => {
            setNoting((held) => (held?.anchor === todo.anchor ? null : held));
            if (text !== null && text !== note) void change({ action: 'note', anchor: todo.anchor, text });
          }} />
      );
    }
    return note ? <button type="button" className="wl-note" title="Change the note" onClick={() => writeNote(todo)}>{note}</button> : null;
  };

  /** Just taken off: a line to say why. And what was taken off with a reason, kept with the day. */
  const takenOff = (kind: 'todo' | 'log') => {
    const kept = day?.dropped.filter((item) => item.kind === kind) ?? [];
    return (
      <>
        {gone?.kind === kind && (
          <div className="wl-gone">
            <span>Took off “{gone.text || 'unread writing'}”.</span>
            <EditLine key={gone.anchor} className="wl-edit is-note" label="Why it was taken off" placeholder="Why? (optional)" initial="" focus={false} max={500}
              onDone={(note) => {
                setGone((held) => (held?.anchor === gone.anchor ? null : held));
                if (note) void change({ action: 'drop-note', anchor: gone.anchor, kind, text: gone.text, note });
              }} />
          </div>
        )}
        {kept.length > 0 && (
          <div className="wl-dropped">
            <h4>Taken off</h4>
            <ul>
              {kept.map((item) => (
                <li key={item.anchor}>
                  <span><s>{item.text || 'Unread writing'}</s> {item.note}</span>
                  <button type="button" className="wl-icon is-remove" title="Forget this" aria-label={`Forget that “${item.text || 'unread writing'}” was taken off`} disabled={busy}
                    onClick={() => void change({ action: 'drop-note', anchor: item.anchor, note: '' }).then((out) => {
                      if (out) toast.show('Forgotten.', { action: { label: 'Undo', run: () => void change({ action: 'drop-note', ...item }) } });
                    })}>×</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    );
  };

  const editBox = (item: Todo | LogEntry) => (
    <EditLine
      initial={lineOf(item)}
      onDone={(text) => {
        setEditing(null);
        if (text === null || text === lineOf(item)) return;
        // Emptied: they want it gone, not left as a blank line.
        void (text ? change({ action: 'fix', ref: item.ref, text }) : remove(item, 'bangs' in item ? 'todo' : 'log'));
      }}
    />
  );

  const tieSelect = (value: string, onChange: (todo: string) => void, label: string) => (
    <select className={`wl-tie${value ? ' is-set' : ''}`} value={value} aria-label={label} disabled={busy} onChange={(e) => onChange(e.target.value)}>
      <option value="">{value ? 'No to-do' : 'For a to-do…'}</option>
      {named.map((todo, i) => <option key={todo.anchor} value={todo.anchor}>{i + 1}. {todo.text}</option>)}
    </select>
  );

  const pagesNav = day && day.notebook && day.pages.length > 0 && (
    <nav className="wl-pages" aria-label="This day’s pages">
      <span className="wl-quiet">{compact ? (day.pages.length === 1 ? 'Page' : 'Pages') : 'On paper'}</span>
      {day.pages.map((page, i) => (
        <button key={page.id} type="button" className={`wl-page-chip${page.full.log ? ' is-full' : ''}`} title={`Page ${page.number} of the notebook${page.full.log ? ': its log is full' : ''}`}
          onClick={() => goToPage(day.notebook!, page.id)}>
          {i === 0 ? 'Day page' : `Page ${i + 1}`}{page.full.log ? ' · full' : ''}
        </button>
      ))}
      <button type="button" className={`wl-page-chip is-new${lastPage?.full.log || lastPage?.full.todo ? ' is-urgent' : ''}`} disabled={busy} onClick={() => void write('more-page')}
        title="Carry the day on over another page, headed with the day">
        + Page {day.pages.length + 1}
      </button>
    </nav>
  );

  return (
    <div className={`wl${compact ? ' is-compact' : ''}`}>
      <header className="wl-head">
        <div className="wl-date">
          <h2>{longDate(date)}</h2>
          {onDate && today && date !== today && <button type="button" className="wl-pill" onClick={() => onDate(today)}>Back to today</button>}
        </div>
        <div className="wl-actions">
          {day && !empty && <button type="button" className="wl-pill" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy as text'}</button>}
          {!compact && <button type="button" className="btn btn-primary wl-write" disabled={busy} onClick={() => void write('open')}><span aria-hidden>✏️</span> {day?.pages.length ? 'Write on the page' : 'Start the page'}</button>}
        </div>
      </header>

      {onDate && (
        <div className="wl-week" role="group" aria-label="Go to another day">
          <button type="button" className="wl-step" aria-label="The week before" onClick={() => onDate(addDays(date, -7))}>‹</button>
          {eachDay(weekStart(date), addDays(weekStart(date), 6)).map((d) => (
            <button key={d} type="button" className={`wl-day${d === today ? ' is-today' : ''}${logged.has(d) ? ' has-log' : ''}`} aria-current={d === date ? 'date' : undefined}
              aria-label={`${longDate(d)}${logged.has(d) ? ', has a log' : ''}`} onClick={() => { if (d !== date) onDate(d); }}>
              <span>{new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <strong>{Number(d.slice(8))}</strong>
            </button>
          ))}
          <button type="button" className="wl-step" aria-label="The week after" onClick={() => onDate(addDays(date, 7))}>›</button>
          {loggedDays.length > 0 && (
            <select className="wl-jump" aria-label="Go to a day with a log" value="" onChange={(e) => e.target.value && onDate(e.target.value)}>
              <option value="">Older days…</option>
              {loggedDays.map((d) => <option key={d} value={d}>{longDate(d)}{d.slice(0, 4) !== today.slice(0, 4) ? `, ${d.slice(0, 4)}` : ''}</option>)}
            </select>
          )}
        </div>
      )}

      {problem && status !== 'error' && <p className="wl-alert" role="alert">{problem}</p>}
      {status === 'loading' && <p className="wl-quiet">Opening the log…</p>}
      {status === 'error' && <p className="wl-alert" role="alert">{problem} <button type="button" className="wl-link" onClick={() => void load()}>Try again</button></p>}

      {compact && pagesNav}

      {day && (
        <>
          {day.carry && (
            <section className="wl-carry" aria-label="Left unfinished">
              <div className="wl-carry-head">
                <span>Left unfinished on {shortDate(day.carry.from)}</span>
                <button type="button" className="wl-pill" disabled={busy} onClick={() => void change({ action: 'carry' })}>{day.carry.todos.length === 1 ? 'Bring it over' : `Bring all ${day.carry.todos.length} over`}</button>
              </div>
              <ul>
                {day.carry.todos.map((todo) => (
                  <li key={refKey(todo.ref)}>
                    <span>{todo.priority > 0 && <b className="wl-bang" data-level={todo.priority}>{'!'.repeat(todo.priority)}</b>}{todo.text}</span>
                    {day.carry!.todos.length > 1 && <button type="button" className="wl-link" disabled={busy} aria-label={`Bring “${todo.text}” over`} onClick={() => void change({ action: 'move', date: day.carry!.from, ref: todo.ref, to: date, view: date })}>Bring over</button>}
                    {removeButton(todo, 'todo', day.carry!.from)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="wl-cols">
            <section className="wl-card" aria-label="To do">
              <div className="wl-card-head">
                <h3>To do</h3>
                {counted.length > 0 && <span className="wl-count">{done === counted.length ? 'All done' : `${done} of ${counted.length} done`}</span>}
              </div>
              {counted.length > 0 && <div className="wl-progress" aria-hidden><span style={{ width: `${(done / counted.length) * 100}%` }} /></div>}
              {todos.length ? (
                <ul className="wl-todos">
                  {todos.map((todo) => {
                    const key = refKey(todo.ref);
                    const open = !todo.done && !todo.movedTo;
                    return (
                      <li key={key} className={`wl-todo${todo.done ? ' is-done' : ''}${todo.moved && !todo.done ? ' is-moved' : ''}`}>
                        {todo.moved && !todo.done ? (
                          <span className="wl-moved-mark" title="Moved to another day" aria-hidden>›</span>
                        ) : (
                          <input type="checkbox" className="wl-check" checked={todo.done} disabled={busy}
                            aria-label={todo.done ? `Untick “${todo.text}”` : `Tick off “${todo.text}”`}
                            onChange={(e) => void tickOff(todo, e.target.checked)} />
                        )}
                        {todo.priority > 0 && priorityButton(todo, 'wl-bang')}
                        <div className="wl-body">
                          {editing === key ? editBox(todo) : (
                            <button type="button" className={`wl-text${todo.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                              {todo.text || 'Writing that couldn’t be read: tap to type it'}
                            </button>
                          )}
                          <span className="wl-meta">
                            {spent[todo.anchor] > 0 && <span className="wl-spent"><i className="wl-dot" style={tint(todo.anchor)} aria-hidden />{formatMinutes(spent[todo.anchor])} logged</span>}
                            {todo.done && todo.doneAt && <span>done {formatClock(todo.doneAt)}</span>}
                            {todo.done && !day.notes[todo.anchor] && noting?.anchor !== todo.anchor && <button type="button" className="wl-link" onClick={() => writeNote(todo)}>Add a note</button>}
                            {todo.movedTo && !todo.done && (onDate
                              ? <button type="button" className="wl-link" onClick={() => onDate(todo.movedTo!)}>moved to {shortDate(todo.movedTo)}</button>
                              : <span>moved to {shortDate(todo.movedTo)}</span>)}
                            {todo.moved && !todo.movedTo && !todo.done && <span>put off</span>}
                          </span>
                          {noteOf(todo)}
                          {moving === key && (
                            <div className="wl-move" role="group" aria-label="Move it to another day">
                              <button type="button" className="wl-pill" disabled={busy} onClick={() => void move(todo, addDays(date, 1))}>Tomorrow</button>
                              {nextWorkDay(date) !== addDays(date, 1) && <button type="button" className="wl-pill" disabled={busy} onClick={() => void move(todo, nextWorkDay(date))}>{shortDate(nextWorkDay(date))}</button>}
                              <input type="date" className="wl-date-pick" aria-label="Another day" min={addDays(date, 1)} disabled={busy} onChange={(e) => void move(todo, e.target.value)} />
                              <button type="button" className="wl-link" onClick={() => setMoving(null)}>Cancel</button>
                            </div>
                          )}
                        </div>
                        {editing !== key && moving !== key && (
                          <span className="wl-tools">
                            {open && !todo.priority && priorityButton(todo, 'wl-icon is-bang')}
                            {(open || (todo.moved && !todo.movedTo && !todo.done)) && todo.text && (
                              <button type="button" className="wl-icon" title="Move it to another day" aria-label={`Move “${todo.text}” to another day`} onClick={() => setMoving(key)}>→</button>
                            )}
                            {removeButton(todo, 'todo')}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="wl-quiet">{compact ? 'Write to-dos on the lines with tick boxes.' : 'Nothing yet. Write them on the page’s to-do lines, or type one here.'}</p>}
              {takenOff('todo')}
              <form className="wl-add is-todo" onSubmit={(e) => void addTodo(e)}>
                <input type="text" value={todoText} maxLength={300} placeholder="Add a to-do" aria-label="Add a to-do" onChange={(e) => setTodoText(e.target.value)} />
                <EverySelect value={every} onChange={setEvery} once label="How often it comes round" disabled={busy} />
                <button type="submit" className="wl-pill" disabled={busy || !todoText.trim()}>Add</button>
              </form>
              <UpNext repeats={repeats} todos={day.todos} isToday={date === today} busy={busy} onOpen={() => setManaging(true)} onPut={(repeat) => void changeRepeats({ action: 'repeat-put', id: repeat.id })} />
            </section>

            <section className="wl-card" aria-label="Log">
              <div className="wl-card-head">
                <h3>Log</h3>
                {total > 0 && <span className="wl-count">{formatMinutes(total)} logged</span>}
              </div>
              {span && (
                <div className="wl-span-bar" role="img" aria-label={`From ${formatClock(span.from)} to ${formatClock(span.to)}, ${formatMinutes(total)} logged`}>
                  <div>
                    {span.parts.map((part) => (
                      <span key={`${part.entry.anchor}:${part.from}`} className={part.entry.rest ? 'is-rest' : undefined} style={{ left: `${part.left}%`, width: `${part.width}%`, ...(part.entry.rest ? {} : tint(day.ties[part.entry.anchor])) }}
                        title={`${formatClock(part.from)} to ${formatClock(part.to)}: ${part.entry.text}${part.entry.rest ? ' (break)' : ''}`} />
                    ))}
                  </div>
                  <small>{formatClock(span.from)}</small><small>{formatClock(span.to)}</small>
                </div>
              )}
              {entries.length ? (
                <ol className="wl-log">
                  {entries.map((entry) => {
                    const key = refKey(entry.ref);
                    const tied = day.ties[entry.anchor] ?? '';
                    return (
                      <li key={key} className={`wl-entry${entry.struck ? ' is-struck' : ''}${entry.rest ? ' is-rest' : ''}`}>
                        <button type="button" className={`wl-when${entry.clock || entry.until ? '' : ' is-written'}`} title={`${entry.clock || entry.until ? 'The time on the page' : 'When you wrote it'}. Tap to change it`} onClick={() => { setEditing(null); setTiming(timing === key ? null : key); }}>
                          <time dateTime={new Date(entry.start).toISOString()}>{formatClock(entry.start)}</time>
                          {entry.point ? <small>finished</small> : entry.end !== undefined ? <small>to {formatClock(entry.end)}</small> : null}
                        </button>
                        <i className="wl-dot" style={tint(tied)} aria-hidden />
                        <div className="wl-body">
                          {editing === key ? editBox(entry) : (
                            <button type="button" className={`wl-text${entry.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                              {entry.text || 'Writing that couldn’t be read: tap to type it'}
                            </button>
                          )}
                          {timing === key && (
                            <TimesEdit entry={entry} date={date} busy={busy} onCancel={() => setTiming(null)}
                              onSave={(clock, rest) => void change({ action: 'times', ref: entry.ref, clock, ...(rest === entry.rest ? {} : { rest }) }).then((out) => { if (out) setTiming(null); })} />
                          )}
                          {running === entry && timing !== key && <button type="button" className="wl-link wl-finish" disabled={busy} onClick={() => finish(entry)}>{entry.rest ? 'End the break' : 'Finish now'}</button>}
                          {named.length > 0 && !entry.struck && !entry.rest && tieSelect(tied, (todo) => void change({ action: 'tie', entry: entry.anchor, todo: todo || null }), 'Which to-do this was for')}
                        </div>
                        {entry.minutes !== null && <span className="wl-span" title={entry.end === undefined ? 'Until you started something else' : undefined}>{formatMinutes(entry.minutes)}{entry.rest ? ' break' : ''}</span>}
                        {editing !== key && <span className="wl-tools">{removeButton(entry, 'log')}</span>}
                      </li>
                    );
                  })}
                </ol>
              ) : <p className="wl-quiet">{compact ? 'Write what you do on the log lines. The time is written in for you.' : 'Nothing logged. Write what you’re doing on the log lines as you go: Notes writes the time in beside it, or write one yourself: “9:30 standup”, “9:30-10:15 standup”, or “-10:15 standup” for when it finished.'}</p>}
              {takenOff('log')}
              <form className="wl-add is-log" onSubmit={(e) => void addLog(e)}>
                <input type="text" value={logText} maxLength={300} placeholder={date === today || logKind !== 'start' ? LOG_KINDS[logKind].ask : 'Add an entry (start it with a time)'} aria-label="Add a log entry" onChange={(e) => setLogText(e.target.value)} />
                <button type="submit" className="wl-pill" disabled={busy || (!logText.trim() && logKind !== 'rest')}>Log</button>
                <div className="wl-log-opts">
                  <LogKindPick kind={logKind} took={took} onKind={(kind) => { setLogKind(kind); setTook(''); }} onTook={setTook} disabled={busy} />
                  {named.length > 0 && logKind !== 'rest' && tieSelect(logFor, setLogFor, 'Which to-do it’s for')}
                </div>
              </form>
            </section>
          </div>

          {day.reading && <p className="wl-quiet wl-reading">Reading your handwriting…</p>}
          {day.reader.state === 'unavailable' && <p className="wl-alert">Handwriting can’t be read right now{day.reader.problem ? ` (${day.reader.problem})` : ''}. Typed items still show.</p>}
          {!compact && empty && !day.pages.length && (
            <p className="wl-quiet">Each day gets a page in the Work log notebook in Notes: to-dos with tick boxes at the top, the log underneath, and more pages for the day when it fills up. Write on it with your pencil; it shows up here as text.</p>
          )}
          {!compact && pagesNav}
          {managing && (
            <RepeatSheet repeats={repeats} busy={busy} onClose={() => setManaging(false)} onRemove={(repeat) => void stopRepeating(repeat)}
              onChange={(id, next) => void changeRepeats({ action: 'repeat-change', id, ...next })} />
          )}
        </>
      )}
    </div>
  );
}

function EditLine({ initial, onDone, className = 'wl-edit', label = 'Correct the line', placeholder, focus = true, max = 300 }: {
  initial: string; onDone: (text: string | null) => void; className?: string; label?: string; placeholder?: string;
  /** Off when it's only being offered: no keyboard jumping up on a phone. */
  focus?: boolean; max?: number;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  // Enter ends it, and so does the blur that follows as it goes: only the first counts.
  const finished = useRef(false);
  const finish = (text: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(text);
  };
  useEffect(() => {
    if (!focus) return;
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      type="text"
      className={className}
      value={value}
      maxLength={max}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(value.trim()); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }}
    />
  );
}
