'use client';

import { useMemo, useState } from 'react';
import {
  brewRatio, formatDuration, isHomeBrew, formatRatio, formatTemp, methodInfo, type Brew, type BrewDraft, type MethodId, recipeOf,
} from '@/lib/coffee/model';
import { pourLines } from '@/lib/coffee/form';
import { isRated, overview } from '@/lib/coffee/stats';
import { dayLabel, Stars, timeOfDay } from './ui';
import type { CoffeeApi } from './useCoffee';

const PAGE = 30;

/** The log: start a brew, rate the ones waiting, and every brew by day. */
export default function BrewLog({ api, now, onNew, onEdit }: { api: CoffeeApi; now: Date; onNew: (draft?: BrewDraft) => void; onEdit: (brew: Brew) => void }) {
  const { data } = api;
  const [method, setMethod] = useState<MethodId | ''>('');
  const [beanId, setBeanId] = useState('');
  const [shown, setShown] = useState(PAGE);
  // "Brew again" and the new brew follow the last one brewed at home, not a café coffee.
  const last = data.brews.find(isHomeBrew) ?? data.brews[0];
  const o = overview(data, now);

  const brews = data.brews.filter((b) => (!method || b.method === method) && (!beanId || b.beanId === beanId));
  const methods = [...new Set(data.brews.map((b) => b.method))];
  const beanIds = [...new Set(data.brews.map((b) => b.beanId).filter((x): x is string => !!x))];
  // Brewed in the last two days and not rated: ask while it's still remembered.
  const waiting = data.brews.filter((b) => !isRated(b) && now.getTime() - Date.parse(b.at) < 2 * 86_400_000).slice(0, 3);

  const groups = useMemo(() => {
    const out: { day: string; brews: Brew[] }[] = [];
    for (const b of brews.slice(0, shown)) {
      const day = dayLabel(b.at, now);
      if (out.at(-1)?.day === day) out.at(-1)!.brews.push(b);
      else out.push({ day, brews: [b] });
    }
    return out;
  }, [brews, shown, now]);

  if (!data.brews.length) {
    return (
      <section className="cf-empty-hero">
        <div className="cf-empty-art" aria-hidden>☕</div>
        <h2>Log your first brew</h2>
        <p>Pick the method, your beans and gear, weigh it out, and rate it once you’ve tasted it. Next time, it starts from where you left off.</p>
        <div className="cf-row is-center">
          <button type="button" className="btn btn-primary" onClick={() => onNew()}>＋ New brew</button>
        </div>
        <p className="cf-sub">Tip: add your grinder, kettle and beans in <strong>Gear</strong> first, or as you go.</p>
      </section>
    );
  }

  return (
    <div className="cf-stack">
      <section className="cf-quick">
        <button type="button" className="cf-quick-cafe" onClick={() => onNew({ ...recipeOf(last), cafe: true, dose: 0, water: 0 })}>
          <span className="cf-quick-icon" aria-hidden>☕</span>
          <span><strong>Café coffee</strong><small>log one you bought</small></span>
        </button>
        <button type="button" className="cf-quick-new" onClick={() => onNew()}>
          <span className="cf-quick-plus" aria-hidden>＋</span>
          <span><strong>New brew</strong><small>starts from your last {methodInfo(last.method).short}</small></span>
        </button>
        <button type="button" className="cf-quick-again" onClick={() => onNew(recipeOf(last))}>
          <span className="cf-quick-icon" aria-hidden>↻</span>
          <span>
            <strong>Brew again</strong>
            <small>{methodInfo(last.method).short} · {last.beanId ? data.beans.find((b) => b.id === last.beanId)?.name ?? 'beans' : 'no beans set'} · {formatRatio(brewRatio(last))}{last.grindSetting ? ` · ${last.grindSetting}` : ''}</small>
          </span>
        </button>
      </section>

      {waiting.length > 0 && (
        <section className="cf-card cf-waiting">
          <h2 className="cf-card-title">How did it taste?</h2>
          <ul>
            {waiting.map((b) => (
              <li key={b.id}>
                <span className="cf-waiting-what">
                  <span aria-hidden>{methodInfo(b.method).icon}</span>
                  <span>
                    <strong>{b.beanId ? data.beans.find((x) => x.id === b.beanId)?.name ?? methodInfo(b.method).short : methodInfo(b.method).short}</strong>
                    <small>{dayLabel(b.at, now)}, {timeOfDay(b.at)}</small>
                  </span>
                </span>
                <Stars value={b.rating} size="md" label={`Rate the ${timeOfDay(b.at)} brew`} onChange={(rating) => void api.dispatch({ type: 'rate-brew', id: b.id, rating })} />
                <button type="button" className="cf-link" onClick={() => onEdit(b)}>Taste notes</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="cf-kpis" aria-label="At a glance">
        <Kpi label="Brews" value={String(o.total)} sub={`${o.thisWeek} this week`} />
        <Kpi label="Average" value={o.avg ? `${o.avg.toFixed(1)}★` : '—'} sub={o.rated ? `${o.rated} rated` : 'rate a brew'} />
        <Kpi label="Streak" value={`${o.streak} day${o.streak === 1 ? '' : 's'}`} sub={o.streak ? 'in a row' : 'brew today to start'} />
        <Kpi label="Coffee used" value={o.coffeeGrams >= 1000 ? `${(o.coffeeGrams / 1000).toFixed(1)} kg` : `${o.coffeeGrams} g`} sub="all time" />
      </section>

      <section className="cf-card">
        <div className="cf-card-head">
          <h2 className="cf-card-title">All brews</h2>
          {(methods.length > 1 || beanIds.length > 1) && (
            <div className="cf-filters">
              {methods.length > 1 && (
                <select value={method} aria-label="Method" onChange={(e) => { setMethod(e.target.value as MethodId | ''); setShown(PAGE); }}>
                  <option value="">All methods</option>
                  {methods.map((m) => <option key={m} value={m}>{methodInfo(m).label}</option>)}
                </select>
              )}
              {beanIds.length > 1 && (
                <select value={beanId} aria-label="Beans" onChange={(e) => { setBeanId(e.target.value); setShown(PAGE); }}>
                  <option value="">All beans</option>
                  {beanIds.map((id) => <option key={id} value={id}>{data.beans.find((b) => b.id === id)?.name ?? 'Unknown'}</option>)}
                </select>
              )}
            </div>
          )}
        </div>
        {!brews.length && <p className="cf-sub">No brews match.</p>}
        {groups.map((g) => (
          <div key={g.day} className="cf-day">
            <h3 className="cf-day-label">{g.day}</h3>
            <ul className="cf-brews">
              {g.brews.map((b) => <BrewRow key={b.id} api={api} brew={b} onOpen={() => onEdit(b)} onAgain={() => onNew(recipeOf(b))} />)}
            </ul>
          </div>
        ))}
        {brews.length > shown && <button type="button" className="btn btn-secondary cf-more" onClick={() => setShown(shown + PAGE)}>Show more ({brews.length - shown} left)</button>}
      </section>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="cf-kpi">
      <span className="cf-kpi-label">{label}</span>
      <strong className="cf-kpi-value">{value}</strong>
      {sub && <span className="cf-kpi-sub">{sub}</span>}
    </div>
  );
}

function BrewRow({ api, brew, onOpen, onAgain }: { api: CoffeeApi; brew: Brew; onOpen: () => void; onAgain: () => void }) {
  const { data } = api;
  const info = methodInfo(brew.method);
  const bean = data.beans.find((b) => b.id === brew.beanId);
  const brewer = data.equipment.find((e) => e.id === brew.brewerId);
  const facts = brew.cafe ? [`☕ ${brew.place || 'Café'}`] : [
    `${brew.dose} g → ${brew.water} g`,
    formatRatio(brewRatio(brew)),
    brew.grindSetting,
    brew.setting,
    brew.waterTemp !== undefined ? formatTemp(brew.waterTemp, data.settings.tempUnit) : '',
    brew.brewTime ? formatDuration(brew.brewTime, info.timeInHours) : '',
  ].filter(Boolean);
  return (
    <li className="cf-brew">
      <button type="button" className="cf-brew-open" onClick={onOpen} aria-label={`${info.label}${bean ? `, ${bean.name}` : ''}, ${timeOfDay(brew.at)}: open`}>
        <span className="cf-brew-icon" aria-hidden>{info.icon}</span>
        <span className="cf-brew-main">
          <span className="cf-brew-top">
            <strong>{bean ? bean.name : info.label}</strong>
            <span className="cf-brew-when">{timeOfDay(brew.at)}</span>
          </span>
          <span className="cf-brew-sub">{[info.short, brewer?.name, bean?.roaster].filter(Boolean).join(' · ')}</span>
          <span className="cf-brew-facts">{facts.map((f) => <span key={f}>{f}</span>)}</span>
          {!!brew.pourLog?.length && (
            <span className="cf-brew-pours" aria-label="Pours">
              {pourLines(brew).map((p) => (
                <span key={p.label}><b>{p.label}</b> {p.at} <small>({p.pouring ? `poured ${p.pouring}${p.rested ? ` after ${p.rested} rest` : ''}` : p.takes})</small>{p.grams ? ` → ${p.grams}` : ''}</span>
              ))}
            </span>
          )}
          {brew.tasteNotes.length > 0 && <span className="cf-brew-tags">{brew.tasteNotes.slice(0, 6).map((t) => <span key={t}>{t}</span>)}</span>}
        </span>
        <span className="cf-brew-side">
          {isRated(brew) ? <Stars value={brew.rating} size="sm" /> : <span className="cf-unrated">Not rated</span>}
          {brew.photo && <img className="cf-brew-photo" src={`/api/coffee/photo/${brew.photo}`} alt="" loading="lazy" />}
        </span>
      </button>
      {!brew.cafe && <button type="button" className="cf-brew-again" onClick={onAgain} title="Brew this again" aria-label={`Brew this ${info.short} again`}>↻</button>}
    </li>
  );
}

