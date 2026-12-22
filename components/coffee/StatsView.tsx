'use client';

import { useMemo, useState } from 'react';
import { Chart } from '@/components/charts/Chart';
import {
  beanLabel, brewRatio, formatDuration, formatRatio, formatTemp, grindNumber, methodInfo, recipeOf, tasteSignal, type BrewDraft, type MethodId,
} from '@/lib/coffee/model';
import {
  averageBy, bestRecipes, brewsPerWeek, freshnessRatings, grindPoints, isRated, overview, pourSteps, ratioPoints, tasteTrends,
} from '@/lib/coffee/stats';
import { suggestNext } from '@/lib/coffee/suggest';
import { Stars } from './ui';
import type { CoffeeApi } from './useCoffee';

const AXIS = { fill: 'var(--muted)', fontSize: 11 };
const GRID = 'var(--surface-border)';
const MARK = 'var(--cf-accent)';
const yAxisWidth = (labels: string[]) => Math.max(28, Math.ceil(Math.max(...labels.map((l) => l.length)) * 6.6) + 14);

/** Statistics and insights, for everything or one method and bean. */
export default function StatsView({ api, now, onBrew }: { api: CoffeeApi; now: Date; onBrew: (draft: BrewDraft) => void }) {
  const { data } = api;
  const methods = useMemo(() => averageBy(data.brews, (b) => b.method).map((a) => a.key as MethodId), [data.brews]);
  const [method, setMethod] = useState<MethodId | ''>('');
  const [beanId, setBeanId] = useState('');
  const beansUsed = [...new Set(data.brews.filter((b) => !method || b.method === method).map((b) => b.beanId).filter((x): x is string => !!x))];
  const brews = data.brews.filter((b) => (!method || b.method === method) && (!beanId || b.beanId === beanId));
  const unit = data.settings.tempUnit;

  if (!data.brews.length) return <section className="cf-card"><p className="cf-sub">Statistics start with your first brew. Log one, rate it after tasting, and this fills in.</p></section>;

  const o = overview({ ...data, brews }, now);
  const weeks = brewsPerWeek(brews, now, 12);
  const ratios = ratioPoints(brews);
  const grinds = grindPoints(brews);
  const fresh = freshnessRatings(data, brews).filter((b) => b.count);
  const trends = tasteTrends(brews, now);
  const byBean = averageBy(brews, (b) => b.beanId, (id) => data.beans.find((b) => b.id === id)?.name ?? 'Unknown beans');
  const byMethod = averageBy(brews, (b) => b.method, (id) => methodInfo(id).label);
  const byGrind = averageBy(brews, (b) => b.grindSetting).filter((g) => g.rated).sort((a, b) => (grindNumber(a.key) ?? 0) - (grindNumber(b.key) ?? 0));
  const best = bestRecipes({ ...data, brews }).slice(0, 6);
  // Insights need a method: the chosen one, or the one used most in this selection.
  const insightMethod = method || (averageBy(brews, (b) => b.method)[0]?.key as MethodId | undefined) || methods[0];
  const insights = insightMethod ? suggestNext(data, { method: insightMethod, beanId: beanId || undefined, now }) : [];
  // Pour timing for the chosen method, or the one with the most timed pours.
  const pourMethod = method || (averageBy(brews.filter((b) => b.pourLog?.length), (b) => b.method)[0]?.key as MethodId | undefined);
  const pours = pourMethod ? pourSteps(brews, pourMethod) : { brews: 0, steps: [] };
  const startsKnown = pours.steps.some((p) => p.startsAt !== undefined);
  const ratingWord = (avg?: number) => (avg === undefined ? '—' : `${avg.toFixed(1)}★`);

  return (
    <div className="cf-stack">
      <section className="cf-filters-bar" aria-label="Show statistics for">
        <select value={method} aria-label="Method" onChange={(e) => { setMethod(e.target.value as MethodId | ''); setBeanId(''); }}>
          <option value="">All methods</option>
          {methods.map((m) => <option key={m} value={m}>{methodInfo(m).label}</option>)}
        </select>
        <select value={beanId} aria-label="Beans" onChange={(e) => setBeanId(e.target.value)}>
          <option value="">All beans</option>
          {beansUsed.map((id) => <option key={id} value={id}>{data.beans.find((b) => b.id === id)?.name ?? 'Unknown'}</option>)}
        </select>
      </section>

      <section className="cf-kpis">
        <div className="cf-kpi"><span className="cf-kpi-label">Brews</span><strong className="cf-kpi-value">{o.total}</strong><span className="cf-kpi-sub">{o.thisWeek} this week</span></div>
        <div className="cf-kpi"><span className="cf-kpi-label">Average</span><strong className="cf-kpi-value">{ratingWord(o.avg)}</strong><span className="cf-kpi-sub">{o.rated} rated{o.unrated ? `, ${o.unrated} not yet` : ''}</span></div>
        <div className="cf-kpi"><span className="cf-kpi-label">Favourite beans</span><strong className="cf-kpi-value is-text">{o.favouriteBean ? o.favouriteBean.bean.name : '—'}</strong><span className="cf-kpi-sub">{o.favouriteBean ? `${o.favouriteBean.avg.toFixed(1)}★ over ${o.favouriteBean.count}` : 'needs 2 rated brews'}</span></div>
        <div className="cf-kpi"><span className="cf-kpi-label">Most brewed</span><strong className="cf-kpi-value is-text">{o.favouriteMethod ? methodInfo(o.favouriteMethod.method).label : '—'}</strong><span className="cf-kpi-sub">{o.favouriteMethod ? `${o.favouriteMethod.count} brews` : ''}</span></div>
      </section>

      {insights.length > 0 && (
        <section className="cf-card">
          <div className="cf-card-head">
            <h2 className="cf-card-title">Insights for your next {methodInfo(insightMethod).label}{beanId ? ` with ${data.beans.find((b) => b.id === beanId)?.name ?? 'these beans'}` : ''}</h2>
          </div>
          <SuggestionList suggestions={insights} onBrew={onBrew} />
        </section>
      )}

      <div className="cf-chart-grid">
        <ChartCard title="Brews per week" note="last 12 weeks">
          <Chart height={180}>{({ Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis }) => (
            <BarChart data={weeks} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={16} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={yAxisWidth(weeks.map((w) => String(w.count)))} />
              <Tooltip cursor={{ fill: 'var(--surface-hover)' }} content={({ active, payload }) => {
                const w = active && payload?.[0]?.payload as (typeof weeks)[number] | undefined;
                return w ? <div className="cf-tip"><strong>Week of {w.label}</strong><span>{w.count} brew{w.count === 1 ? '' : 's'}{w.avg !== undefined ? ` · ${w.avg.toFixed(1)}★ avg` : ''}</span></div> : null;
              }} />
              <Bar dataKey="count" fill={MARK} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            </BarChart>
          )}</Chart>
        </ChartCard>

        <ChartCard title="Ratio and rating" note={ratios.length < 2 ? 'rate a few brews to see this' : `${ratios.length} rated brews`}>
          {ratios.length >= 2 ? <PointChart points={ratios} xLabel={(v) => formatRatio(v)} /> : <EmptyChart />}
        </ChartCard>

        <ChartCard title="Grind and rating" note={grinds.length < 2 ? 'needs rated brews with a numbered grind' : new Set(brews.filter(isRated).map((b) => b.method)).size > 1 ? 'pick a method: grinds differ by method' : `${grinds.length} rated brews`}>
          {grinds.length >= 2 ? <PointChart points={grinds} xLabel={(v) => String(v)} /> : <EmptyChart />}
        </ChartCard>

        <ChartCard title="Days off roast and rating" note={fresh.length ? 'average rating' : 'add roast dates to your beans'}>
          {fresh.length ? (
            <Chart height={180}>{({ Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis }) => (
              <BarChart data={fresh} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} tick={AXIS} tickLine={false} axisLine={false} width={yAxisWidth(['5'])} />
                <Tooltip cursor={{ fill: 'var(--surface-hover)' }} content={({ active, payload }) => {
                  const b = active && payload?.[0]?.payload as (typeof fresh)[number] | undefined;
                  return b ? <div className="cf-tip"><strong>{b.label} days</strong><span>{b.avg?.toFixed(1)}★ over {b.count}</span></div> : null;
                }} />
                <Bar dataKey="avg" fill={MARK} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              </BarChart>
            )}</Chart>
          ) : <EmptyChart />}
        </ChartCard>
      </div>

      {best.length > 0 && (
        <section className="cf-card">
          <h2 className="cf-card-title">Best recipes</h2>
          <ul className="cf-best">
            {best.map((r) => {
              const b = r.brew;
              const info = methodInfo(b.method);
              const bean = data.beans.find((x) => x.id === b.beanId);
              return (
                <li key={`${r.method}-${r.beanId}`}>
                  <span className="cf-best-icon" aria-hidden>{info.icon}</span>
                  <span className="cf-best-main">
                    <strong>{info.label} · {bean ? beanLabel(bean) : 'any beans'}</strong>
                    <span className="cf-brew-facts">
                      {[`${b.dose} g → ${b.water} g`, formatRatio(brewRatio(b)), b.grindSetting, b.waterTemp !== undefined ? formatTemp(b.waterTemp, unit) : '', b.brewTime ? formatDuration(b.brewTime, info.timeInHours) : ''].filter(Boolean).map((f) => <span key={f}>{f}</span>)}
                    </span>
                    <small className="cf-sub">best of {r.count} · {new Date(b.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small>
                  </span>
                  <span className="cf-best-side">
                    <Stars value={b.rating} size="sm" />
                    <button type="button" className="btn btn-secondary cf-btn-sm" onClick={() => onBrew(recipeOf(b))}>Brew this</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="cf-two">
        <AverageTable title="By beans" rows={byBean} />
        <AverageTable title="By method" rows={byMethod} />
      </div>
      {pours.steps.length > 0 && pourMethod && (
        <section className="cf-card">
          <h2 className="cf-card-title">Pours{method ? '' : ` · ${methodInfo(pourMethod).label}`}</h2>
          <p className="cf-sub">
            From the pours timed in {pours.brews} brew{pours.brews === 1 ? '' : 's'}, on average: {startsKnown
              ? 'when each step started and stopped, how long the pouring took, the rest before it, and the weight it went to.'
              : 'when each step ended, how long it took, and the weight it went to.'} “Best” is when it {startsKnown ? 'stopped' : 'ended'} in brews rated 4★ or more.
          </p>
          <table className={`cf-table cf-pour-table${startsKnown ? ' has-starts' : ''}`}>
            <thead><tr><th scope="col">Step</th>{startsKnown ? <><th scope="col">Start</th><th scope="col">Stop</th><th scope="col">Pour</th><th scope="col">Rest</th></> : <><th scope="col">Ends at</th><th scope="col">Takes</th></>}<th scope="col">To</th><th scope="col">Best</th></tr></thead>
            <tbody>
              {pours.steps.map((p) => (
                <tr key={p.label}>
                  <th scope="row">{p.label}{p.count < pours.brews ? <small className="cf-sub"> ({p.count})</small> : null}</th>
                  {startsKnown && <td>{formatDuration(p.startsAt)}</td>}
                  <td>{formatDuration(p.endsAt)}</td>
                  {startsKnown
                    ? <><td>{p.pouring !== undefined ? `${p.pouring}s` : '—'}</td><td>{p.rest !== undefined ? `${p.rest}s` : '—'}</td></>
                    : <td>{p.takes}s</td>}
                  <td>{p.grams !== undefined ? `${p.grams} g` : '—'}</td>
                  <td>{p.bestEndsAt !== undefined ? formatDuration(p.bestEndsAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {byGrind.length > 1 && <AverageTable title={`By grind setting${method ? ` (${methodInfo(method).label})` : ''}`} rows={byGrind} />}

      {trends.length > 0 && (
        <section className="cf-card">
          <h2 className="cf-card-title">Taste notes</h2>
          <p className="cf-sub">How often each comes up, and the average rating of brews that had it. Last 30 days in brackets.</p>
          <ul className="cf-trends">
            {trends.map((t) => (
              <li key={t.tag} className={`is-${tasteSignal(t.tag)}`} style={{ fontSize: `${0.82 + Math.min(0.5, t.count / Math.max(...trends.map((x) => x.count)) * 0.4)}rem` }}>
                <span>{t.tag}</span>
                <small>{t.count}{t.recent ? ` (${t.recent})` : ''}{t.avg !== undefined ? ` · ${t.avg.toFixed(1)}★` : ''}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {brews.filter(isRated).length === 0 && <p className="cf-sub is-center">Rate your brews (tap the stars in the log) to see what works best.</p>}
    </div>
  );
}

export function SuggestionList({ suggestions, onBrew }: { suggestions: ReturnType<typeof suggestNext>; onBrew: (draft: BrewDraft) => void }) {
  const icon = { fix: '🛠️', try: '🎯', good: '🏆', info: '💡' } as const;
  return (
    <ul className="cf-suggestions">
      {suggestions.map((s) => (
        <li key={s.id} className={`cf-suggestion is-${s.tone}`}>
          <span className="cf-suggestion-icon" aria-hidden>{icon[s.tone]}</span>
          <span className="cf-suggestion-main">
            <strong>{s.title}</strong>
            <span>{s.why}</span>
          </span>
          {s.draft && <button type="button" className="btn btn-secondary cf-btn-sm" onClick={() => onBrew(s.draft!)}>Brew with this</button>}
        </li>
      ))}
    </ul>
  );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="cf-card cf-chart">
      <div className="cf-chart-head"><h2 className="cf-card-title">{title}</h2>{note && <span className="cf-sub">{note}</span>}</div>
      {children}
    </section>
  );
}

const EmptyChart = () => <div className="cf-chart-empty" aria-hidden>☕</div>;

function PointChart({ points, xLabel }: { points: { x: number; y: number; id: string }[]; xLabel: (v: number) => string }) {
  // Several brews at the same spot draw as a bigger dot.
  const merged = [...points.reduce((m, p) => {
    const key = `${p.x}|${p.y}`;
    const cur = m.get(key);
    m.set(key, { x: p.x, y: p.y, n: (cur?.n ?? 0) + 1 });
    return m;
  }, new Map<string, { x: number; y: number; n: number }>()).values()];
  const xs = points.map((p) => p.x);
  // Round ticks (1:15, 1:16…, or 20, 22, 24) rather than wherever the padding lands.
  const lo0 = Math.min(...xs);
  const hi0 = Math.max(...xs);
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20].find((s) => (hi0 - lo0) / s <= 4) ?? 50;
  const lo = Math.floor(lo0 / step) * step - (lo0 % step === 0 ? step : 0);
  const hi = Math.ceil(hi0 / step) * step + (hi0 % step === 0 ? step : 0);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => Math.round((lo + i * step) * 100) / 100);
  return (
    <Chart height={180}>{({ CartesianGrid, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis }) => (
      <ScatterChart margin={{ top: 8, right: 22, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="x" domain={[lo, hi]} ticks={ticks} interval={0} tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} tickFormatter={xLabel} />
        <YAxis type="number" dataKey="y" domain={[0, 5]} ticks={[1, 2, 3, 4, 5]} tick={AXIS} tickLine={false} axisLine={false} width={yAxisWidth(['5'])} />
        <ZAxis type="number" dataKey="n" range={[70, 260]} />
        <Tooltip cursor={{ stroke: GRID }} content={({ active, payload }) => {
          const p = active && payload?.[0]?.payload as { x: number; y: number; n: number } | undefined;
          return p ? <div className="cf-tip"><strong>{xLabel(p.x)}</strong><span>{p.y}★{p.n > 1 ? ` · ${p.n} brews` : ''}</span></div> : null;
        }} />
        <Scatter data={merged} fill={MARK} stroke="var(--card-bg)" strokeWidth={2} fillOpacity={0.85} isAnimationActive={false} />
      </ScatterChart>
    )}</Chart>
  );
}

function AverageTable({ title, rows }: { title: string; rows: ReturnType<typeof averageBy> }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <section className="cf-card">
      <h2 className="cf-card-title">{title}</h2>
      <table className="cf-table">
        <thead><tr><th scope="col">{title.replace(/^By /, '').replace(/^./, (c) => c.toUpperCase())}</th><th scope="col">Brews</th><th scope="col">Avg</th></tr></thead>
        <tbody>
          {rows.slice(0, 12).map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td><span className="cf-bar" style={{ width: `${Math.max(8, (r.count / max) * 100)}%` }} aria-hidden />{r.count}</td>
              <td>{r.avg !== undefined ? `${r.avg.toFixed(1)}★` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
