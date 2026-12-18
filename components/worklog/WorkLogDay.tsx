'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays, dayOfWeek, localToday } from '@/lib/habits/dates';
import type { Clock, ItemRef, LogEntry, Todo } from '@/lib/worklog/parse';
import type { WorklogDay } from '@/lib/worklog/store';
import { dayMarkdown, formatClock, formatMinutes, loggedMinutes, longDate, timeline, todoMinutes } from '@/lib/worklog/timeline';
import './worklog.css';

// A day of the work log, formatted: the to-dos with their ticks, and the log as a timeline with
// how long each thing took. It's all read off the handwritten pages in Notes, and what's done
// here (a to-do typed in, a tick, a move to another day, a correction) goes back onto those
// pages. Which entries were for which to-do is the one thing kept apart (lib/worklog/ties.ts).

type Status = 'loading' | 'ready' | 'signed-out' | 'error';

const refKey = (ref: ItemRef) => ('ink' in ref ? `${ref.page}:ink:${ref.ink}` : `${ref.page}:text:${ref.text}:${ref.line}`);
const asWritten = (clock: Clock) => `${clock.h}:${String(clock.m).padStart(2, '0')}${clock.pm === true ? 'pm' : clock.pm === false ? 'am' : ''}`;
/** The line as it reads on the page, time and all, to correct. */
const lineOf = (item: Todo | LogEntry) => ('clock' in item && item.clock ? `${asWritten(item.clock)}${item.until ? `-${asWritten(item.until)}` : ''} ${item.text}` : item.text);
const nowClock = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([AP])M$/i, (_, half: string) => half.toLowerCase() + 'm');
const shortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
/** The next weekday after `date`: where "Next work day" puts a to-do. */
const nextWorkDay = (date: string) => {
  let next = addDays(date, 1);
  while (dayOfWeek(next) === 0 || dayOfWeek(next) === 6) next = addDays(next, 1);
  return next;
};

async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/worklog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({})) as { success?: boolean; message?: string; day?: WorklogDay; page?: { notebook: string; page: string }; carried?: number };
  if (!res.ok || !out.success) throw new Error(out.message || 'That didn’t save. Try again.');
  return out;
}

const notesHref = (notebook: string, page: string, date: string) =>
  `/notes?notebook=${encodeURIComponent(notebook)}&page=${encodeURIComponent(page)}&from=${encodeURIComponent(`/worklog?date=${date}`)}`;

