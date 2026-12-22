'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { brewFromForm, closePour, editPour, formFrom, formProblem, formRatio, pourFields, pourLabel, timerResult, type BrewForm } from '@/lib/coffee/form';
import {
  brewDefaults, capacityProblem, daysOffRoast, describeCups, describeScale, extractionYield, filterForBrewer, filtersFor, formatDuration, formatGrind, formatRatio,
  grindNumber, grindStep, methodInfo, methodList, shiftGrind, TASTE_GROUPS, BUILT_IN_TASTE_TAGS, cleanTag, type BrewField, type Equipment, type EquipmentKind, type MethodId, type PourMark,
  roastText,
} from '@/lib/coffee/model';
import { useSitePopup } from '@/components/SitePopup';
import { useToast } from '@/components/ui/toast';
import { lowerKey } from '@/lib/keys';
import FlavorWheel from './FlavorWheel';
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
  const { confirm, popup } = useSitePopup();
  const toast = useToast();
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
    setForm((f) => ({ ...next, at: f.at, beanId, method, rating: f.rating, tasteNotes: f.tasteNotes, notes: f.notes, photo: f.photo, pourLog: f.pourLog, cafe: f.cafe, place: f.place }));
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

  const remove = async () => {
    const brew = data.brews.find((b) => b.id === form.id);
    // A photo goes from the server with its brew, so only a brew without one can be put back.
    if (brew?.photo && !(await confirm({ title: 'Delete this brew?', message: 'Its photo goes too.', confirmLabel: 'Delete', danger: true }))) return;
    if (!(await api.dispatch({ type: 'remove-brew', id: form.id }))) return;
    if (brew && !brew.photo) toast.show('Deleted the brew.', { action: { label: 'Undo', run: () => void api.dispatch({ type: 'save-brew', brew }) } });
    onClose();
  };

  const bean = data.beans.find((b) => b.id === form.beanId);
  const days = bean ? daysOffRoast({ at: new Date(form.at).toISOString() }, bean) : undefined;
  const brewer = data.equipment.find((e) => e.id === form.brewerId);
  const grinder = data.equipment.find((e) => e.id === form.grinderId);
  const tooMuch = capacityProblem(brewer, Number(form.water), form.method);
  useWakeLock(isNew);
  const ey = extractionYield({ method: form.method, dose: Number(form.dose), water: Number(form.water), tds: Number(form.tds) || undefined });

  return (
    <Sheet
      title={form.cafe ? 'Café coffee' : isNew ? 'New brew' : 'Brew'}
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
              <button type="button" className="cf-link cf-danger" onClick={() => void remove()}>Delete</button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : isNew ? 'Log brew' : 'Save'}</button>
          </div>
          {popup}
        </>
      )}
    >
      <div className="cf-seg cf-cafe-toggle" role="group" aria-label="Where it was made">
        <button type="button" className={form.cafe ? '' : 'is-on'} aria-pressed={!form.cafe} onClick={() => set({ cafe: false }, false)}>🏠 Brewed it</button>
        <button type="button" className={form.cafe ? 'is-on' : ''} aria-pressed={form.cafe} onClick={() => set({ cafe: true }, false)}>☕ At a café</button>
      </div>
      {form.cafe && (
        <section className="cf-sec">
          <p className="cf-sub">Log what you know: how it was made, the beans if you know them, and how it tasted. Weights and times can stay blank, and it stays out of your recipe stats.</p>
          <Field label="Where">
            <input type="text" value={form.place} maxLength={80} placeholder="Café name" onChange={(e) => set({ place: e.target.value }, false)} />
          </Field>
        </section>
      )}
      <section className="cf-sec">
        <h3>{form.cafe ? 'How it was made' : 'Method'}</h3>
        <div className="cf-methods" role="group" aria-label="Brew method">
          {methodList().concat(methodList({ hidden: true }).filter((m) => m.hidden && m.id === form.method)).map((m) => (
            <button key={m.id} type="button" className={`cf-method${form.method === m.id ? ' is-on' : ''}`} aria-pressed={form.method === m.id} onClick={() => follow(m.id, form.beanId)}>
              <span className="cf-method-icon" aria-hidden>{m.icon}</span>
              <span>{m.short}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="cf-sec">
        <h3>Beans{form.cafe ? <span className="cf-h-note"> if you know them: origin, variety or roaster</span> : null}</h3>
        <BeanPicker api={api} value={form.beanId} onChange={(id) => follow(form.method, id)} />
        {bean && (days !== undefined || bean.origin || bean.process) && (
          <p className="cf-sub">
            {[bean.origin, bean.process, roastText(bean), days !== undefined ? `${days} day${days === 1 ? '' : 's'} off roast` : ''].filter(Boolean).join(' · ')}
          </p>
        )}
      </section>

      {!form.cafe && <>
      <section className="cf-sec">
        <h3>Gear</h3>
        <GearPicker api={api} kind="brewer" label="Brewer" value={form.brewerId} method={form.method}
          onChange={(id) => {
            const picked = data.equipment.find((e) => e.id === id);
            // A filter that doesn't fit the new brewer gives way to the one that does.
            const filterId = filterForBrewer(data, id || undefined, form.filterId) ?? '';
            if (picked?.method && picked.method !== form.method) { follow(picked.method, form.beanId); setForm((f) => ({ ...f, brewerId: id, filterId })); } else set({ brewerId: id, filterId }, false);
          }} />
        {brewer?.cups && <p className="cf-sub">{brewer.name} makes {describeCups(brewer.cups)}.</p>}
        {has('grind') && <GearPicker api={api} kind="grinder" label="Grinder" value={form.grinderId} onChange={(id) => set({ grinderId: id }, false)} />}
        {has('kettle') && <GearPicker api={api} kind="kettle" label="Kettle" value={form.kettleId} onChange={(id) => set({ kettleId: id }, false)} />}
        {has('scale') && <GearPicker api={api} kind="scale" label="Scale" value={form.scaleId} onChange={(id) => set({ scaleId: id }, false)} />}
        {has('filter') && (
          <GearPicker api={api} kind="filter" label="Filter" value={form.filterId} items={filtersFor(data, form.brewerId || undefined, form.filterId)}
            newFits={form.brewerId || undefined} onChange={(id) => set({ filterId: id }, false)} />
        )}
        {has('filter') && (
          <label className="cf-check">
            <input type="checkbox" checked={form.rinsed} onChange={(e) => set({ rinsed: e.target.checked }, false)} />
            Rinsed the filter and preheated the brewer
          </label>
        )}
        <GearPicker api={api} kind="water" label="Water" value={form.waterId} onChange={(id) => set({ waterId: id }, false)} />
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
        {tooMuch && <p className="cf-warn" role="status">{tooMuch}</p>}
        <div className="cf-grid">
          {has('grind') && (
            <Field label="Grind setting" className="cf-span-2" hint={grinder?.scale ? `${grinder.name}: ${describeScale(grinder.scale)}` : undefined}>
              <span className="cf-stepper">
                <button type="button" className="cf-step" aria-label="Finer" title="Finer"
                  disabled={grindNumber(form.grindSetting) === undefined}
                  onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(grinder, form.grindSetting, true), grinder?.scale) })}>−</button>
                <input type="text" value={form.grindSetting} placeholder={grinder?.scale ? formatGrind((grinder.scale.min + grinder.scale.max) / 2, grinder.scale.marks) : 'e.g. 22 clicks'} onChange={(e) => set({ grindSetting: e.target.value })} />
                <button type="button" className="cf-step" aria-label="Coarser" title="Coarser"
                  disabled={grindNumber(form.grindSetting) === undefined}
                  onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(grinder, form.grindSetting, false), grinder?.scale) })}>+</button>
              </span>
              {grinder?.scale && (
                <input type="range" className="cf-range" aria-label={`${grinder.name} setting`}
                  min={grinder.scale.min} max={grinder.scale.max} step={1 / grinder.scale.marks}
                  value={Math.min(grinder.scale.max, Math.max(grinder.scale.min, grindNumber(form.grindSetting) ?? (grinder.scale.min + grinder.scale.max) / 2))}
                  onChange={(e) => set({ grindSetting: formatGrind(Number(e.target.value), grinder.scale!.marks) })} />
              )}
            </Field>
          )}
          {has('temp') && (
            <Field label="Water temp">
              <NumberInput value={form.temp} onChange={(v) => set({ temp: v })} unit={`°${unit}`} ariaLabel={`Water temperature, °${unit}`} />
            </Field>
          )}
          {has('setting') && (
            <Field label="Machine setting" className="cf-span-2">
              <span className="cf-chips">
                {(info.settings ?? []).map((o) => (
                  <button key={o} type="button" className={`cf-chip${form.setting === o ? ' is-on' : ''}`} aria-pressed={form.setting === o} onClick={() => set({ setting: form.setting === o ? '' : o })}>{o}</button>
                ))}
                <input type="text" className="cf-setting-input" value={info.settings?.includes(form.setting) ? '' : form.setting} maxLength={30} placeholder={info.settings?.length ? 'or type one' : 'e.g. Bold, 8 cups'} aria-label="Machine setting" onChange={(e) => set({ setting: e.target.value })} />
              </span>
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
            pours={form.pourLog}
            plan={form.pourPlan}
            onPours={(pourLog) => set(pourFields(form, pourLog))}
            method={form.method}
            onStop={(total, pourLog) => set(timerResult(form, total, pourLog))}
          />
        )}
      </section>

      </>}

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
        <h3>Photo <span className="cf-h-note">{form.cafe ? "optional: the cup, or the café's bag" : "optional: the spent grounds tell you how even the extraction was"}</span></h3>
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

