'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { brewFromForm, closePour, formFrom, formProblem, formRatio, pourTargets, timerResult, type BrewForm, type PourTarget } from '@/lib/coffee/form';
import {
  brewDefaults, capacityProblem, describeScale, filterForBrewer, filtersFor, formatDuration, formatGrind, formatRatio, grindNumber,
  methodInfo, methodList, shiftGrind, type MethodId, type PourMark,
} from '@/lib/coffee/model';
import { useSitePopup } from '@/components/SitePopup';
import { useSheet } from '@/components/ui/useSheet';
import { BeanPicker, finerDelta, GearPicker, PhotoPicker, TastePicker, useWakeLock } from './BrewSheet';
import { Field, NumberInput, Stars } from './ui';
import type { CoffeeApi } from './useCoffee';

// The guided brew (ticket zkNyrWeY): one thing at a time, on the whole screen. Set up, check
// the recipe, brew with a big timer that says what to pour to next, then taste. It saves the
// same brew the form does; the form stays for quick logging and edits.

type Step = 'setup' | 'recipe' | 'brew' | 'taste';
const STEPS: { id: Step; label: string }[] = [
  { id: 'setup', label: 'Set up' }, { id: 'recipe', label: 'Recipe' }, { id: 'brew', label: 'Brew' }, { id: 'taste', label: 'Taste' },
];

