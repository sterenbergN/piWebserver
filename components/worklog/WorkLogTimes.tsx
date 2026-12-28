'use client';

import { useState } from 'react';
import { clockOn, endOn, writeTimes, type TimedEntry } from '@/lib/worklog/timeline';
import { parseClock } from '@/lib/worklog/parse';

// When things in the work log happened: how an entry being added is timed (started now, finished
// just now, a break), and an entry's own times to put right.

export type LogKind = 'start' | 'done' | 'rest';
export const LOG_KINDS: Record<LogKind, { label: string; title: string; ask: string }> = {
  start: { label: 'Starting', title: 'Runs until the next thing you start', ask: 'What are you doing now?' },
  done: { label: 'Finished', title: 'Logged as done, without counting the time up to the next entry', ask: 'What did you finish?' },
  rest: { label: 'Break', title: 'Not counted as time worked', ask: 'Lunch, coffee… (optional)' },
};
/** Minutes it took, "since" the entry before, or "" for not saying. */
export type Took = '' | 'since' | `${number}`;
const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const lengthName = (minutes: number) => (minutes < 60 ? `${minutes} min` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`);
const toMinute = (at: number) => new Date(at).setSeconds(0, 0);

/** Which kind of entry is being added, and how long it took when that's already known. */
export function LogKindPick({ kind, took, onKind, onTook, disabled }: { kind: LogKind; took: Took; onKind: (kind: LogKind) => void; onTook: (took: Took) => void; disabled: boolean }) {
  return (
    <>
      <div className="wl-kinds" role="group" aria-label="What kind of entry">
        {(Object.keys(LOG_KINDS) as LogKind[]).map((key) => (
          <button key={key} type="button" title={LOG_KINDS[key].title} aria-pressed={kind === key} disabled={disabled} onClick={() => onKind(key)}>{LOG_KINDS[key].label}</button>
        ))}
      </div>
      {kind !== 'start' && (
        <select className={`wl-tie${took ? ' is-set' : ''}`} value={took} aria-label="How long it took" disabled={disabled} onChange={(e) => onTook(e.target.value as Took)}>
          <option value="">{kind === 'rest' ? 'Starting now' : 'How long? (optional)'}</option>
          {LENGTHS.map((minutes) => <option key={minutes} value={minutes}>{kind === 'rest' ? `Just had ${lengthName(minutes)}` : `Took ${lengthName(minutes)}`}</option>)}
          <option value="since">Since the last entry</option>
        </select>
      )}
    </>
  );
}

/**
 * What to log for some typed words: the words, and their times as they're written on the page. A
 * time typed at the start is when it started, or for something finished, when it finished.
 * `problem` when a length was picked with nothing to count it from.
 */
export function entryToLog({ text, kind, took, date, isToday, entries, now }: {
  text: string; kind: LogKind; took: Took; date: string; isToday: boolean; entries: Pick<TimedEntry, 'start' | 'end'>[]; now: number;
}): { text: string; clock: string; rest?: true; problem?: string } {
  const typed = parseClock(text);
  const over = kind === 'done' || (kind === 'rest' && took !== '');
  let from = typed?.clock ? clockOn(date, typed.clock, now) : undefined;
  let to = typed?.until ? (from === undefined ? clockOn(date, typed.until, now) : endOn(date, typed.until, from)) : undefined;
  if (!typed && isToday) {
    if (over) to = toMinute(now);
    else from = toMinute(now);
  } else if (over && from !== undefined && to === undefined) [from, to] = [undefined, from];
  const words = (typed ? typed.rest : text) || (kind === 'rest' ? 'Break' : '');
  const out = { text: words, ...(kind === 'rest' ? { rest: true as const } : {}) };
  if (over && took && from === undefined) {
    if (to === undefined) return { ...out, clock: '', problem: 'When was that? Start it with the time it finished, like “2:15 call with Ana”.' };
    const end = to;
    const before = entries.flatMap((entry) => [entry.start, ...(entry.end === undefined ? [] : [entry.end])]).map(toMinute).filter((at) => at < end);
    from = took === 'since' ? (before.length ? Math.max(...before) : undefined) : end - Number(took) * 60_000;
  }
  return { ...out, clock: writeTimes(date, { from, to }, now) };
}

const clockValue = (at: number) => `${String(new Date(at).getHours()).padStart(2, '0')}:${String(new Date(at).getMinutes()).padStart(2, '0')}`;

/** An entry's times, to put right: either can be left out, and it can be said to be a break. */
export function TimesEdit({ entry, date, busy, onSave, onCancel }: { entry: TimedEntry; date: string; busy: boolean; onSave: (clock: string, rest: boolean) => void; onCancel: () => void }) {
  const [from, setFrom] = useState(entry.point ? '' : clockValue(entry.start));
  const [to, setTo] = useState(entry.point ? clockValue(entry.start) : entry.end === undefined ? '' : clockValue(entry.end));
  const [rest, setRest] = useState(entry.rest);
  const at = (value: string) => (value ? new Date(`${date}T${value}:00`).getTime() : undefined);
  const backwards = !!from && !!to && at(to)! <= at(from)!;
  return (
    <form className="wl-times" onSubmit={(e) => { e.preventDefault(); if ((from || to) && !backwards) onSave(writeTimes(date, { from: at(from), to: at(to) }, entry.at), rest); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <label>Started <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>Finished <input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label className="wl-rest"><input type="checkbox" checked={rest} onChange={(e) => setRest(e.target.checked)} /> Break</label>
      <p className="wl-quiet" role={backwards ? 'alert' : undefined}>
        {backwards ? 'It has to finish after it started.'
          : !from && !to ? 'Fill in at least one.'
            : !to ? 'With no finish, it runs until the next thing you start.'
              : !from ? 'With no start, it’s logged as finished then, with no length.'
                : rest ? 'This time isn’t counted as work.' : 'Just this time is counted.'}
      </p>
      <span className="wl-times-end">
        <button type="submit" className="wl-pill" disabled={busy || backwards || (!from && !to)}>Save</button>
        <button type="button" className="wl-link" onClick={onCancel}>Cancel</button>
      </span>
    </form>
  );
}
