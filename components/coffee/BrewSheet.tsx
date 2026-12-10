'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { brewFromForm, formFrom, formProblem, formRatio, type BrewForm } from '@/lib/coffee/form';
import {
  brewDefaults, daysOffRoast, extractionYield, formatDuration, formatRatio, grindNumber, grindStep, methodInfo, METHODS,
  shiftGrind, TASTE_GROUPS, cleanTag, type BrewField, type EquipmentKind, type MethodId,
} from '@/lib/coffee/model';
import { lowerKey } from '@/lib/keys';
import { Field, NumberInput, Sheet, Stars } from './ui';
import { newCoffeeId, type CoffeeApi } from './useCoffee';

const RATIO_PRESETS: Record<string, number[]> = {
  pourover: [15, 16, 17], drip: [15, 16, 17], aeropress: [12, 14, 16], immersion: [14, 15, 16], espresso: [2, 2.25, 2.5], moka: [8, 9, 10], cold: [5, 8, 10],
};

/** The add-or-edit brew sheet: method, beans, gear, recipe, a timer, tasting and a photo. */
export default function BrewSheet({ api, initial, isNew, onClose }: { api: CoffeeApi; initial: BrewForm; isNew: boolean; onClose: () => void }) {
  const { data } = api;
  const unit = data.settings.tempUnit;
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  /** Recipe fields typed by hand: a new brew stops following the method's or bean's last brew. */
  const touched = useRef(false);
  const info = methodInfo(form.method);
  const has = (f: BrewField) => info.fields.includes(f);
  const set = (patch: Partial<BrewForm>, recipe = true) => {
    if (recipe) touched.current = true;
    setForm((f) => ({ ...f, ...patch }));
    setProblem('');
  };

  /** A new brew follows the last brew of this method and bean until something is typed. */
  const follow = (method: MethodId, beanId: string) => {
    if (!isNew || touched.current) { setForm((f) => ({ ...f, method, beanId })); return; }
    const draft = brewDefaults(data, { method, beanId: beanId || undefined });
    const next = formFrom(draft, { id: form.id, at: new Date(), unit });
    setForm((f) => ({ ...next, at: f.at, beanId, method, rating: f.rating, tasteNotes: f.tasteNotes, notes: f.notes, photo: f.photo }));
  };

  const ratio = formRatio(form);
  const save = async () => {
    const p = formProblem(form);
    if (p) { setProblem(p); return; }
    setSaving(true);
    const ok = await api.dispatch({ type: 'save-brew', brew: brewFromForm(form, unit) });
    setSaving(false);
    if (ok) onClose();
  };

  const bean = data.beans.find((b) => b.id === form.beanId);
  const days = bean ? daysOffRoast({ at: new Date(form.at).toISOString() }, bean) : undefined;
  const ey = extractionYield({ method: form.method, dose: Number(form.dose), water: Number(form.water), tds: Number(form.tds) || undefined });

  return (
    <Sheet
      title={isNew ? 'New brew' : 'Brew'}
      onClose={onClose}
      wide
      footer={(
        <>
          {problem && <p className="cf-error" role="alert">{problem}</p>}
          <div className="cf-foot-row">
            <span className="cf-foot-summary">
              <strong>{info.icon} {info.short}</strong>
              {ratio > 0 && <span className="cf-ratio-pill">{formatRatio(ratio)}</span>}
              {form.rating ? <Stars value={form.rating} size="sm" /> : null}
            </span>
            {!isNew && (
              <button type="button" className="cf-link cf-danger" onClick={async () => {
                if (!window.confirm('Delete this brew? Its photo goes too.')) return;
                if (await api.dispatch({ type: 'remove-brew', id: form.id })) onClose();
              }}>Delete</button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : isNew ? 'Log brew' : 'Save'}</button>
          </div>
        </>
      )}
    >
      <section className="cf-sec">
        <h3>Method</h3>
        <div className="cf-methods" role="group" aria-label="Brew method">
          {METHODS.map((m) => (
            <button key={m.id} type="button" className={`cf-method${form.method === m.id ? ' is-on' : ''}`} aria-pressed={form.method === m.id} onClick={() => follow(m.id, form.beanId)}>
              <span className="cf-method-icon" aria-hidden>{m.icon}</span>
              <span>{m.short}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="cf-sec">
        <h3>Beans</h3>
        <BeanPicker api={api} value={form.beanId} onChange={(id) => follow(form.method, id)} />
        {bean && (days !== undefined || bean.origin || bean.process) && (
          <p className="cf-sub">
            {[bean.origin, bean.process, bean.roastLevel, days !== undefined ? `${days} day${days === 1 ? '' : 's'} off roast` : ''].filter(Boolean).join(' · ')}
          </p>
        )}
      </section>

      <section className="cf-sec">
        <h3>Gear</h3>
        <GearPicker api={api} kind="brewer" label="Brewer" value={form.brewerId} method={form.method}
          onChange={(id) => {
            const brewer = data.equipment.find((e) => e.id === id);
            if (brewer?.method && brewer.method !== form.method) { follow(brewer.method, form.beanId); setForm((f) => ({ ...f, brewerId: id })); } else set({ brewerId: id }, false);
          }} />
        <GearPicker api={api} kind="grinder" label="Grinder" value={form.grinderId} onChange={(id) => set({ grinderId: id }, false)} />
        {has('temp') && info.kind !== 'cold' && <GearPicker api={api} kind="kettle" label="Kettle" value={form.kettleId} onChange={(id) => set({ kettleId: id }, false)} />}
        {has('filter') && <GearPicker api={api} kind="filter" label="Filter" value={form.filterId} onChange={(id) => set({ filterId: id }, false)} />}
      </section>

      <section className="cf-sec">
        <h3>Recipe</h3>
        <div className="cf-grid">
          <Field label="Coffee"><NumberInput value={form.dose} onChange={(v) => set({ dose: v })} unit="g" ariaLabel="Coffee in, grams" /></Field>
          <Field label={info.waterLabel}><NumberInput value={form.water} onChange={(v) => set({ water: v })} unit="g" ariaLabel={`${info.waterLabel}, grams`} /></Field>
          <div className="cf-ratio-box" aria-live="polite">
            <span className="cf-field-label">Ratio</span>
            <strong>{formatRatio(ratio)}</strong>
            <span className="cf-ratio-presets">
              {(RATIO_PRESETS[info.kind] ?? RATIO_PRESETS.pourover).map((r) => (
                <button key={r} type="button" className={`cf-mini${ratio === r ? ' is-on' : ''}`} disabled={!Number(form.dose)}
                  onClick={() => set({ water: String(Math.round(Number(form.dose) * r)) })}>1:{r}</button>
              ))}
            </span>
          </div>
        </div>
        <div className="cf-grid">
          <Field label="Grind setting" className="cf-span-2">
            <span className="cf-stepper">
              <button type="button" className="cf-step" aria-label="Finer" title="Finer"
                disabled={grindNumber(form.grindSetting) === undefined}
                onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(api, form.grinderId, form.grindSetting, true)) })}>−</button>
              <input type="text" value={form.grindSetting} placeholder="e.g. 22 clicks" onChange={(e) => set({ grindSetting: e.target.value })} />
              <button type="button" className="cf-step" aria-label="Coarser" title="Coarser"
                disabled={grindNumber(form.grindSetting) === undefined}
                onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(api, form.grinderId, form.grindSetting, false)) })}>+</button>
            </span>
          </Field>
          {has('temp') && (
            <Field label="Water temp">
              <NumberInput value={form.temp} onChange={(v) => set({ temp: v })} unit={`°${unit}`} ariaLabel={`Water temperature, °${unit}`} />
            </Field>
          )}
        </div>
        {(has('bloom') || has('pours') || has('drawdown') || has('pressure')) && (
          <div className="cf-grid">
            {has('bloom') && <Field label="Bloom water"><NumberInput value={form.bloomWater} onChange={(v) => set({ bloomWater: v })} unit="g" ariaLabel="Bloom water, grams" /></Field>}
            {has('bloom') && <Field label="Bloom time"><NumberInput value={form.bloomTime} onChange={(v) => set({ bloomTime: v })} unit="s" inputMode="text" ariaLabel="Bloom time, seconds" /></Field>}
            {has('pours') && <Field label="Pours"><NumberInput value={form.pours} onChange={(v) => set({ pours: v })} inputMode="numeric" ariaLabel="Number of pours" /></Field>}
            {has('drawdown') && <Field label="Drawdown"><NumberInput value={form.drawdown} onChange={(v) => set({ drawdown: v })} unit="m:ss" inputMode="text" ariaLabel="Drawdown time" /></Field>}
            {has('pressure') && <Field label="Pressure"><NumberInput value={form.pressure} onChange={(v) => set({ pressure: v })} unit="bar" ariaLabel="Pressure, bar" /></Field>}
          </div>
        )}
        <div className="cf-grid">
          <Field label={info.timeLabel} hint={info.timeInHours ? 'hours' : 'm:ss, or seconds'}>
            <NumberInput value={form.brewTime} onChange={(v) => set({ brewTime: v })} unit={info.timeInHours ? 'h' : undefined} inputMode="text" ariaLabel={info.timeLabel} placeholder={info.timeInHours ? '16' : '3:00'} />
          </Field>
          {has('tds') && (
            <Field label="TDS (optional)" hint={ey ? `≈ ${ey}% extraction` : 'from a refractometer'}>
              <NumberInput value={form.tds} onChange={(v) => set({ tds: v })} unit="%" ariaLabel="TDS percent" />
            </Field>
          )}
        </div>
        {!info.timeInHours && (
          <BrewTimer
            bloom={has('bloom')}
            onStop={(total, bloom) => set({ brewTime: formatDuration(total), ...(bloom !== undefined ? { bloomTime: String(bloom) } : {}) })}
          />
        )}
      </section>

      <section className="cf-sec">
        <h3>Taste <span className="cf-h-note">{isNew ? 'now, or later from the log' : ''}</span></h3>
        <div className="cf-rate-row">
          <Stars value={form.rating} onChange={(rating) => set({ rating }, false)} size="lg" label="How good was it?" />
          <span className="cf-rate-text">{form.rating ? `${form.rating} / 5` : 'Not rated yet'}</span>
          {form.rating !== undefined && <button type="button" className="cf-link" onClick={() => set({ rating: undefined }, false)}>Clear</button>}
        </div>
        <TastePicker data={api.data} value={form.tasteNotes} onChange={(tasteNotes) => set({ tasteNotes }, false)} />
        <Field label="Notes">
          <textarea rows={2} value={form.notes} maxLength={2000} placeholder="Pour technique, what you'd change, what you noticed…" onChange={(e) => set({ notes: e.target.value }, false)} />
        </Field>
      </section>

      <section className="cf-sec">
        <h3>Photo <span className="cf-h-note">optional: the spent grounds tell you how even the extraction was</span></h3>
        <PhotoPicker value={form.photo} onChange={(photo) => set({ photo }, false)} />
      </section>

      <section className="cf-sec">
        <Field label="When">
          <input type="datetime-local" value={form.at} onChange={(e) => set({ at: e.target.value }, false)} />
        </Field>
      </section>
    </Sheet>
  );
}