/** How far "finer" or "coarser" moves this grinder's number: one mark on a grinder with a scale. */
export function finerDelta(grinder: Equipment | undefined, setting: string, finer: boolean) {
  const step = grinder?.scale ? 1 / grinder.scale.marks : grindStep(grindNumber(setting) ?? 10);
  return finer === (grinder?.higherIsFiner === true) ? step : -step;
}

/** Keep the screen on while a new brew is being made (released when the sheet closes). */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let closed = false;
    const take = async () => {
      if (closed || document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock.request('screen'); if (closed) void lock.release(); } catch { /* low battery or not allowed: the screen sleeps as usual */ }
    };
    void take();
    // The browser drops the lock when the page is hidden; take it again on return.
    const onVisible = () => { void take(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { closed = true; document.removeEventListener('visibilitychange', onVisible); void lock?.release(); };
  }, [on]);
}

// ---- Pickers ------------------------------------------------------------------------

export function GearPicker({ api, kind, label, value, onChange, method, items: only, newFits }: {
  api: CoffeeApi; kind: EquipmentKind; label: string; value: string; onChange: (id: string) => void; method?: MethodId;
  /** The choices, when not every item of this kind fits. */
  items?: Equipment[];
  /** A filter added here fits this brewer. */
  newFits?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const items = only ?? api.data.equipment.filter((e) => e.kind === kind && (!e.retired || e.id === value));
  // Brewers for this method first; others still there (a brewer can do more than one).
  const sorted = method ? [...items].sort((a, b) => Number(b.method === method) - Number(a.method === method)) : items;
  const add = async () => {
    const clean = name.trim();
    if (!clean) { setAdding(false); return; }
    const id = newCoffeeId();
    const ok = await api.dispatch({ type: 'save-equipment', item: { id, kind, name: clean, ...(kind === 'brewer' && method ? { method } : {}), ...(kind === 'filter' && newFits ? { fits: [newFits] } : {}) } });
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
            {e.grindType && <small className="cf-chip-tag">{e.grindType === 'hand' ? '✋ hand' : '🔌 electric'}</small>}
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
          <button type="button" className="cf-chip is-add" onClick={() => setAdding(true)}>＋ {sorted.length ? 'Add' : kind === 'water' ? 'Add the water you use' : `Add a ${label.toLowerCase()}`}</button>
        )}
      </div>
    </div>
  );
}

