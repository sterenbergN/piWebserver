'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays, localToday } from '@/lib/habits/dates';
import type { Clock, ItemRef, LogEntry, Todo } from '@/lib/worklog/parse';
import type { WorklogDay } from '@/lib/worklog/store';
import { dayMarkdown, formatClock, formatMinutes, loggedMinutes, longDate, timeline } from '@/lib/worklog/timeline';
import './worklog.css';

// A day of the work log, formatted: the to-dos with their ticks, and the log as a timeline with
// how long each thing took. It's all read off the handwritten pages in Notes, and what's done
// here (a to-do typed in, a tick, a correction) goes back onto those pages.

type Status = 'loading' | 'ready' | 'signed-out' | 'error';

const refKey = (ref: ItemRef) => ('ink' in ref ? `${ref.page}:ink:${ref.ink}` : `${ref.page}:text:${ref.text}:${ref.line}`);
const asWritten = (clock: Clock) => `${clock.h}:${String(clock.m).padStart(2, '0')}${clock.pm === true ? 'pm' : clock.pm === false ? 'am' : ''}`;
/** The line as it reads on the page, time and all, to correct. */
const lineOf = (item: Todo | LogEntry) => ('clock' in item && item.clock ? `${asWritten(item.clock)}${item.until ? `-${asWritten(item.until)}` : ''} ${item.text}` : item.text);
const nowClock = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([AP])M$/i, (_, half: string) => half.toLowerCase() + 'm');

async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/worklog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({})) as { success?: boolean; message?: string; day?: WorklogDay; page?: { notebook: string; page: string }; carried?: number };
  if (!res.ok || !out.success) throw new Error(out.message || 'That didn’t save. Try again.');
  return out;
}

export default function WorkLogDay({ date, onDate, compact = false, beforeLoad }: {
  date: string;
  /** Moving to another day; without it there's no way to (Notes shows the page's own day). */
  onDate?: (date: string) => void;
  /** Beside the page in Notes: no button to go and write. */
  compact?: boolean;
  /** Notes sends its writing up first, so what's read is what's on the page. */
  beforeLoad?: () => Promise<unknown>;
}) {
  const [day, setDay] = useState<WorklogDay | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [todoText, setTodoText] = useState('');
  const [logText, setLogText] = useState('');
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

  const write = async () => {
    const out = await change({ action: 'open' });
    if (!out?.page) return;
    const back = `/worklog?date=${date}`;
    window.location.assign(`/notes?notebook=${encodeURIComponent(out.page.notebook)}&page=${encodeURIComponent(out.page.page)}&from=${encodeURIComponent(back)}`);
  };

  const copy = async () => {
    if (!day) return;
    try {
      await navigator.clipboard.writeText(dayMarkdown(date, day.todos, timeline(date, day.log)));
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
    if (await change({ action: 'add-log', text, clock: date === today ? nowClock() : '' })) setLogText('');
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
  const done = day?.todos.filter((todo) => todo.done).length ?? 0;
  const logged = loggedMinutes(entries);
  const empty = !!day && !day.todos.length && !day.log.length;

  const editBox = (item: Todo | LogEntry) => (
    <EditLine
      initial={lineOf(item)}
      onDone={(text) => {
        setEditing(null);
        if (text !== null && text !== lineOf(item)) void change({ action: 'fix', ref: item.ref, text });
      }}
    />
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
          {!compact && <button type="button" className="btn btn-primary wl-write" disabled={busy} onClick={() => void write()}>✏️ {day?.pages.length ? 'Write on the page' : 'Start the page'}</button>}
        </div>
      </header>

      {problem && <p className="wl-alert" role="alert">{problem}</p>}
      {status === 'loading' && <p className="wl-quiet">Opening the log…</p>}
      {status === 'error' && <p className="wl-alert">{problem} <button type="button" className="wl-link" onClick={() => void load()}>Try again</button></p>}

      {day && (
        <>
          {day.carry && (
            <div className="wl-carry">
              <span>{day.carry.todos.length} unfinished from {longDate(day.carry.from).split(',')[0]}: {day.carry.todos.slice(0, 3).join(', ')}{day.carry.todos.length > 3 ? '…' : ''}</span>
              <button type="button" className="wl-pill" disabled={busy} onClick={() => void change({ action: 'carry' })}>Bring {day.carry.todos.length === 1 ? 'it' : 'them'} over</button>
            </div>
          )}

          <section className="wl-card" aria-label="To do">
            <h3>To do {day.todos.length > 0 && <span className="wl-count">{done} of {day.todos.length} done</span>}</h3>
            {day.todos.length ? (
              <ul className="wl-todos">
                {day.todos.map((todo) => {
                  const key = refKey(todo.ref);
                  return (
                    <li key={key} className={`wl-todo${todo.done ? ' is-done' : ''}`}>
                      <input type="checkbox" className="wl-check" checked={todo.done} disabled={busy}
                        aria-label={todo.done ? `Untick “${todo.text}”` : `Tick off “${todo.text}”`}
                        onChange={(e) => void change({ action: 'done', ref: todo.ref, done: e.target.checked })} />
                      <div className="wl-body">
                        {editing === key ? editBox(todo) : (
                          <button type="button" className={`wl-text${todo.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                            {todo.text || 'Writing that couldn’t be read: tap to type it'}
                          </button>
                        )}
                        {todo.done && todo.doneAt && <span className="wl-meta">done {formatClock(todo.doneAt)}</span>}
                      </div>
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
                  return (
                    <li key={key} className={`wl-entry${entry.struck ? ' is-struck' : ''}`}>
                      <time className={entry.clock ? '' : 'is-written'} dateTime={new Date(entry.start).toISOString()} title={entry.clock ? 'The time you wrote' : 'When you wrote it'}>{formatClock(entry.start)}</time>
                      <div className="wl-body">
                        {editing === key ? editBox(entry) : (
                          <button type="button" className={`wl-text${entry.text ? '' : ' is-unread'}`} title="Correct it" onClick={() => setEditing(key)}>
                            {entry.text || 'Writing that couldn’t be read: tap to type it'}
                          </button>
                        )}
                      </div>
                      {entry.minutes !== null && <span className="wl-span" title="Until the next entry">{formatMinutes(entry.minutes)}</span>}
                    </li>
                  );
                })}
              </ol>
            ) : <p className="wl-quiet">{compact ? 'Write what you do on the log lines. The time you write it is noted for you.' : 'Nothing logged. Write what you’re doing on the log lines as you go: the time is noted when you write it, or write one at the start (“9:30 standup”).'}</p>}
            <form className="wl-add" onSubmit={(e) => void addLog(e)}>
              <input type="text" value={logText} maxLength={300} placeholder={date === today ? 'What are you doing now?' : 'Add an entry (start it with a time)'} aria-label="Add a log entry" onChange={(e) => setLogText(e.target.value)} />
              <button type="submit" className="wl-pill" disabled={busy || !logText.trim()}>Log</button>
            </form>
          </section>

          {day.reading && <p className="wl-quiet wl-reading">Reading your handwriting…</p>}
          {day.reader.state === 'unavailable' && <p className="wl-alert">Handwriting can’t be read right now{day.reader.problem ? ` (${day.reader.problem})` : ''}. Typed items still show.</p>}
          {!compact && empty && !day.pages.length && (
            <p className="wl-quiet">Each day gets a page in the Work log notebook in Notes: to-dos with tick boxes at the top, the log underneath. Write on it with your pencil; it shows up here as text.</p>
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