/** How far "finer" or "coarser" moves this grinder's number. */
function finerDelta(api: CoffeeApi, grinderId: string, setting: string, finer: boolean) {
  const step = grindStep(grindNumber(setting) ?? 10);
  const higherIsFiner = api.data.equipment.find((e) => e.id === grinderId)?.higherIsFiner === true;
  return finer === higherIsFiner ? step : -step;
}

// ---- Pickers ------------------------------------------------------------------------

function GearPicker({ api, kind, label, value, onChange, method }: { api: CoffeeApi; kind: EquipmentKind; label: string; value: string; onChange: (id: string) => void; method?: MethodId }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const items = api.data.equipment.filter((e) => e.kind === kind && (!e.retired || e.id === value));
  // Brewers for this method first; others still there (a brewer can do more than one).
  const sorted = method ? [...items].sort((a, b) => Number(b.method === method) - Number(a.method === method)) : items;
  const add = async () => {
    const clean = name.trim();
    if (!clean) { setAdding(false); return; }
    const id = newCoffeeId();
    const ok = await api.dispatch({ type: 'save-equipment', item: { id, kind, name: clean, ...(kind === 'brewer' && method ? { method } : {}) } });
    if (ok) onChange(id);
    setName('');
    setAdding(false);
  };
  return (
    <div className="cf-pick">
      <span className="cf-pick-label">{label}</span>
      <div className="cf-chips">
        {sorted.map((e) => (
          <button key={e.id} type="button" className={`cf-chip${value === e.id ? ' is-on' : ''}`} aria-pressed={value === e.id} onClick={() => onChange(value === e.id ? '' : e.id)}>
            {e.method && kind === 'brewer' && <span aria-hidden>{methodInfo(e.method).icon}</span>}{e.name}
          </button>
        ))}
        {adding ? (
          <span className="cf-inline-add">
            <input autoFocus type="text" value={name} maxLength={60} placeholder={`New ${label.toLowerCase()}`} aria-label={`New ${label.toLowerCase()} name`}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { const k = lowerKey(e); if (k === 'enter') { e.preventDefault(); void add(); } else if (k === 'escape') { e.stopPropagation(); setAdding(false); } }} />
            <button type="button" className="cf-mini is-on" onClick={add}>Add</button>
          </span>
        ) : (
          <button type="button" className="cf-chip is-add" onClick={() => setAdding(true)}>＋ {sorted.length ? 'Add' : `Add a ${label.toLowerCase()}`}</button>
        )}
      </div>
    </div>
  );
}