export function BeanPicker({ api, value, onChange }: { api: CoffeeApi; value: string; onChange: (id: string) => void }) {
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

const BUILT_IN_TAGS = BUILT_IN_TASTE_TAGS;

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
        <span className="cf-pick-label">Flavour</span>
        <FlavorWheel value={value} onToggle={toggle} />
      </div>
      <div className="cf-taste-group">
        <span className="cf-pick-label">Yours</span>
        <div className="cf-chips">
          {extra.map((t) => (
            <button key={t} type="button" className={`cf-chip is-tag${value.includes(t) ? ' is-on' : ''}`} aria-pressed={value.includes(t)} onClick={() => toggle(t)}>{t}</button>
          ))}
          <span className="cf-inline-add">
            <input type="text" value={custom} maxLength={24} placeholder="Add your own: stone fruit…" aria-label="Add your own taste note"
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => { if (lowerKey(e) === 'enter') { e.preventDefault(); addCustom(); } }} />
            {custom.trim() && <button type="button" className="cf-mini is-on" onClick={addCustom}>Add</button>}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PhotoPicker({ value, onChange, alt = 'This brew’s photo' }: { value: string; onChange: (id: string) => void; alt?: string }) {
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
        <img className="cf-photo-preview" src={`/api/coffee/photo/${value}`} alt={alt} />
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

/**
 * Start with the first pour, mark when each pour stops and the next starts (the first is the
 * bloom on methods that have one) with the scale's weight after it, stop: fills the brew time,
 * the bloom, the number of pours and the pour log.
 */
function BrewTimer({ bloom, method, pours, plan, onPours, onStop }: {
  bloom: boolean;
  method: MethodId;
  pours: PourMark[];
  /** Last time's pours, shown as targets. */
  plan: PourMark[];
  onPours: (pours: PourMark[]) => void;
  onStop: (total: number, pours: PourMark[]) => void;
}) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  // When the pour under way began (VjgW5586), or null between pours.
  const [pouringFrom, setPouringFrom] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const t = window.setInterval(tick, 250);
    return () => window.clearInterval(t);
  }, [startedAt]);
  const running = startedAt !== null;
  const since = () => Math.max(0, Math.round((Date.now() - startedAt!) / 1000));
  const start = () => { setStartedAt(Date.now()); setDone(null); setElapsed(0); setPouringFrom(0); onPours([]); };
  const closed = () => closePour(pours, pouringFrom, since(), plan[pours.length]?.g);
  const mark = () => {
    if (startedAt === null) return;
    if (pouringFrom === null) { setPouringFrom(since()); return; }
    onPours(closed());
    setPouringFrom(null);
  };
  const stop = () => {
    if (startedAt === null) return;
    const total = Math.max(1, since());
    const log = pouringFrom !== null ? closed() : pours;
    setPouringFrom(null);
    onStop(total, log);
    setDone(total);
    setStartedAt(null);
  };
  const setGrams = (i: number, v: string) => {
    const g = Math.round(Number(v));
    onPours(pours.map((p, j) => (j === i ? { ...p, g: g > 0 ? g : undefined } : p)));
  };
  // After the brew the marks can be changed, removed or added by hand (TpeHN0H6).
  const [adding, setAdding] = useState(false);
  // While timing, a first mark on a blooming method is the bloom.
  const name = (i: number) => pourLabel(method, i, running || pours.length > 1 ? Math.max(2, pours.length) : pours.length);
  const next = plan[pours.length];
  return (
    <div className={`cf-timer${running ? ' is-running' : ''}`}>
      <div className="cf-timer-top">
        <span className="cf-timer-face" aria-live="off">{formatDuration(running ? elapsed : done ?? pours.at(-1)?.t ?? 0)}</span>
        <span className="cf-timer-btns">
          {!running && <button type="button" className="btn btn-primary cf-btn-sm" onClick={start}>⏱ {done || pours.length ? 'Restart timer' : 'Start timer'}</button>}
          {running && <button type="button" className="btn btn-secondary cf-btn-sm" onClick={mark} disabled={pouringFrom === null && pours.length >= 20}>{pouringFrom === null ? 'Start pour' : bloom && !pours.length ? 'Bloom poured' : 'Pour done'}</button>}
          {running && <button type="button" className="btn btn-primary cf-btn-sm" onClick={stop}>Stop</button>}
        </span>
      </div>
      {running && next && <span className="cf-timer-lap">Last time, {name(pours.length).toLowerCase()} {pouringFrom === null && next.start !== undefined ? `started at ${formatDuration(next.start)}` : `ended at ${formatDuration(next.t)}`}{next.g ? `, ${next.g} g` : ''}.</span>}
      {running && <span className="cf-timer-lap">{pouringFrom !== null ? `Pouring for ${Math.max(0, elapsed - pouringFrom)}s.` : `Resting for ${Math.max(0, elapsed - (pours.at(-1)?.t ?? 0))}s.`}</span>}
      {pours.length > 0 && (
        <ol className="cf-pours">
          {pours.map((p, i) => (
            <li key={`${i}-${p.t}`} className={running ? '' : 'is-editable'}>
              <span>{name(i)}</span>
              {running
                ? <span className="cf-pour-t">{p.start !== undefined ? `${formatDuration(p.start)}–` : ''}{formatDuration(p.t)}</span>
                : <PourTime value={p.t} label={`${name(i)}: ended at`} onCommit={(v) => onPours(editPour(pours, i, v, String(p.g ?? '')))} />}
              <span className="cf-num cf-pour-g">
                <input type="text" inputMode="numeric" value={p.g ?? ''} placeholder={plan[i]?.g ? String(plan[i].g) : 'to'} aria-label={`${name(i)}: scale weight after it, grams`} onChange={(e) => setGrams(i, e.target.value)} />
                <span className="cf-unit">g</span>
              </span>
              {!running && <button type="button" className="cf-x cf-pour-x" aria-label={`Remove ${name(i)}`} onClick={() => onPours(pours.filter((_, j) => j !== i))}>×</button>}
            </li>
          ))}
        </ol>
      )}
      {!running && adding && (
        <PourAdd
          after={pours.at(-1)?.t ?? 0}
          onAdd={(time, grams) => { const next = editPour(pours, pours.length, time, grams); if (next !== pours) { onPours(next); setAdding(false); } return next !== pours; }}
          onCancel={() => setAdding(false)}
        />
      )}
      {!running && !adding && pours.length < 20 && (
        <button type="button" className="cf-link cf-pour-add" onClick={() => setAdding(true)}>＋ Add a pour{pours.length ? '' : ' by hand'}</button>
      )}
      {!running && !pours.length && !adding && <span className="cf-timer-lap">The timer starts with your first pour. Tap “Pour done” when each pour stops and “Start pour” when the next begins, or add them by hand afterwards.</span>}
      {done !== null && !running && <span className="cf-timer-lap">Filled in the time{pours.length ? ' and pours' : ''}.</span>}
    </div>
  );
}

