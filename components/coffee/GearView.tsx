'use client';

import { useState } from 'react';
import {
  beanUsage, daysOffRoast, EQUIPMENT_KINDS, METHODS, ROAST_LEVELS, type Bean, type Equipment, type EquipmentKind, type MethodId,
} from '@/lib/coffee/model';
import { Field, Sheet } from './ui';
import { newCoffeeId, type CoffeeApi } from './useCoffee';

/** Beans, equipment and the temperature unit. */
export default function GearView({ api, now }: { api: CoffeeApi; now: Date }) {
  const { data } = api;
  const [bean, setBean] = useState<Bean | null>(null);
  const [item, setItem] = useState<Equipment | null>(null);
  const [showDone, setShowDone] = useState(false);
  const active = data.beans.filter((b) => !b.finished);
  const finished = data.beans.filter((b) => b.finished);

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
                    const uses = data.brews.filter((b) => [b.brewerId, b.grinderId, b.kettleId, b.filterId].includes(e.id)).length;
                    return (
                      <li key={e.id} className={e.retired ? 'is-retired' : ''}>
                        <button type="button" className="cf-gear-item" onClick={() => setItem(e)}>
                          <strong>{e.name}</strong>
                          <small>
                            {[e.method ? METHODS.find((m) => m.id === e.method)?.label : '', e.kind === 'grinder' ? (e.higherIsFiner ? 'higher = finer' : 'lower = finer') : '', `${uses} brew${uses === 1 ? '' : 's'}`, e.retired ? 'put away' : ''].filter(Boolean).join(' · ')}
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
    </div>
  );
}

function BeanCard({ api, bean, now, onEdit }: { api: CoffeeApi; bean: Bean; now: Date; onEdit: () => void }) {
  const use = beanUsage(api.data, bean);
  const days = daysOffRoast({ at: now.toISOString() }, bean);
  const left = use.left !== undefined && bean.bagGrams ? use.left / bean.bagGrams : undefined;
  return (
    <li>
      <button type="button" className="cf-bean" onClick={onEdit}>
        <span className="cf-bean-top">
          <strong>{bean.name}</strong>
          {days !== undefined && <span className={`cf-fresh ${days < 4 ? 'is-new' : days > 35 ? 'is-old' : 'is-ok'}`}>{days}d off roast</span>}
        </span>
        <span className="cf-sub">{[bean.roaster, bean.origin, bean.process, bean.roastLevel].filter(Boolean).join(' · ') || 'No details yet'}</span>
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
  const exists = api.data.beans.some((x) => x.id === bean.id);
  const used = api.data.brews.some((x) => x.beanId === bean.id);
  const save = async () => { if (await api.dispatch({ type: 'save-bean', bean: b })) onClose(); };
  return (
    <Sheet title={exists ? 'Beans' : 'New beans'} onClose={onClose} footer={(
      <div className="cf-foot-row">
        {exists && (
          <button type="button" className="cf-link cf-danger" onClick={async () => {
            if (!used && !window.confirm(`Delete ${bean.name}?`)) return;
            if (await api.dispatch({ type: 'remove-bean', id: bean.id })) onClose();
          }}>{used ? 'Mark finished' : 'Delete'}</button>
        )}
        {exists && bean.finished && <button type="button" className="cf-link" onClick={async () => { if (await api.dispatch({ type: 'save-bean', bean: { ...b, finished: false } })) onClose(); }}>Open again</button>}
        <span className="cf-grow" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!b.name.trim()} onClick={save}>Save</button>
      </div>
    )}>
      <div className="cf-grid">
        <Field label="Name" className="cf-span-2"><input autoFocus type="text" value={b.name} maxLength={80} placeholder="Ethiopia Guji Natural" onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
        <Field label="Roaster"><input type="text" value={b.roaster} maxLength={60} onChange={(e) => setB({ ...b, roaster: e.target.value })} /></Field>
        <Field label="Origin"><input type="text" value={b.origin ?? ''} maxLength={60} placeholder="Guji, Ethiopia" onChange={(e) => setB({ ...b, origin: e.target.value })} /></Field>
        <Field label="Process"><input type="text" value={b.process ?? ''} maxLength={40} placeholder="Washed, natural…" list="cf-processes" onChange={(e) => setB({ ...b, process: e.target.value })} /></Field>
        <Field label="Roast">
          <select value={b.roastLevel ?? ''} onChange={(e) => setB({ ...b, roastLevel: (e.target.value || undefined) as Bean['roastLevel'] })}>
            <option value="">—</option>
            {ROAST_LEVELS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Roast date"><input type="date" value={b.roastDate ?? ''} onChange={(e) => setB({ ...b, roastDate: e.target.value || undefined })} /></Field>
        <Field label="Bag size" hint="to see what's left"><span className="cf-num"><input type="text" inputMode="numeric" value={b.bagGrams ?? ''} onChange={(e) => setB({ ...b, bagGrams: e.target.value ? Number(e.target.value) || undefined : undefined })} /><span className="cf-unit">g</span></span></Field>
        <Field label="Notes" className="cf-span-2"><textarea rows={2} value={b.notes ?? ''} maxLength={1000} placeholder="Tasting notes on the bag, price, where it's from…" onChange={(e) => setB({ ...b, notes: e.target.value })} /></Field>
      </div>
      <datalist id="cf-processes">{['Washed', 'Natural', 'Honey', 'Anaerobic', 'Wet-hulled', 'Decaf'].map((p) => <option key={p} value={p} />)}</datalist>
    </Sheet>
  );
}

function GearSheet({ api, item, onClose }: { api: CoffeeApi; item: Equipment; onClose: () => void }) {
  const [e, setE] = useState(item);
  const exists = api.data.equipment.some((x) => x.id === item.id);
  const used = api.data.brews.some((b) => [b.brewerId, b.grinderId, b.kettleId, b.filterId].includes(item.id));
  const save = async () => { if (await api.dispatch({ type: 'save-equipment', item: e })) onClose(); };
  return (
    <Sheet title={exists ? e.name || 'Equipment' : 'New equipment'} onClose={onClose} footer={(
      <div className="cf-foot-row">
        {exists && !item.retired && (
          <button type="button" className="cf-link cf-danger" onClick={async () => {
            if (!used && !window.confirm(`Delete ${item.name}?`)) return;
            if (await api.dispatch({ type: 'remove-equipment', id: item.id })) onClose();
          }}>{used ? 'Put away' : 'Delete'}</button>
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
        <Field label="Name"><input autoFocus type="text" value={e.name} maxLength={60} placeholder={e.kind === 'grinder' ? 'Comandante C40' : e.kind === 'brewer' ? 'Hario V60 02' : e.kind === 'kettle' ? 'Fellow Stagg EKG' : ''} onChange={(ev) => setE({ ...e, name: ev.target.value })} /></Field>
        {e.kind === 'brewer' && (
          <Field label="Method" hint="Picking this brewer picks the method">
            <select value={e.method ?? ''} onChange={(ev) => setE({ ...e, method: (ev.target.value || undefined) as MethodId | undefined })}>
              <option value="">—</option>
              {METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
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