export default function BrewGuide({ api, initial, onClose }: { api: CoffeeApi; initial: BrewForm; onClose: () => void }) {
  const { data } = api;
  const unit = data.settings.tempUnit;
  const [form, setForm] = useState(initial);
  const [step, setStep] = useState<Step>('setup');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const touched = useRef(false);
  const info = methodInfo(form.method);
  const has = (f: Parameters<typeof info.fields.includes>[0]) => info.fields.includes(f);
  const set = (patch: Partial<BrewForm>, recipe = true) => { if (recipe) touched.current = true; setForm((f) => ({ ...f, ...patch })); setProblem(''); };
  const follow = (method: MethodId, beanId: string) => {
    if (touched.current) { setForm((f) => ({ ...f, method, beanId })); return; }
    const next = formFrom(brewDefaults(data, { method, beanId: beanId || undefined }), { id: form.id, at: new Date(), unit });
    setForm((f) => ({ ...next, at: f.at, beanId, method }));
  };
  useWakeLock(true);
  const { confirm, popup } = useSitePopup();
  // Closing mid-brew loses the timer and its pours, so that asks first, from × or Escape.
  const leave = async () => {
    if (step !== 'brew' || await confirm({ title: 'Stop this brew?', message: 'It isn’t saved yet, and the timer and pours go with it.', confirmLabel: 'Stop the brew', cancelLabel: 'Keep brewing', danger: true })) onClose();
  };
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useSheet({ overlay, panel, onClose: () => void leave() });

  const index = STEPS.findIndex((s) => s.id === step);
  const go = (to: Step) => { setStep(to); setProblem(''); document.querySelector('.cf-guide-body')?.scrollTo({ top: 0 }); };
  const next = () => {
    if (step === 'recipe') { const p = formProblem(form); if (p) { setProblem(p); return; } }
    if (index < STEPS.length - 1) go(STEPS[index + 1].id);
  };
  const save = async () => {
    const p = formProblem(form);
    if (p) { setProblem(p); return; }
    setSaving(true);
    const ok = await api.dispatch({ type: 'save-brew', brew: brewFromForm(form, unit) });
    setSaving(false);
    if (ok) onClose();
  };

  const brewer = data.equipment.find((e) => e.id === form.brewerId);
  const grinder = data.equipment.find((e) => e.id === form.grinderId);
  const ratio = formRatio(form);
  const tooMuch = capacityProblem(brewer, Number(form.water), form.method);
  const targets = pourTargets(form);

  return createPortal(
    <div ref={overlay} className="cf-overlay cf-guide">
      <div ref={panel} tabIndex={-1} className="cf-guide-panel" role="dialog" aria-modal="true" aria-label="Brew step by step">
        <header className="cf-guide-head">
          <button type="button" className="cf-x" onClick={() => void leave()} aria-label="Close">×</button>
          <ol className="cf-guide-steps">
            {STEPS.map((s, i) => (
              <li key={s.id} className={i === index ? 'is-on' : i < index ? 'is-done' : ''}>
                <button type="button" disabled={i > index} onClick={() => go(s.id)}>{i < index ? '✓' : i + 1}<span>{s.label}</span></button>
              </li>
            ))}
          </ol>
        </header>

        <div className="cf-guide-body">
          {step === 'setup' && (
            <div className="cf-stack">
              <section className="cf-sec">
                <h3>Method</h3>
                <div className="cf-methods" role="group" aria-label="Brew method">
                  {methodList().map((m) => (
                    <button key={m.id} type="button" className={`cf-method${form.method === m.id ? ' is-on' : ''}`} aria-pressed={form.method === m.id} onClick={() => follow(m.id, form.beanId)}>
                      <span className="cf-method-icon" aria-hidden>{m.icon}</span><span>{m.short}</span>
                    </button>
                  ))}
                </div>
              </section>
              <section className="cf-sec">
                <h3>Beans</h3>
                <BeanPicker api={api} value={form.beanId} onChange={(id) => follow(form.method, id)} />
              </section>
              <section className="cf-sec">
                <h3>Gear</h3>
                <GearPicker api={api} kind="brewer" label="Brewer" value={form.brewerId} method={form.method}
                  onChange={(id) => {
                    const picked = data.equipment.find((e) => e.id === id);
                    const filterId = filterForBrewer(data, id || undefined, form.filterId) ?? '';
                    if (picked?.method && picked.method !== form.method) { follow(picked.method, form.beanId); setForm((f) => ({ ...f, brewerId: id, filterId })); } else set({ brewerId: id, filterId }, false);
                  }} />
                {has('grind') && <GearPicker api={api} kind="grinder" label="Grinder" value={form.grinderId} onChange={(id) => set({ grinderId: id }, false)} />}
                {has('filter') && (
                  <GearPicker api={api} kind="filter" label="Filter" value={form.filterId} items={filtersFor(data, form.brewerId || undefined, form.filterId)}
                    newFits={form.brewerId || undefined} onChange={(id) => set({ filterId: id }, false)} />
                )}
                {has('kettle') && <GearPicker api={api} kind="kettle" label="Kettle" value={form.kettleId} onChange={(id) => set({ kettleId: id }, false)} />}
                {has('scale') && <GearPicker api={api} kind="scale" label="Scale" value={form.scaleId} onChange={(id) => set({ scaleId: id }, false)} />}
                <GearPicker api={api} kind="water" label="Water" value={form.waterId} onChange={(id) => set({ waterId: id }, false)} />
              </section>
            </div>
          )}

          {step === 'recipe' && (
            <div className="cf-stack">
              <p className="cf-guide-lead">{info.icon} {info.label}{brewer ? ` · ${brewer.name}` : ''}. Starting from your last brew like this; change anything.</p>
              <div className="cf-grid">
                <Field label="Coffee"><NumberInput value={form.dose} onChange={(v) => set({ dose: v })} unit="g" ariaLabel="Coffee in, grams" /></Field>
                <Field label={info.waterLabel}><NumberInput value={form.water} onChange={(v) => set({ water: v })} unit="g" ariaLabel={`${info.waterLabel}, grams`} /></Field>
                <div className="cf-ratio-box"><span className="cf-field-label">Ratio</span><strong>{formatRatio(ratio)}</strong></div>
              </div>
              {tooMuch && <p className="cf-warn" role="status">{tooMuch}</p>}
              {has('grind') && <Field label="Grind setting" hint={grinder?.scale ? `${grinder.name}: ${describeScale(grinder.scale)}` : grinder ? grinder.name : undefined}>
                <span className="cf-stepper">
                  <button type="button" className="cf-step" aria-label="Finer" disabled={grindNumber(form.grindSetting) === undefined}
                    onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(grinder, form.grindSetting, true), grinder?.scale) })}>−</button>
                  <input type="text" value={form.grindSetting} placeholder={grinder?.scale ? formatGrind((grinder.scale.min + grinder.scale.max) / 2, grinder.scale.marks) : 'e.g. 22 clicks'} onChange={(e) => set({ grindSetting: e.target.value })} />
                  <button type="button" className="cf-step" aria-label="Coarser" disabled={grindNumber(form.grindSetting) === undefined}
                    onClick={() => set({ grindSetting: shiftGrind(form.grindSetting, finerDelta(grinder, form.grindSetting, false), grinder?.scale) })}>+</button>
                </span>
              </Field>}
              <div className="cf-grid">
                {has('temp') && <Field label="Water temp"><NumberInput value={form.temp} onChange={(v) => set({ temp: v })} unit={`°${unit}`} ariaLabel={`Water temperature, °${unit}`} /></Field>}
                {has('bloom') && <Field label="Bloom water"><NumberInput value={form.bloomWater} onChange={(v) => set({ bloomWater: v })} unit="g" ariaLabel="Bloom water, grams" /></Field>}
                {has('pours') && <Field label="Pours"><NumberInput value={form.pours} onChange={(v) => set({ pours: v })} inputMode="numeric" ariaLabel="Number of pours" /></Field>}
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
              {targets.length > 0 && (
                <div className="cf-guide-plan">
                  <span className="cf-field-label">{form.pourPlan.length ? 'Your pours last time' : 'The pours'}</span>
                  <ol>{targets.map((t) => <li key={t.label}><span>{t.label}</span>{t.g ? <strong>to {t.g} g</strong> : <strong>—</strong>}{t.t !== undefined && <small>by {formatDuration(t.t)}</small>}</li>)}</ol>
                </div>
              )}
            </div>
          )}

          {step === 'brew' && (
            <GuideTimer
              method={form.method}
              targets={targets}
              prep={[
                has('filter') ? { label: 'Rinse the filter and preheat the brewer', done: form.rinsed, toggle: () => set({ rinsed: !form.rinsed }, false) } : null,
                has('grind') ? { label: `Grind ${form.dose || '?'} g${form.grindSetting ? ` at ${form.grindSetting}` : ''}`, done: undefined, toggle: undefined } : { label: `Measure ${form.dose || '?'} g of coffee`, done: undefined, toggle: undefined },
                { label: `${has('kettle') || has('temp') ? `Heat the water${has('temp') && form.temp ? ` to ${form.temp}°${unit}` : ''}, put` : 'Put'} the coffee in${has('scale') ? ' and tare the scale' : ''}${has('setting') && form.setting ? `; set it to ${form.setting}` : ''}`, done: undefined, toggle: undefined },
              ]}
              onDone={(total, pourLog) => { set(timerResult(form, total, pourLog)); go('taste'); }}
            />
          )}

          {step === 'taste' && (
            <div className="cf-stack">
              <p className="cf-guide-lead">{form.brewTime ? `Brewed in ${form.brewTime}. ` : ''}How is it? You can also rate it later from the log.</p>
              <div className="cf-rate-row">
                <Stars value={form.rating} onChange={(rating) => set({ rating }, false)} size="lg" label="How good was it?" />
                <span className="cf-rate-text">{form.rating ? `${form.rating} / 5` : 'Not rated yet'}</span>
              </div>
              <TastePicker data={data} value={form.tasteNotes} onChange={(tasteNotes) => set({ tasteNotes }, false)} />
              <Field label="Notes"><textarea rows={2} value={form.notes} maxLength={2000} placeholder="What you'd change next time…" onChange={(e) => set({ notes: e.target.value }, false)} /></Field>
              {/* A photo of the cup or the grounds before saving (sWBXb2-b), as the brew form has. */}
              <section className="cf-sec">
                <h3>Photo</h3>
                <PhotoPicker value={form.photo} onChange={(photo) => set({ photo }, false)} />
              </section>
            </div>
          )}
        </div>

        {step !== 'brew' && (
          <footer className="cf-guide-foot">
            {problem && <p className="cf-error" role="alert">{problem}</p>}
            <div className="cf-foot-row">
              {index > 0 && <button type="button" className="btn btn-secondary" onClick={() => go(STEPS[index - 1].id)}>Back</button>}
              <span className="cf-grow" />
              {step === 'taste'
                ? <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save brew'}</button>
                : <button type="button" className="btn btn-primary" onClick={next}>{step === 'recipe' ? 'Start brewing' : 'Next'}</button>}
            </div>
          </footer>
        )}
      </div>
      {popup}
    </div>,
    document.body,
  );
}

