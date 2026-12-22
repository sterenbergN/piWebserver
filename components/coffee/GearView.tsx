'use client';

import { useState } from 'react';
import { useSpotlight } from '@/components/useSpotlight';
import { spotId } from '@/lib/search-mine-kinds';
import {
  beanUsage, BREW_FIELDS, CUP_ML, daysOffRoast, describeCups, describeScale, EQUIPMENT_KINDS, gearOf, GRIND_MARKS, isOwnMethodId, METHOD_KINDS, methodInfo,
  methodList, METHODS, ROAST_LEVELS, type BrewField, type MethodConfig, type MethodInfo,
  type Bean, type Equipment, type EquipmentKind, type GrindScale, type MethodId,
  roastText,
} from '@/lib/coffee/model';
import { useSitePopup } from '@/components/SitePopup';
import { useToast } from '@/components/ui/toast';
import { PhotoPicker } from './BrewSheet';
import { Field, Sheet } from './ui';
import { newCoffeeId, type CoffeeApi } from './useCoffee';

/** Beans, equipment and the temperature unit. */
export default function GearView({ api, now }: { api: CoffeeApi; now: Date }) {
  const { data } = api;
  const [bean, setBean] = useState<Bean | null>(null);
  const [item, setItem] = useState<Equipment | null>(null);
  const [method, setMethod] = useState<MethodConfig | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const methods = methodList({ hidden: true });
  const hiddenCount = methods.filter((m) => m.hidden).length;
  const [showDone, setShowDone] = useState(false);
  const active = data.beans.filter((b) => !b.finished);
  const finished = data.beans.filter((b) => b.finished);
  // A search result points at one bag (#gear&at-…), which may be a finished one.
  useSpotlight(true, (id) => { if (finished.some((b) => b.id === id)) setShowDone(true); });

  return (
    <div className="cf-stack">
      <section className="cf-card">
        <div className="cf-card-head">
          <h2 className="cf-card-title">Beans</h2>
          <button type="button" className="btn btn-primary cf-btn-sm" onClick={() => setBean({ id: newCoffeeId(), name: '', roaster: '' })}>＋ Add beans</button>
        </div>
        {!active.length && <p className="cf-sub">No open bags. Add the beans you’re brewing to track freshness, what’s left in the bag and which ones you like best.</p>}
        <ul className="cf-bean-grid">
          {active.map((b) => <BeanCard key={b.id} api={api} bean={b} now={now} onEdit={() => setBean(b)} />)}
        </ul>
        {finished.length > 0 && (
          <>
            <button type="button" className="cf-link" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} finished bags ({finished.length})</button>
            {showDone && <ul className="cf-bean-grid is-done">{finished.map((b) => <BeanCard key={b.id} api={api} bean={b} now={now} onEdit={() => setBean(b)} />)}</ul>}
          </>
        )}
      </section>

      <section className="cf-card">
        <div className="cf-card-head">
          <h2 className="cf-card-title">Equipment</h2>
          <button type="button" className="btn btn-primary cf-btn-sm" onClick={() => setItem({ id: newCoffeeId(), kind: 'grinder', name: '' })}>＋ Add gear</button>
        </div>
        {!data.equipment.length && <p className="cf-sub">Add your brewers, grinder, kettle and filters once; then a brew is a few taps.</p>}
        <div className="cf-gear-groups">
          {EQUIPMENT_KINDS.map((k) => {
            const items = data.equipment.filter((e) => e.kind === k.id);
            if (!items.length) return null;
            return (
              <div key={k.id} className="cf-gear-group">
                <h3><span aria-hidden>{k.icon}</span> {k.plural}</h3>
                <ul>
                  {items.map((e) => {
                    const uses = data.brews.filter((b) => gearOf(b).includes(e.id)).length;
                    const fits = e.fits?.map((id) => data.equipment.find((x) => x.id === id)?.name).filter(Boolean);
                    return (
                      <li key={e.id} className={e.retired ? 'is-retired' : ''}>
                        <button type="button" className="cf-gear-item" onClick={() => setItem(e)}>
                          <strong>{e.name}</strong>
                          <small>
                            {[
                              e.method ? methodInfo(e.method).label : '',
                              e.cups ? describeCups(e.cups) : '',
                              e.grindType ? (e.grindType === 'hand' ? '✋ hand' : '🔌 electric') : '',
                              e.scale ? describeScale(e.scale) : '',
                              e.kind === 'grinder' ? (e.higherIsFiner ? 'higher = finer' : 'lower = finer') : '',
                              fits?.length ? `fits ${fits.join(', ')}` : '',
                              `${uses} brew${uses === 1 ? '' : 's'}`, e.retired ? 'put away' : '',
                            ].filter(Boolean).join(' · ')}
                          </small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="cf-card">
        <div className="cf-card-head">
          <h2 className="cf-card-title">Methods</h2>
          <button type="button" className="btn btn-primary cf-btn-sm" onClick={() => setMethod({ id: `m-${newCoffeeId()}`, label: '', kind: 'immersion' })}>＋ Add a method</button>
        </div>
        <p className="cf-sub">Choose what each method asks for: a drip machine with just a setting like Bold, a siphon with no kettle. Add your own, like French press then filtered, and hide the ones you never use.</p>
        <ul className="cf-method-list">
          {methods.filter((m) => showHidden || !m.hidden).map((m) => {
            const uses = data.brews.filter((b) => b.method === m.id).length;
            return (
              <li key={m.id} className={m.hidden ? 'is-retired' : ''}>
                <button type="button" className="cf-gear-item" onClick={() => setMethod(data.methods.find((c) => c.id === m.id) ?? { id: m.id })}>
                  <strong><span aria-hidden>{m.icon}</span> {m.label}{m.own ? <> <small className="cf-chip-tag">yours</small></> : null}</strong>
                  <small>{[fieldSummary(m), uses ? `${uses} brew${uses === 1 ? '' : 's'}` : '', m.hidden ? 'hidden' : ''].filter(Boolean).join(' · ')}</small>
                </button>
              </li>
            );
          })}
        </ul>
        {hiddenCount > 0 && <button type="button" className="cf-link" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Hide' : 'Show'} hidden methods ({hiddenCount})</button>}
      </section>

      <section className="cf-card">
        <h2 className="cf-card-title">Settings</h2>
        <div className="cf-row">
          <span>Temperatures in</span>
          <div className="cf-seg" role="group" aria-label="Temperature unit">
            {(['C', 'F'] as const).map((u) => (
              <button key={u} type="button" className={data.settings.tempUnit === u ? 'is-on' : ''} aria-pressed={data.settings.tempUnit === u} onClick={() => void api.dispatch({ type: 'settings', settings: { tempUnit: u } })}>°{u}</button>
            ))}
          </div>
        </div>
      </section>

      {bean && <BeanSheet api={api} bean={bean} onClose={() => setBean(null)} />}
      {item && <GearSheet api={api} item={item} onClose={() => setItem(null)} />}
      {method && <MethodSheet api={api} config={method} onClose={() => setMethod(null)} />}
    </div>
  );
}

function BeanCard({ api, bean, now, onEdit }: { api: CoffeeApi; bean: Bean; now: Date; onEdit: () => void }) {
  const use = beanUsage(api.data, bean);
  const days = daysOffRoast({ at: now.toISOString() }, bean);
  const left = use.left !== undefined && bean.bagGrams ? use.left / bean.bagGrams : undefined;
  return (
    <li id={spotId(bean.id)}>
      <button type="button" className="cf-bean" onClick={onEdit}>
        <span className="cf-bean-top">
          {bean.photo && <img className="cf-bean-photo" src={`/api/coffee/photo/${bean.photo}`} alt="" loading="lazy" />}
          <strong>{bean.name}</strong>
          {days !== undefined && <span className={`cf-fresh ${days < 4 ? 'is-new' : days > 35 ? 'is-old' : 'is-ok'}`}>{days}d off roast</span>}
        </span>
        <span className="cf-sub">{[bean.roaster, bean.origin, bean.process, roastText(bean)].filter(Boolean).join(' · ') || 'No details yet'}</span>
        {!!bean.tastingNotes?.length && <span className="cf-sub">{bean.tastingNotes.join(' · ')}</span>}
        {(bean.bestBy || bean.price !== undefined) && (
          <span className="cf-sub">{[bean.bestBy && `best by ${bean.bestBy}`, bean.price !== undefined && (bean.bagGrams ? `${bean.price} a bag (${(bean.price / bean.bagGrams * 15).toFixed(2)} a 15 g cup)` : `${bean.price} a bag`)].filter(Boolean).join(' · ')}</span>
        )}
        <span className="cf-bean-use">
          {use.brews} brew{use.brews === 1 ? '' : 's'} · {use.used} g used{use.left !== undefined ? ` · ${use.left} g left` : ''}
        </span>
        {left !== undefined && <span className="cf-bag" aria-hidden><span style={{ width: `${Math.round(left * 100)}%` }} /></span>}
      </button>
    </li>
  );
}

function BeanSheet({ api, bean, onClose }: { api: CoffeeApi; bean: Bean; onClose: () => void }) {
  const [b, setB] = useState(bean);
  const [dateKind, setDateKind] = useState<'roast' | 'best'>(bean.bestBy && !bean.roastDate ? 'best' : 'roast');
  const [price, setPrice] = useState(bean.price === undefined ? '' : String(bean.price));
  const [tasting, setTasting] = useState((bean.tastingNotes ?? []).join(', '));
  const exists = api.data.beans.some((x) => x.id === bean.id);
  const used = api.data.brews.some((x) => x.beanId === bean.id);
  const { confirm, popup } = useSitePopup();
  const toast = useToast();
  const save = async () => { if (await api.dispatch({ type: 'save-bean', bean: b })) onClose(); };
  const remove = async () => {
    // Beans no brew used are deleted, and their photo goes from the server, so those with one ask first.
    if (!used && bean.photo && !(await confirm({ title: `Delete ${bean.name}?`, message: 'Their photo goes too.', confirmLabel: 'Delete', danger: true }))) return;
    if (!(await api.dispatch({ type: 'remove-bean', id: bean.id }))) return;
    if (!used && !bean.photo) toast.show(`Deleted ${bean.name}.`, { action: { label: 'Undo', run: () => void api.dispatch({ type: 'save-bean', bean }) } });
    onClose();
  };
  return (
    <Sheet title={exists ? 'Beans' : 'New beans'} onClose={onClose} footer={(
      <div className="cf-foot-row">
        {exists && (
          <button type="button" className="cf-link cf-danger" onClick={() => void remove()}>{used ? 'Mark finished' : 'Delete'}</button>
        )}
        {exists && bean.finished && <button type="button" className="cf-link" onClick={async () => { if (await api.dispatch({ type: 'save-bean', bean: { ...b, finished: false } })) onClose(); }}>Open again</button>}
        <span className="cf-grow" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!b.name.trim()} onClick={save}>Save</button>
        {popup}
      </div>
    )}>
      <div className="cf-grid">
        <Field label="Name" className="cf-span-2"><input autoFocus type="text" value={b.name} maxLength={80} placeholder="Ethiopia Guji Natural" onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
        <Field label="Roaster"><input type="text" value={b.roaster} maxLength={60} onChange={(e) => setB({ ...b, roaster: e.target.value })} /></Field>
        <Field label="Origin"><input type="text" value={b.origin ?? ''} maxLength={60} placeholder="Guji, Ethiopia" onChange={(e) => setB({ ...b, origin: e.target.value })} /></Field>
        <Field label="Process"><input type="text" value={b.process ?? ''} maxLength={40} placeholder="Washed, natural…" list="cf-processes" onChange={(e) => setB({ ...b, process: e.target.value })} /></Field>
        <Field label="Roast" hint="what the bag says">
          <select value={b.roastLevel ?? ''} onChange={(e) => setB({ ...b, roastLevel: (e.target.value || undefined) as Bean['roastLevel'] })}>
            <option value="">—</option>
            {ROAST_LEVELS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Actual roast" hint="how dark they look to you">
          <select value={b.actualRoast ?? ''} onChange={(e) => setB({ ...b, actualRoast: (e.target.value || undefined) as Bean['actualRoast'] })}>
            <option value="">Same as the bag</option>
            {ROAST_LEVELS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <div className="cf-span-2 cf-bean-photo-pick">
          <span className="cf-field-label">Photo of the beans <span className="cf-h-note">in daylight, on something white, to judge the roast by colour</span></span>
          <PhotoPicker value={b.photo ?? ''} alt={`${b.name || 'The beans'}: photo`} onChange={(photo) => setB({ ...b, photo: photo || undefined })} />
          <RoastScale />
        </div>
        <Field label={dateKind === 'best' ? 'Best by' : 'Roast date'} hint={(
          <span className="cf-seg" role="group" aria-label="Date on the bag">
            <button type="button" className={dateKind === 'roast' ? 'is-on' : ''} aria-pressed={dateKind === 'roast'} onClick={() => setDateKind('roast')}>Roasted</button>
            <button type="button" className={dateKind === 'best' ? 'is-on' : ''} aria-pressed={dateKind === 'best'} onClick={() => setDateKind('best')}>Best by</button>
          </span>
        )}>
          {dateKind === 'best'
            ? <input type="date" value={b.bestBy ?? ''} onChange={(e) => setB({ ...b, bestBy: e.target.value || undefined })} />
            : <input type="date" value={b.roastDate ?? ''} onChange={(e) => setB({ ...b, roastDate: e.target.value || undefined })} />}
        </Field>
        <Field label="Price" hint="for the whole bag"><input type="text" inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); const n = Number(e.target.value.replace(',', '.')); setB({ ...b, price: e.target.value.trim() && n > 0 ? n : undefined }); }} /></Field>
        <Field label="Bag size" hint="to see what's left"><span className="cf-num"><input type="text" inputMode="numeric" value={b.bagGrams ?? ''} onChange={(e) => setB({ ...b, bagGrams: e.target.value ? Number(e.target.value) || undefined : undefined })} /><span className="cf-unit">g</span></span></Field>
        <Field label="Tasting notes" hint="from the bag, separated by commas" className="cf-span-2"><input type="text" value={tasting} maxLength={400} placeholder="Blueberry, jasmine, cocoa" onChange={(e) => { setTasting(e.target.value); setB({ ...b, tastingNotes: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) }); }} /></Field>
        <Field label="Notes" className="cf-span-2"><textarea rows={2} value={b.notes ?? ''} maxLength={1000} placeholder="Where it's from, what you thought…" onChange={(e) => setB({ ...b, notes: e.target.value })} /></Field>
      </div>
      <datalist id="cf-processes">{['Washed', 'Natural', 'Honey', 'Anaerobic', 'Wet-hulled', 'Decaf'].map((p) => <option key={p} value={p} />)}</datalist>
    </Sheet>
  );
}

function GearSheet({ api, item, onClose }: { api: CoffeeApi; item: Equipment; onClose: () => void }) {
  const [e, setE] = useState(item);
  const exists = api.data.equipment.some((x) => x.id === item.id);
  const used = api.data.brews.some((b) => gearOf(b).includes(item.id));
  const brewers = api.data.equipment.filter((x) => x.kind === 'brewer' && (!x.retired || e.fits?.includes(x.id)));
  const [markCount, setMarkCount] = useState(item.scale?.marks ?? 1);
  const [scaleText, setScaleText] = useState({ min: item.scale ? String(item.scale.min) : '', max: item.scale ? String(item.scale.max) : '' });
  const [cupsText, setCupsText] = useState({ min: item.cups ? String(item.cups.min) : '', max: item.cups ? String(item.cups.max) : '' });
  const setScale = (patch: Partial<{ min: string; max: string; marks: number }>) => {
    const next = { ...scaleText, ...patch };
    setScaleText({ min: next.min, max: next.max });
    const min = Number(next.min.replace(',', '.'));
    const max = Number(next.max.replace(',', '.'));
    const marks = patch.marks ?? markCount;
    const scale: GrindScale | undefined = next.min.trim() && next.max.trim() && max > min ? { min, max, marks } : undefined;
    setE({ ...e, scale });
    setMarkCount(marks);
  };

  const setCups = (patch: Partial<{ min: string; max: string }>) => {
    const next = { ...cupsText, ...patch };
    setCupsText(next);
    const min = Number(next.min.replace(',', '.')) || 0;
    const max = Number(next.max.replace(',', '.')) || 0;
    setE({ ...e, cups: min || max ? { min: min || max, max: max || min } : undefined });
  };
  const toast = useToast();
  const save = async () => { if (await api.dispatch({ type: 'save-equipment', item: e })) onClose(); };
  const remove = async () => {
    if (!(await api.dispatch({ type: 'remove-equipment', id: item.id }))) return;
    if (!used) toast.show(`Deleted ${item.name}.`, { action: { label: 'Undo', run: () => void api.dispatch({ type: 'save-equipment', item }) } });
    onClose();
  };
  return (
    <Sheet title={exists ? e.name || 'Equipment' : 'New equipment'} onClose={onClose} footer={(
      <div className="cf-foot-row">
        {exists && !item.retired && (
          <button type="button" className="cf-link cf-danger" onClick={() => void remove()}>{used ? 'Put away' : 'Delete'}</button>
        )}
        {item.retired && <button type="button" className="cf-link" onClick={async () => { if (await api.dispatch({ type: 'save-equipment', item: { ...e, retired: false } })) onClose(); }}>Bring back</button>}
        <span className="cf-grow" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!e.name.trim()} onClick={save}>Save</button>
      </div>
    )}>
      <div className="cf-stack is-tight">
        <div className="cf-chips" role="group" aria-label="Kind">
          {EQUIPMENT_KINDS.map((k) => (
            <button key={k.id} type="button" className={`cf-chip${e.kind === k.id ? ' is-on' : ''}`} aria-pressed={e.kind === k.id} onClick={() => setE({ ...e, kind: k.id as EquipmentKind })}><span aria-hidden>{k.icon}</span>{k.label}</button>
          ))}
        </div>
        <Field label="Name"><input autoFocus type="text" value={e.name} maxLength={60} placeholder={e.kind === 'grinder' ? 'Comandante C40' : e.kind === 'brewer' ? 'Hario V60 02' : e.kind === 'kettle' ? 'Fellow Stagg EKG' : e.kind === 'water' ? 'Filtered tap, Third Wave Water…' : e.kind === 'filter' ? 'V60 02 papers' : ''} onChange={(ev) => setE({ ...e, name: ev.target.value })} /></Field>
        {e.kind === 'brewer' && (
          <Field label="Method" hint="Picking this brewer picks the method">
            <select value={e.method ?? ''} onChange={(ev) => setE({ ...e, method: (ev.target.value || undefined) as MethodId | undefined })}>
              <option value="">—</option>
              {methodList().concat(e.method && methodInfo(e.method).hidden ? [methodInfo(e.method)] : []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
        )}
        {e.kind === 'brewer' && (
          <Field label="Cup capacity" hint={`A cup is ${CUP_ML} ml, as brewer makers count them. The brew form warns you when the water is outside this range.`}>
            <span className="cf-range-pair">
              <span className="cf-num"><input type="text" inputMode="decimal" value={cupsText.min} placeholder="1" aria-label="Fewest cups" onChange={(ev) => setCups({ min: ev.target.value })} /><span className="cf-unit">cups</span></span>
              <span aria-hidden>to</span>
              <span className="cf-num"><input type="text" inputMode="decimal" value={cupsText.max} placeholder="4" aria-label="Most cups" onChange={(ev) => setCups({ max: ev.target.value })} /><span className="cf-unit">cups</span></span>
            </span>
          </Field>
        )}
        {e.kind === 'grinder' && (
          <div className="cf-seg" role="group" aria-label="Hand or electric">
            {(['hand', 'electric'] as const).map((t) => (
              <button key={t} type="button" className={e.grindType === t ? 'is-on' : ''} aria-pressed={e.grindType === t} onClick={() => setE({ ...e, grindType: e.grindType === t ? undefined : t })}>{t === 'hand' ? '✋ Hand' : '🔌 Electric'}</button>
            ))}
          </div>
        )}
        {e.kind === 'grinder' && (
          <Field label="Settings" hint={e.scale ? `${describeScale(e.scale)}: the brew form's − and + move one mark, and a slider covers the range.` : 'The lowest and highest numbers on the dial, and how many marks each number is split into.'}>
            <span className="cf-range-pair">
              <span className="cf-num"><input type="text" inputMode="decimal" value={scaleText.min} placeholder="0" aria-label="Lowest setting" onChange={(ev) => setScale({ min: ev.target.value })} /></span>
              <span aria-hidden>to</span>
              <span className="cf-num"><input type="text" inputMode="decimal" value={scaleText.max} placeholder="40" aria-label="Highest setting" onChange={(ev) => setScale({ max: ev.target.value })} /></span>
              <select aria-label="Steps between numbers" value={markCount} onChange={(ev) => setScale({ marks: Number(ev.target.value) })}>
                {GRIND_MARKS.map((m) => <option key={m} value={m}>{m === 1 ? 'Whole numbers' : { 2: 'Halves', 3: 'Thirds', 4: 'Quarters', 5: 'Fifths', 6: 'Sixths', 8: 'Eighths', 10: 'Tenths' }[m]}</option>)}
              </select>
            </span>
          </Field>
        )}
        {e.kind === 'filter' && brewers.length > 0 && (
          <div className="cf-pick">
            <span className="cf-pick-label">Fits {e.fits?.length ? '' : '(any brewer until you pick)'}</span>
            <div className="cf-chips">
              {brewers.map((b) => {
                const on = !!e.fits?.includes(b.id);
                return (
                  <button key={b.id} type="button" className={`cf-chip${on ? ' is-on' : ''}`} aria-pressed={on}
                    onClick={() => { const fits = on ? (e.fits ?? []).filter((id) => id !== b.id) : [...(e.fits ?? []), b.id]; setE({ ...e, fits: fits.length ? fits : undefined }); }}>
                    {b.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {e.kind === 'grinder' && (
          <label className="cf-check">
            <input type="checkbox" checked={!!e.higherIsFiner} onChange={(ev) => setE({ ...e, higherIsFiner: ev.target.checked || undefined })} />
            Higher numbers are finer on this grinder (most go the other way)
          </label>
        )}
        <Field label="Notes"><textarea rows={2} value={e.notes ?? ''} maxLength={500} placeholder={e.kind === 'grinder' ? 'Zero point, burr set, how you count clicks…' : ''} onChange={(ev) => setE({ ...e, notes: ev.target.value })} /></Field>
      </div>
    </Sheet>
  );
}

/** What each roast looks like, to hold the photo against: whole beans from light to dark. */
function RoastScale() {
  return (
    <span className="cf-roast-scale" aria-label="Roast colours, light to dark">
      {ROAST_LEVELS.map((r) => <span key={r} className={`cf-roast-${r}`}><i aria-hidden />{r}</span>)}
    </span>
  );
}

/** "grinder, kettle, scale, bloom…": what a method asks for, shortly. */
function fieldSummary(m: MethodInfo): string {
  const names: Partial<Record<BrewField, string>> = { grind: 'grind', kettle: 'kettle', scale: 'scale', filter: 'filter', temp: 'temp', bloom: 'bloom', pours: 'pours', drawdown: 'drawdown', setting: 'setting', pressure: 'pressure', tds: 'TDS' };
  return m.fields.map((f) => names[f]).filter(Boolean).join(', ') || 'just the coffee, water and time';
}

/** One method: a built-in one's name, icon, fields and settings, or one's own from scratch (NW4PTxTI). */
function MethodSheet({ api, config, onClose }: { api: CoffeeApi; config: MethodConfig; onClose: () => void }) {
  const { data } = api;
  const toast = useToast();
  const own = isOwnMethodId(config.id);
  const builtin = own ? undefined : METHODS.find((m) => m.id === config.id);
  const exists = data.methods.some((m) => m.id === config.id);
  const start = methodInfo(config.id, own && !exists ? [config] : data.methods);
  const [label, setLabel] = useState(config.label ?? (own ? '' : start.label));
  const [icon, setIcon] = useState(config.icon ?? start.icon);
  const [kind, setKind] = useState(config.kind ?? start.kind);
  const [fields, setFields] = useState<BrewField[]>(start.fields);
  const [settings, setSettings] = useState((start.settings ?? []).join(', '));
  const [hidden, setHidden] = useState(!!start.hidden);
  const uses = data.brews.filter((b) => b.method === config.id).length;
  // A new method of one's own starts with the fields of the kind it brews like, until a field is ticked.
  const [touched, setTouched] = useState(exists || !own);
  const pickKind = (k: typeof kind) => {
    setKind(k);
    if (!touched) setFields(methodInfo(METHOD_KINDS.find((x) => x.id === k)!.base).fields);
  };
  const toggle = (f: BrewField) => { setTouched(true); setFields((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f])); };
  const save = async () => {
    const list = settings.split(',').map((x) => x.trim()).filter(Boolean);
    const next: MethodConfig = {
      id: config.id,
      // A built-in keeps no copy of what it already is, so later improvements to it still reach it.
      label: own || label.trim() !== builtin?.label ? label.trim() : undefined,
      icon: own || icon.trim() !== builtin?.icon ? icon.trim() || undefined : undefined,
      kind: own ? kind : undefined,
      fields: builtin && sameFields(fields, builtin.fields) ? undefined : fields,
      settings: builtin && list.join(',') === (builtin.settings ?? []).join(',') ? undefined : list,
      hidden: hidden || undefined,
    };
    const unchanged = builtin && !next.label && !next.icon && !next.fields && !next.settings && !next.hidden;
    const ok = unchanged
      ? (!exists || await api.dispatch({ type: 'remove-method', id: config.id }))
      : await api.dispatch({ type: 'save-method', method: next });
    if (ok) onClose();
  };
  const remove = async () => {
    if (!(await api.dispatch({ type: 'remove-method', id: config.id }))) return;
    if (own && !uses) toast.show(`Deleted ${config.label || 'the method'}.`, { action: { label: 'Undo', run: () => void api.dispatch({ type: 'save-method', method: config }) } });
    onClose();
  };
  return (
    <Sheet title={own ? (exists ? 'Your method' : 'New method') : `${start.label} method`} onClose={onClose} footer={(
      <div className="cf-foot-row">
        {own && exists && <button type="button" className="cf-link cf-danger" onClick={remove}>{uses ? 'Hide' : 'Delete'}</button>}
        {!own && exists && <button type="button" className="cf-link" onClick={remove}>Reset to default</button>}
        <span className="cf-grow" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!label.trim()} onClick={save}>Save</button>
      </div>
    )}>
      <div className="cf-grid">
        <Field label="Name" className="cf-span-2"><input autoFocus={own} type="text" value={label} maxLength={40} placeholder="French press, then filtered" onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Icon" hint="an emoji"><input type="text" value={icon} maxLength={8} onChange={(e) => setIcon(e.target.value)} /></Field>
      </div>
      {own && (
        <section className="cf-sec">
          <h3>Brews like <span className="cf-h-note">sets its starting recipe, usual ranges and advice</span></h3>
          <div className="cf-chips" role="group" aria-label="Brews like">
            {METHOD_KINDS.map((k) => (
              <button key={k.id} type="button" className={`cf-chip${kind === k.id ? ' is-on' : ''}`} aria-pressed={kind === k.id} onClick={() => pickKind(k.id)}>{k.label}</button>
            ))}
          </div>
        </section>
      )}
      <section className="cf-sec">
        <h3>Asks for <span className="cf-h-note">beyond the coffee, the water and the time</span></h3>
        <div className="cf-field-toggles">
          {BREW_FIELDS.map((f) => (
            <label key={f.id} className="cf-check">
              <input type="checkbox" checked={fields.includes(f.id)} onChange={() => toggle(f.id)} />
              <span>{f.label}{f.hint ? <small className="cf-sub"> {f.hint}</small> : null}</span>
            </label>
          ))}
        </div>
        {fields.includes('setting') && (
          <Field label="Settings to pick from" hint="separated by commas">
            <input type="text" value={settings} maxLength={200} placeholder="Normal, Bold, Over ice" onChange={(e) => setSettings(e.target.value)} />
          </Field>
        )}
      </section>
      <label className="cf-check">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        Hide it from the method pickers{uses ? ` (its ${uses} brew${uses === 1 ? '' : 's'} stay)` : ''}
      </label>
    </Sheet>
  );
}

const sameFields = (a: BrewField[], b: BrewField[]) => a.length === b.length && a.every((f) => b.includes(f));