export default function WorkLogDay({ date, onDate, compact = false, beforeLoad, onPage, onMorePage }: {
  date: string;
  /** Moving to another day; without it there's no way to (Notes shows the page's own day). */
  onDate?: (date: string) => void;
  /** Beside the page in Notes: no button to go and write. */
  compact?: boolean;
  /** Notes sends its writing up first, so what's read is what's on the page. */
  beforeLoad?: () => Promise<unknown>;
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
  const [copied, setCopied] = useState(false);
  const [today, setToday] = useState('');
  const polls = useRef(0);
  const wanted = useRef(date);
  wanted.current = date;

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
      setStatus('ready');
    } catch (error) {
      if (quiet) return;
      setProblem(error instanceof Error ? error.message : 'The work log couldn’t be reached.');
      setStatus('error');
    }
  }, [date, beforeLoad]);

  useEffect(() => {
    setToday(localToday());
    setDay(null);
    setMoving(null);
    setLogFor('');
    polls.current = 0;
    void load();
  }, [load]);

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

  const change = async (body: Record<string, unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      const out = await call({ date, ...body });
      if (out.day) { setDay(out.day); polls.current = 0; }
      return out;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t save.');
      return null;
    } finally {
      setBusy(false);
    }
  };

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
      await navigator.clipboard.writeText(dayMarkdown(date, day.todos, timeline(date, day.log), day.ties));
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
    if (await change({ action: 'add-todo', text })) setTodoText('');
  };
  const addLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = logText.trim();
    if (!text) return;
    // Today's entries are for now; another day's go without a time unless one is typed.
    if (await change({ action: 'add-log', text, clock: date === today ? nowClock() : '', todo: logFor || null })) {
      // Each entry picks its own to-do: one left set ties the next entry without asking.
      setLogText('');
      setLogFor('');
    }
  };
  const move = async (todo: Todo, to: string) => {
    if (!to || to === date) return;
    if (await change({ action: 'move', ref: todo.ref, to })) setMoving(null);
  };

  if (status === 'signed-out') {
    return (
      <div className="wl-card wl-empty">
        <p>The work log is kept on your account, in Notes. Sign in to start one.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
      </div>
    );
  }

  const entries = day ? timeline(date, day.log) : [];
  // A to-do moved to another day is that day's business now.
  const counted = day?.todos.filter((todo) => todo.done || !todo.movedTo) ?? [];
  const done = counted.filter((todo) => todo.done).length;
  const logged = loggedMinutes(entries);
  const spent = day ? todoMinutes(entries, day.ties) : {};
  const empty = !!day && !day.todos.length && !day.log.length;
  const named = day?.todos.filter((todo) => todo.text) ?? [];
  const lastPage = day?.pages[day.pages.length - 1];

  const editBox = (item: Todo | LogEntry) => (
    <EditLine
      initial={lineOf(item)}
      onDone={(text) => {
        setEditing(null);
        if (text !== null && text !== lineOf(item)) void change({ action: 'fix', ref: item.ref, text });
      }}
    />
  );

  const tieSelect = (value: string, onChange: (todo: string) => void, label: string) => (
    <select className={`wl-tie${value ? ' is-set' : ''}`} value={value} aria-label={label} disabled={busy} onChange={(e) => onChange(e.target.value)}>
      <option value="">{value ? 'No to-do' : 'For a to-do…'}</option>
      {named.map((todo, i) => <option key={todo.anchor} value={todo.anchor}>{i + 1}. {todo.text}</option>)}
    </select>
  );

  return (
    <div className={`wl${compact ? ' is-compact' : ''}`}>
      <header className="wl-head">
        <div className="wl-date">
          {onDate && <button type="button" className="wl-step" aria-label="The day before" onClick={() => onDate(addDays(date, -1))}>‹</button>}
          <h2>{longDate(date)}</h2>
          {onDate && <button type="button" className="wl-step" aria-label="The day after" onClick={() => onDate(addDays(date, 1))}>›</button>}
          {onDate && today && date !== today && <button type="button" className="wl-pill" onClick={() => onDate(today)}>Today</button>}
        </div>
        <div className="wl-actions">
          {onDate && day && day.days.length > 0 && (
            <select className="wl-jump" aria-label="Go to a day with a log" value={day.days.includes(date) ? date : ''} onChange={(e) => e.target.value && onDate(e.target.value)}>
              <option value="">Logged days…</option>
              {day.days.map((d) => <option key={d} value={d}>{longDate(d)}</option>)}
            </select>
          )}
          {day && !empty && <button type="button" className="wl-pill" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy as text'}</button>}
          {!compact && <button type="button" className="btn btn-primary wl-write" disabled={busy} onClick={() => void write('open')}>✏️ {day?.pages.length ? 'Write on the page' : 'Start the page'}</button>}
        </div>
      </header>

      {problem && <p className="wl-alert" role="alert">{problem}</p>}
      {status === 'loading' && <p className="wl-quiet">Opening the log…</p>}
      {status === 'error' && <p className="wl-alert">{problem} <button type="button" className="wl-link" onClick={() => void load()}>Try again</button></p>}

      {day && day.notebook && day.pages.length > 0 && (
        <nav className="wl-pages" aria-label="This day’s pages">
          <span className="wl-quiet">{day.pages.length === 1 ? 'Page' : 'Pages'}</span>
          {day.pages.map((page, i) => (
            <button key={page.id} type="button" className={`wl-page-chip${page.full.log ? ' is-full' : ''}`} title={`Page ${page.number} of the notebook${page.full.log ? ': its log is full' : ''}`}
              onClick={() => goToPage(day.notebook!, page.id)}>
              {i === 0 ? 'Day page' : `Page ${i + 1}`}{page.full.log ? ' · full' : ''}
            </button>
          ))}
          <button type="button" className={`wl-pill${lastPage?.full.log || lastPage?.full.todo ? ' is-urgent' : ''}`} disabled={busy} onClick={() => void write('more-page')}
            title="Carry the day on over another page, headed with the day">
            + Page {day.pages.length + 1}
          </button>
        </nav>
      )}

      {day && (
        <>
          {day.carry && (
            <div className="wl-carry">
              <span>{day.carry.todos.length} unfinished from {longDate(day.carry.from).split(',')[0]}: {day.carry.todos.slice(0, 3).join(', ')}{day.carry.todos.length > 3 ? '…' : ''}</span>
              <button type="button" className="wl-pill" disabled={busy} onClick={() => void change({ action: 'carry' })}>Bring {day.carry.todos.length === 1 ? 'it' : 'them'} over</button>
            </div>
          )}

          <section className="wl-card" aria-label="To do">
            <h3>To do {counted.length > 0 && <span className="wl-count">{done} of {counted.length} done</span>}</h3>
            {day.todos.length ? (
              <ul className="wl-todos">
                {day.todos.map((todo) => {
                  const key = refKey(todo.ref);
                  const open = !todo.done && !todo.movedTo;
                  return (
                    <li key={key} className={`wl-todo${todo.done ? ' is-done' : ''}${todo.moved && !todo.done ? ' is-moved' : ''}`}>
                      {todo.moved && !todo.done ? (
                        <span className="wl-moved-mark" title="Moved to another day" aria-hidden>›</span>
                      ) : (
                        <input type="checkbox" className="wl-check" checked={todo.done} disabled={busy}
                          aria-label={todo.done ? `Untick “${todo.text}”` : `Tick off “${todo.text}”`}
                          onChange={(e) => void change({ action: 'done', ref: todo.ref, done: e.target.checked })} />
                      )}
                      <div className="wl-body">
                        {editing === key ? editBox(todo) : (
                          <button type="button" className={`wl-text${todo.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                            {todo.text || 'Writing that couldn’t be read: tap to type it'}
                          </button>
                        )}
                        <span className="wl-meta">
                          {todo.done && todo.doneAt && <span>done {formatClock(todo.doneAt)}</span>}
                          {todo.movedTo && !todo.done && (onDate
                            ? <button type="button" className="wl-link" onClick={() => onDate(todo.movedTo!)}>moved to {shortDate(todo.movedTo)}</button>
                            : <span>moved to {shortDate(todo.movedTo)}</span>)}
                          {todo.moved && !todo.movedTo && !todo.done && <span>put off</span>}
                          {spent[todo.anchor] > 0 && <span className="wl-spent">{formatMinutes(spent[todo.anchor])} logged</span>}
                        </span>
                        {moving === key && (
                          <div className="wl-move" role="group" aria-label="Move it to another day">
                            <button type="button" className="wl-pill" disabled={busy} onClick={() => void move(todo, addDays(date, 1))}>Tomorrow</button>
                            {nextWorkDay(date) !== addDays(date, 1) && <button type="button" className="wl-pill" disabled={busy} onClick={() => void move(todo, nextWorkDay(date))}>{shortDate(nextWorkDay(date))}</button>}
                            <input type="date" className="wl-date-pick" aria-label="Another day" min={addDays(date, 1)} disabled={busy} onChange={(e) => void move(todo, e.target.value)} />
                            <button type="button" className="wl-link" onClick={() => setMoving(null)}>Cancel</button>
                          </div>
                        )}
                      </div>
                      {(open || (todo.moved && !todo.movedTo && !todo.done)) && moving !== key && todo.text && (
                        <button type="button" className="wl-icon" title="Move it to another day" aria-label={`Move “${todo.text}” to another day`} onClick={() => setMoving(key)}>→</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="wl-quiet">{compact ? 'Write to-dos on the lines with tick boxes.' : 'Nothing yet. Write them on the page’s to-do lines, or type one here.'}</p>}
            <form className="wl-add" onSubmit={(e) => void addTodo(e)}>
              <input type="text" value={todoText} maxLength={300} placeholder="Add a to-do" aria-label="Add a to-do" onChange={(e) => setTodoText(e.target.value)} />
              <button type="submit" className="wl-pill" disabled={busy || !todoText.trim()}>Add</button>
            </form>
          </section>

          <section className="wl-card" aria-label="Log">
            <h3>Log {logged > 0 && <span className="wl-count">{formatMinutes(logged)} logged</span>}</h3>
            {entries.length ? (
              <ol className="wl-log">
                {entries.map((entry) => {
                  const key = refKey(entry.ref);
                  const tied = day.ties[entry.anchor] ?? '';
                  return (
                    <li key={key} className={`wl-entry${entry.struck ? ' is-struck' : ''}`}>
                      <time className={entry.clock ? '' : 'is-written'} dateTime={new Date(entry.start).toISOString()} title={entry.clock ? 'The time on the page' : 'When you wrote it'}>{formatClock(entry.start)}</time>
                      <div className="wl-body">
                        {editing === key ? editBox(entry) : (
                          <button type="button" className={`wl-text${entry.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                            {entry.text || 'Writing that couldn’t be read: tap to type it'}
                          </button>
                        )}
                        {named.length > 0 && !entry.struck && tieSelect(tied, (todo) => void change({ action: 'tie', entry: entry.anchor, todo: todo || null }), 'Which to-do this was for')}
                      </div>
                      {entry.minutes !== null && <span className="wl-span" title="Until the next entry">{formatMinutes(entry.minutes)}</span>}
                    </li>
                  );
                })}
              </ol>
            ) : <p className="wl-quiet">{compact ? 'Write what you do on the log lines. The time is written in for you.' : 'Nothing logged. Write what you’re doing on the log lines as you go: Notes writes the time in beside it, or write one yourself (“9:30 standup”).'}</p>}
            <form className="wl-add is-log" onSubmit={(e) => void addLog(e)}>
              <input type="text" value={logText} maxLength={300} placeholder={date === today ? 'What are you doing now?' : 'Add an entry (start it with a time)'} aria-label="Add a log entry" onChange={(e) => setLogText(e.target.value)} />
              {named.length > 0 && tieSelect(logFor, setLogFor, 'Which to-do it’s for')}
              <button type="submit" className="wl-pill" disabled={busy || !logText.trim()}>Log</button>
            </form>
          </section>

          {day.reading && <p className="wl-quiet wl-reading">Reading your handwriting…</p>}
          {day.reader.state === 'unavailable' && <p className="wl-alert">Handwriting can’t be read right now{day.reader.problem ? ` (${day.reader.problem})` : ''}. Typed items still show.</p>}
          {!compact && empty && !day.pages.length && (
            <p className="wl-quiet">Each day gets a page in the Work log notebook in Notes: to-dos with tick boxes at the top, the log underneath, and more pages for the day when it fills up. Write on it with your pencil; it shows up here as text.</p>
          )}
        </>
      )}
    </div>
  );
}

function EditLine({ initial, onDone }: { initial: string; onDone: (text: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  // Enter ends it, and so does the blur that follows as it goes: only the first counts.
  const finished = useRef(false);
  const finish = (text: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(text);
  };
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <input
      ref={ref}
      type="text"
      className="wl-edit"
      value={value}
      maxLength={300}
      aria-label="Correct the line"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(value.trim()); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }}
    />
  );
}