/** A pour's end time, typed as m:ss and saved when the field is left. */
function PourTime({ value, label, onCommit }: { value: number; label: string; onCommit: (text: string) => void }) {
  const [text, setText] = useState(formatDuration(value));
  return (
    <input className="cf-pour-time" type="text" inputMode="text" value={text} aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (text !== formatDuration(value)) onCommit(text); setText(formatDuration(value)); }}
      onKeyDown={(e) => { if (lowerKey(e) === 'enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }} />
  );
}

/** A pour added after the brew: when it ended and the weight it went to. */
function PourAdd({ after, onAdd, onCancel }: { after: number; onAdd: (time: string, grams: string) => boolean; onCancel: () => void }) {
  const [time, setTime] = useState('');
  const [grams, setGrams] = useState('');
  const [bad, setBad] = useState(false);
  const add = () => setBad(!onAdd(time, grams));
  return (
    <div className="cf-pour-new" role="group" aria-label="Add a pour">
      <input type="text" inputMode="text" value={time} placeholder={formatDuration(after + 30)} aria-label="New pour ended at, m:ss" aria-invalid={bad || undefined} autoFocus
        onChange={(e) => { setTime(e.target.value); setBad(false); }} onKeyDown={(e) => { if (lowerKey(e) === 'enter') { e.preventDefault(); add(); } }} />
      <span className="cf-num cf-pour-g">
        <input type="text" inputMode="numeric" value={grams} placeholder="to" aria-label="New pour: scale weight after it, grams" onChange={(e) => setGrams(e.target.value)} onKeyDown={(e) => { if (lowerKey(e) === 'enter') { e.preventDefault(); add(); } }} />
        <span className="cf-unit">g</span>
      </span>
      <button type="button" className="btn btn-primary cf-btn-sm" onClick={add}>Add</button>
      <button type="button" className="cf-link" onClick={onCancel}>Cancel</button>
      {bad && <span className="cf-timer-lap">Type the time it ended, like 1:30.</span>}
    </div>
  );
}