type Prep = { label: string; done?: boolean; toggle?: () => void } | null;

/** The big timer: what to do before, then each pour's target, "Pour done" and "Finish". */
function GuideTimer({ method, targets, prep, onDone }: {
  method: MethodId;
  targets: PourTarget[];
  prep: Prep[];
  onDone: (total: number, pourLog: PourMark[]) => void;
}) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [marks, setMarks] = useState<PourMark[]>([]);
  // When the pour under way began (VjgW5586); null while it sits between pours. The first
  // pour begins with the clock.
  const [pouringFrom, setPouringFrom] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const t = window.setInterval(tick, 250);
    return () => window.clearInterval(t);
  }, [startedAt]);
  const since = () => Math.max(0, Math.round((Date.now() - startedAt!) / 1000));
  const current = targets[marks.length];
  const bloomy = methodInfo(method).fields.includes('bloom');
  const label = current?.label ?? (bloomy && !marks.length ? 'Bloom' : `Pour ${marks.length + (bloomy ? 0 : 1)}`);

  if (startedAt === null) {
    return (
      <div className="cf-guide-ready">
        <ul className="cf-guide-prep">
          {prep.filter((p): p is NonNullable<Prep> => !!p).map((p) => (
            <li key={p.label}>
              {p.toggle ? <label className="cf-check"><input type="checkbox" checked={!!p.done} onChange={p.toggle} /> {p.label}</label> : <span>• {p.label}</span>}
            </li>
          ))}
        </ul>
        {targets[0] && <p className="cf-guide-lead">First: <strong>{targets[0].label.toLowerCase()} to {targets[0].g ? `${targets[0].g} g` : 'your weight'}</strong>.</p>}
        <button type="button" className="btn btn-primary cf-guide-big" onClick={() => { setStartedAt(Date.now()); setMarks([]); setPouringFrom(0); }}>⏱ Start pouring</button>
        <p className="cf-guide-hint">The clock starts with your first pour. Tap when each pour stops and when the next one starts.</p>
      </div>
    );
  }

  const pouring = pouringFrom !== null;
  const late = pouring ? current?.t !== undefined && elapsed > current.t : current?.start !== undefined && elapsed > current.start;
  const stopPour = (log: PourMark[]) => closePour(log, pouringFrom, since(), current?.g);
  // Finishing mid-pour closes that pour first.
  const finish = () => onDone(Math.max(1, since()), pouring ? stopPour(marks) : marks);
  const restedFor = elapsed - (marks.at(-1)?.t ?? 0);
  return (
    <div className="cf-guide-run">
      <div className="cf-guide-clock" aria-live="off">{formatDuration(elapsed)}</div>
      <div className={`cf-guide-now${pouring ? ' is-pouring' : ''}`}>
        {pouring ? (
          <>
            <span className="cf-field-label">Pouring · {Math.max(0, elapsed - pouringFrom)}s</span>
            <strong>{label}{current?.g ? ` → ${current.g} g` : ''}</strong>
            {current?.t !== undefined && <small className={late ? 'is-late' : ''}>stopped at {formatDuration(current.t)} last time</small>}
          </>
        ) : current ? (
          <>
            <span className="cf-field-label">Resting · {Math.max(0, restedFor)}s</span>
            <strong>Next: {label}{current.g ? ` → ${current.g} g` : ''}</strong>
            {current.start !== undefined && <small className={late ? 'is-late' : ''}>started at {formatDuration(current.start)} last time</small>}
          </>
        ) : (
          <><span className="cf-field-label">All poured · {Math.max(0, restedFor)}s</span><strong>Let it draw down, then Finish</strong></>
        )}
      </div>
      <div className="cf-guide-actions">
        {pouring ? (
          <button type="button" className="btn btn-secondary cf-guide-big" onClick={() => { setMarks(stopPour); setPouringFrom(null); }}>Stop pouring</button>
        ) : (
          <button type="button" className="btn btn-secondary cf-guide-big" disabled={marks.length >= 20} onClick={() => setPouringFrom(since())}>Start {current ? label.toLowerCase() : 'another pour'}</button>
        )}
        <button type="button" className="btn btn-primary cf-guide-big" onClick={finish}>Finish</button>
      </div>
      {marks.length > 0 && (
        <ol className="cf-pours">
          {marks.map((p, i) => (
            <li key={i}>
              <span>{targets[i]?.label ?? `Mark ${i + 1}`}</span>
              <span className="cf-pour-t">{p.start !== undefined ? `${formatDuration(p.start)}–` : ''}{formatDuration(p.t)}</span>
              <span className="cf-num cf-pour-g">
                <input type="text" inputMode="numeric" value={p.g ?? ''} placeholder="to" aria-label={`Scale weight after step ${i + 1}, grams`}
                  onChange={(e) => { const g = Math.round(Number(e.target.value)); setMarks((m) => m.map((x, j) => (j === i ? { ...x, g: g > 0 ? g : undefined } : x))); }} />
                <span className="cf-unit">g</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