function BeanPicker({ api, value, onChange }: { api: CoffeeApi; value: string; onChange: (id: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', roaster: '', roastDate: '' });
  // Most recently brewed first.
  const lastUsed = useMemo(() => {
    const at = new Map<string, string>();
    for (const b of api.data.brews) if (b.beanId && !at.has(b.beanId)) at.set(b.beanId, b.at);
    return at;
  }, [api.data.brews]);
  const beans = api.data.beans
    .filter((b) => !b.finished || b.id === value)
    .sort((a, b) => (lastUsed.get(b.id) ?? '').localeCompare(lastUsed.get(a.id) ?? ''));
  const add = async () => {
    if (!draft.name.trim()) return;
    const id = newCoffeeId();
    const ok = await api.dispatch({ type: 'save-bean', bean: { id, ...draft } });
    if (ok) onChange(id);
    setDraft({ name: '', roaster: '', roastDate: '' });
    setAdding(false);
  };
  return (
    <div className="cf-pick">
      <div className="cf-chips">
        {beans.map((b) => (
          <button key={b.id} type="button" className={`cf-chip is-bean${value === b.id ? ' is-on' : ''}`} aria-pressed={value === b.id} onClick={() => onChange(value === b.id ? '' : b.id)}>
            <span>{b.name}</span>{b.roaster && <small>{b.roaster}</small>}
          </button>
        ))}
        {!adding && <button type="button" className="cf-chip is-add" onClick={() => setAdding(true)}>＋ {beans.length ? 'New beans' : 'Add the beans you’re using'}</button>}
      </div>
      {adding && (
        <div className="cf-add-card">
          <div className="cf-grid">
            <Field label="Name"><input autoFocus type="text" value={draft.name} maxLength={80} placeholder="Ethiopia Guji" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Roaster"><input type="text" value={draft.roaster} maxLength={60} placeholder="Onyx" onChange={(e) => setDraft({ ...draft, roaster: e.target.value })} /></Field>
            <Field label="Roast date"><input type="date" value={draft.roastDate} onChange={(e) => setDraft({ ...draft, roastDate: e.target.value })} /></Field>
          </div>
          <div className="cf-row">
            <button type="button" className="btn btn-primary cf-btn-sm" disabled={!draft.name.trim()} onClick={add}>Add beans</button>
            <button type="button" className="cf-link" onClick={() => setAdding(false)}>Cancel</button>
            <span className="cf-sub">More details (origin, process, bag size) in Gear.</span>
          </div>
        </div>
      )}
    </div>
  );
}

const BUILT_IN_TAGS = new Set(TASTE_GROUPS.flatMap((g) => g.tags.map((t) => t.tag)));

export function TastePicker({ data, value, onChange }: { data: CoffeeApi['data']; value: string[]; onChange: (tags: string[]) => void }) {
  const [custom, setCustom] = useState('');
  // Tags the person has made up before, most used first.
  const own = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of data.brews) for (const t of b.tasteNotes) if (!BUILT_IN_TAGS.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
  }, [data.brews]);
  const toggle = (tag: string) => onChange(value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag].slice(0, 12));
  const addCustom = () => {
    const tag = cleanTag(custom);
    if (tag && !value.includes(tag)) onChange([...value, tag].slice(0, 12));
    setCustom('');
  };
  const extra = [...new Set([...own, ...value.filter((t) => !BUILT_IN_TAGS.has(t))])];
  return (
    <div className="cf-taste">
      {TASTE_GROUPS.map((g) => (
        <div key={g.label} className="cf-taste-group">
          <span className="cf-pick-label">{g.label}</span>
          <div className="cf-chips">
            {g.tags.map((t) => (
              <button key={t.tag} type="button" className={`cf-chip is-tag is-${t.signal}${value.includes(t.tag) ? ' is-on' : ''}`} aria-pressed={value.includes(t.tag)} onClick={() => toggle(t.tag)}>{t.tag}</button>
            ))}
          </div>
        </div>
      ))}
      <div className="cf-taste-group">
        <span className="cf-pick-label">Yours</span>
        <div className="cf-chips">
          {extra.map((t) => (
            <button key={t} type="button" className={`cf-chip is-tag${value.includes(t) ? ' is-on' : ''}`} aria-pressed={value.includes(t)} onClick={() => toggle(t)}>{t}</button>
          ))}
          <span className="cf-inline-add">
            <input type="text" value={custom} maxLength={24} placeholder="Add a note: blueberry…" aria-label="Add your own taste note"
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => { if (lowerKey(e) === 'enter') { e.preventDefault(); addCustom(); } }} />
            {custom.trim() && <button type="button" className="cf-mini is-on" onClick={addCustom}>Add</button>}
          </span>
        </div>
      </div>
    </div>
  );
}

function PhotoPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const upload = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await fetch('/api/coffee/photo', { method: 'POST', body: fd });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) throw new Error(body?.message || 'That photo didn’t upload.');
      onChange(body.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cf-photo-pick">
      {value ? (
        <img className="cf-photo-preview" src={`/api/coffee/photo/${value}`} alt="This brew’s photo" />
      ) : (
        <button type="button" className="cf-photo-empty" onClick={() => input.current?.click()} disabled={busy}>
          <span aria-hidden>📷</span>{busy ? 'Uploading…' : 'Add a photo'}
        </button>
      )}
      <input ref={input} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
      {value && (
        <div className="cf-row">
          <button type="button" className="btn btn-secondary cf-btn-sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Replace'}</button>
          <button type="button" className="cf-link" onClick={() => onChange('')}>Remove</button>
        </div>
      )}
      {error && <p className="cf-error" role="alert">{error}</p>}
    </div>
  );
}

// ---- Timer --------------------------------------------------------------------------

/** Start, an optional bloom lap, stop: fills the brew (and bloom) time. */
function BrewTimer({ bloom, onStop }: { bloom: boolean; onStop: (total: number, bloom?: number) => void }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [bloomAt, setBloomAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const t = window.setInterval(tick, 250);
    return () => window.clearInterval(t);
  }, [startedAt]);
  const running = startedAt !== null;
  const start = () => { setStartedAt(Date.now()); setBloomAt(null); setDone(null); setElapsed(0); };
  const stop = () => {
    if (startedAt === null) return;
    const total = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    onStop(total, bloomAt === null ? undefined : Math.max(1, Math.round((bloomAt - startedAt) / 1000)));
    setDone(total);
    setStartedAt(null);
  };
  return (
    <div className={`cf-timer${running ? ' is-running' : ''}`}>
      <span className="cf-timer-face" aria-live="off">{formatDuration(running ? elapsed : done ?? 0)}</span>
      {running && bloomAt !== null && <span className="cf-timer-lap">bloom {formatDuration(Math.round((bloomAt - startedAt!) / 1000))}</span>}
      <span className="cf-timer-btns">
        {!running && <button type="button" className="btn btn-primary cf-btn-sm" onClick={start}>⏱ {done ? 'Restart timer' : 'Start timer'}</button>}
        {running && bloom && bloomAt === null && <button type="button" className="btn btn-secondary cf-btn-sm" onClick={() => setBloomAt(Date.now())}>Bloom done</button>}
        {running && <button type="button" className="btn btn-primary cf-btn-sm" onClick={stop}>Stop</button>}
      </span>
      {done !== null && !running && <span className="cf-timer-lap">Filled in the time.</span>}
    </div>
  );
}

