'use client';

import { useState } from 'react';
import Sheet from '@/components/ui/Sheet';
import { sameWords, type Todo } from '@/lib/worklog/parse';
import { EVERY, upNext, type Every, type RepeatNow } from '@/lib/worklog/repeats';

// The work log's to-dos that come round again: the ones waiting to be put on a day, under the
// day's to-dos, and the whole list in a sheet, to change how often or stop one.

const KINDS = Object.keys(EVERY) as Every[];
const shortDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** As it was typed, "!" and all, to correct. */
const written = (repeat: RepeatNow) => `${repeat.priority ? `${'!'.repeat(repeat.priority)} ` : ''}${repeat.text}`;

/** How often a to-do comes round, to pick beside its words. "" is just the once. */
export function EverySelect({ value, onChange, once = false, label, disabled }: { value: Every | ''; onChange: (every: Every | '') => void; once?: boolean; label: string; disabled?: boolean }) {
  return (
    <select className={`wl-tie wl-every${value ? ' is-set' : ''}`} value={value} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value as Every | '')}>
      {once && <option value="">Just once</option>}
      {KINDS.map((every) => <option key={every} value={every}>{EVERY[every].label}</option>)}
    </select>
  );
}

/** What could go on this day: everything for when there's time, and this month's still to do. */
export function UpNext({ repeats, todos, isToday, busy, onPut, onOpen }: {
  repeats: RepeatNow[]; todos: Todo[]; isToday: boolean; busy: boolean; onPut: (repeat: RepeatNow) => void; onOpen: () => void;
}) {
  if (!repeats.length) return null;
  const waiting = upNext(repeats, new Set(todos.map((todo) => sameWords(todo.text))), sameWords);
  return (
    <div className="wl-next">
      <div className="wl-next-head">
        <h4>{waiting.length ? 'When there’s time' : ''}</h4>
        <button type="button" className="wl-link" onClick={onOpen}>Repeating to-dos ({repeats.length})</button>
      </div>
      {waiting.length > 0 && (
        <ul>
          {waiting.map((repeat) => (
            <li key={repeat.id}>
              <span className="wl-next-text">
                {repeat.priority ? <b className="wl-bang" data-level={repeat.priority}>{'!'.repeat(repeat.priority)}</b> : null}{repeat.text}
                <small>{repeat.every === 'monthly' ? 'not done yet this month' : repeat.last ? `last on ${shortDay(repeat.last)}` : ''}</small>
              </span>
              <button type="button" className="wl-pill" disabled={busy} aria-label={`Put “${repeat.text}” on this day`} onClick={() => onPut(repeat)}>{isToday ? 'Do it today' : 'Put on this day'}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RepeatSheet({ repeats, busy, onClose, onChange, onRemove }: {
  repeats: RepeatNow[]; busy: boolean; onClose: () => void; onChange: (id: string, next: { text?: string; every?: Every }) => void; onRemove: (repeat: RepeatNow) => void;
}) {
  return (
    <Sheet title="Repeating to-dos" subtitle="Daily and monthly ones go on the day’s page by themselves. The rest wait until you put them on a day." onClose={onClose}>
      {repeats.length ? KINDS.filter((every) => repeats.some((repeat) => repeat.every === every)).map((every) => (
        <section key={every} className="wl-repeats">
          <h3>{EVERY[every].heading}</h3>
          <ul>
            {repeats.filter((repeat) => repeat.every === every).map((repeat) => (
              <li key={repeat.id}>
                <RepeatText key={written(repeat)} repeat={repeat} onSave={(text) => onChange(repeat.id, { text })} />
                <EverySelect value={repeat.every} label={`How often “${repeat.text}” comes round`} disabled={busy} onChange={(next) => { if (next) onChange(repeat.id, { every: next }); }} />
                <button type="button" className="wl-icon is-remove" title="Stop repeating it" aria-label={`Stop repeating “${repeat.text}”`} disabled={busy} onClick={() => onRemove(repeat)}>×</button>
                {(repeat.doneOn || repeat.last) && <small>{repeat.doneOn ? `Done ${shortDay(repeat.doneOn)}` : `Last put on ${shortDay(repeat.last!)}`}</small>}
              </li>
            ))}
          </ul>
        </section>
      )) : <p className="wl-quiet">None yet. When you add a to-do, pick how often it comes round.</p>}
    </Sheet>
  );
}

function RepeatText({ repeat, onSave }: { repeat: RepeatNow; onSave: (text: string) => void }) {
  const [value, setValue] = useState(written(repeat));
  const save = () => {
    const text = value.trim();
    if (!text) setValue(written(repeat));
    else if (text !== written(repeat)) onSave(text);
  };
  return (
    <input type="text" className="wl-edit" value={value} maxLength={300} aria-label={`What “${repeat.text}” says`} onChange={(e) => setValue(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}
