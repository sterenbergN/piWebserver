'use client';

import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { displayName } from '@/lib/tickets/prompt';
import { areaOf, areaTiles, BOARD_COLUMNS, countBy, layoutGraph, needsReason, ticketGraph, timeToClose, weeklyFlow, type Place } from '@/lib/tickets/insights';
import type { Ticket, TicketStatus } from '@/lib/tickets/tickets';

// The other ways to look at Admin › Tickets: charts, a map of the site, the links between
// tickets, and a board. The numbers come from lib/tickets/insights.ts; these only draw.

export const STATUS_LABEL: Record<TicketStatus, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', wontfix: 'Won’t fix' };
const STATUS_COLOR: Record<TicketStatus, string> = { open: 'var(--warning)', in_progress: 'var(--info)', done: 'var(--success)', wontfix: 'var(--muted)' };
const KIND_LABEL: Record<string, string> = { bug: '🐞 Bugs', idea: '💡 Ideas', question: '❓ Questions', other: '📝 Other', auto: '🤖 By the site' };
const KIND_ICON: Record<string, string> = { bug: '🐞', idea: '💡', question: '❓', other: '📝' };
const monthDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const firstLine = (t: Ticket, max = 80) => {
  const line = t.message.split('\n').find((l) => l.trim()) ?? t.message;
  return line.length > max ? `${line.slice(0, max)}…` : line;
};
const days = (n: number | null) => (n === null ? '–' : n < 1 ? `${Math.max(1, Math.round(n * 24))}h` : `${n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)}d`);

// ─── Insights ─────────────────────────────────────────────────────────────────

export function InsightsView({ tickets }: { tickets: Ticket[] }) {
  const flow = useMemo(() => weeklyFlow(tickets, new Date(), 12), [tickets]);
  const times = useMemo(() => timeToClose(tickets), [tickets]);
  const kinds = useMemo(() => countBy(tickets, (t) => (t.auto ? 'auto' : t.kind)), [tickets]);
  const people = useMemo(() => countBy(tickets, (t) => displayName(t)), [tickets]);
  const recent = flow.slice(-4);
  const filed4 = recent.reduce((n, w) => n + w.filed, 0);
  const closed4 = recent.reduce((n, w) => n + w.closed, 0);
  const openNow = tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
  const data = flow.map((w) => ({ ...w, label: monthDay(w.week) }));
  const most = Math.max(1, ...kinds.map((k) => k.count), ...people.map((p) => p.count));

  return (
    <div className="tkv-insights">
      <div className="tkv-stats">
        <div><strong>{openNow}</strong><span>open now</span></div>
        <div><strong>{filed4}</strong><span>filed in 4 weeks</span></div>
        <div><strong>{closed4}</strong><span>closed in 4 weeks</span></div>
        <div><strong>{days(times.overall)}</strong><span>typical time to done</span></div>
      </div>
      <figure className="tkv-chart">
        <figcaption>Each week: filed, closed, and still open at the end</figcaption>
        <ResponsiveContainer width="100%" height={230}>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-border)" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ background: 'var(--background)', border: '1px solid var(--surface-border)', borderRadius: 10 }} labelFormatter={(l) => `Week of ${l}`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="filed" name="Filed" fill="var(--warning)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="closed" name="Closed" fill="var(--success)" radius={[4, 4, 0, 0]} />
            <Line dataKey="open" name="Still open" stroke="var(--info)" strokeWidth={2} dot={false} type="monotone" />
          </ComposedChart>
        </ResponsiveContainer>
      </figure>
      <div className="tkv-split">
        <section>
          <h3>What kind</h3>
          {kinds.map((k) => (
            <div key={k.key} className="tkv-bar"><span>{KIND_LABEL[k.key] ?? k.key}</span><i style={{ width: `${(k.count / most) * 100}%` }} /><b>{k.count}</b></div>
          ))}
        </section>
        <section>
          <h3>From whom</h3>
          {people.map((p) => (
            <div key={p.key} className="tkv-bar"><span>{p.key}</span><i style={{ width: `${(p.count / most) * 100}%` }} /><b>{p.count}</b></div>
          ))}
        </section>
        <section>
          <h3>Time to done</h3>
          {times.byKind.length === 0 && <p className="adm-muted">Nothing done yet.</p>}
          {times.byKind.map((k) => (
            <div key={k.kind} className="tkv-row"><span>{KIND_LABEL[k.kind] ?? k.kind}</span><b>{days(k.medianDays)}</b><small>{k.closed} done</small></div>
          ))}
        </section>
      </div>
    </div>
  );
}

// ─── Site map ─────────────────────────────────────────────────────────────────

export function MapView({ tickets, places, onArea }: { tickets: Ticket[]; places: Place[]; onArea: (id: string, label: string) => void }) {
  const tiles = useMemo(() => areaTiles(tickets, places), [tickets, places]);
  const biggest = Math.max(1, ...tiles.map((t) => t.total));
  return (
    <div className="tkv-map">
      <p className="adm-muted">Each part of the site, bigger for more tickets. The bar shows how many are open, in progress, done and won’t fix. Tap one to list its tickets.</p>
      <div className="tkv-tiles">
        {tiles.map((t) => {
          const active = t.open + t.inProgress;
          return (
            <button key={t.id} type="button" className={`tkv-tile${active ? ' has-open' : ''}`} style={{ flexGrow: 1 + (t.total / biggest) * 4, flexBasis: `${140 + (t.total / biggest) * 120}px` }} onClick={() => onArea(t.id, t.label)}>
              <span className="tkv-tile-head"><span aria-hidden>{t.icon}</span> <strong>{t.label}</strong></span>
              <span className="tkv-tile-num">{active ? <><b>{active}</b> open</> : <span className="adm-muted">all closed</span>} · {t.total} in all</span>
              <span className="tkv-stack" aria-hidden>
                {(['open', 'inProgress', 'done', 'wontfix'] as const).map((k) => (t[k] ? <i key={k} className={`is-${k}`} style={{ flexGrow: t[k] }} /> : null))}
              </span>
              <span className="tkv-tile-foot">{t.bugs ? `${t.bugs} bug${t.bugs === 1 ? '' : 's'} · ` : ''}last {monthDay(t.lastAt.slice(0, 10))}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Link graph ───────────────────────────────────────────────────────────────

const GRAPH = { width: 900, height: 560 };

export function GraphView({ tickets, places, onOpen }: { tickets: Ticket[]; places: Place[]; onOpen: (id: string) => void }) {
  const [linkedOnly, setLinkedOnly] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const byId = useMemo(() => new Map(tickets.map((t) => [t.id, t])), [tickets]);
  const areaLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tickets) { const a = areaOf(t, places); m.set(a.id, `${a.icon} ${a.label}`); }
    return m;
  }, [tickets, places]);
  const layout = useMemo(() => {
    const graph = ticketGraph(tickets, places);
    const nodes = linkedOnly ? graph.nodes.filter((n) => n.degree > 0) : graph.nodes;
    return { ...layoutGraph(nodes, graph.edges, GRAPH), edges: graph.edges };
  }, [tickets, places, linkedOnly]);
  const at = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const near = useMemo(() => {
    if (!hover) return null;
    const s = new Set([hover]);
    for (const e of layout.edges) { if (e.a === hover) s.add(e.b); if (e.b === hover) s.add(e.a); }
    return s;
  }, [hover, layout.edges]);
  const hovered = hover ? byId.get(hover) : undefined;

  return (
    <div className="tkv-graph">
      <div className="tkv-graph-bar">
        <p className="adm-muted">Each dot is a ticket, gathered by the part of the site it’s about and joined to the tickets it’s linked to (dashed: duplicates). Bigger dots have more links. Tap one to open it.</p>
        <label className="adm-check"><input type="checkbox" checked={linkedOnly} onChange={(e) => setLinkedOnly(e.target.checked)} /> Only linked tickets</label>
      </div>
      <div className="tkv-legend">
        {BOARD_COLUMNS.map((s) => <span key={s}><i style={{ background: STATUS_COLOR[s] }} /> {STATUS_LABEL[s]}</span>)}
      </div>
      <svg viewBox={`0 0 ${GRAPH.width} ${GRAPH.height}`} className="tkv-svg" role="img" aria-label="Tickets and the links between them">
        {layout.clusters.map((c) => (
          <text key={c.area} x={c.x} y={Math.max(14, c.y - 46)} textAnchor="middle" className="tkv-cluster">{areaLabel.get(c.area) ?? c.area}</text>
        ))}
        {layout.edges.map((e) => {
          const a = at.get(e.a);
          const b = at.get(e.b);
          if (!a || !b) return null;
          const lit = near ? near.has(e.a) && near.has(e.b) : true;
          return <line key={`${e.a}|${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`tkv-edge${e.duplicate ? ' is-dup' : ''}${lit ? '' : ' is-dim'}`} />;
        })}
        {layout.nodes.map((n) => {
          const t = byId.get(n.id)!;
          return (
            <g key={n.id} className={`tkv-node${near && !near.has(n.id) ? ' is-dim' : ''}`} transform={`translate(${n.x},${n.y})`}
              tabIndex={0} role="button" aria-label={`${STATUS_LABEL[n.status]}: ${firstLine(t, 60)}`}
              onClick={() => onOpen(n.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(n.id); } }}
              onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover((h) => (h === n.id ? null : h))} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}>
              <circle r={5 + Math.min(6, n.degree * 1.6)} style={{ fill: STATUS_COLOR[n.status] }} />
              {n.auto && <circle r={2} className="tkv-auto" />}
            </g>
          );
        })}
      </svg>
      <p className="tkv-hover" aria-live="polite">{hovered ? <>{KIND_ICON[hovered.kind] ?? '📝'} <strong>{firstLine(hovered)}</strong> · {STATUS_LABEL[hovered.status]} · {displayName(hovered)}</> : ' '}</p>
    </div>
  );
}

// ─── Board ────────────────────────────────────────────────────────────────────

export function BoardView({ tickets, places, onOpen, onStatus }: {
  tickets: Ticket[];
  places: Place[];
  onOpen: (id: string) => void;
  onStatus: (t: Ticket, status: TicketStatus, reason?: string) => Promise<boolean>;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TicketStatus | null>(null);
  const [reopen, setReopen] = useState<{ t: Ticket; to: TicketStatus; reason: string } | null>(null);
  const [showAllClosed, setShowAllClosed] = useState(false);
  const CLOSED_SHOWN = 12;

  const move = async (t: Ticket, to: TicketStatus) => {
    if (t.status === to) return;
    if (needsReason(t.status, to)) { setReopen({ t, to, reason: '' }); return; }
    await onStatus(t, to);
  };
  const drop = (to: TicketStatus) => {
    const t = tickets.find((x) => x.id === dragging);
    setDragging(null);
    setOver(null);
    if (t) void move(t, to);
  };

  return (
    <div className="tkv-board-wrap">
      {reopen && (
        <form className="tkv-reopen" onSubmit={async (e) => { e.preventDefault(); if (reopen.reason.trim() && (await onStatus(reopen.t, reopen.to, reopen.reason))) setReopen(null); }}>
          <label className="adm-field">Why is “{firstLine(reopen.t, 50)}” being reopened? {!reopen.t.auto && '(they will see this)'}
            <input className="tkp-text" autoFocus value={reopen.reason} onChange={(e) => setReopen({ ...reopen, reason: e.target.value })} />
          </label>
          <div className="tkp-row">
            <button type="submit" className="tkp-btn is-primary" disabled={!reopen.reason.trim()}>Reopen as {STATUS_LABEL[reopen.to]}</button>
            <button type="button" className="tkp-btn" onClick={() => setReopen(null)}>Cancel</button>
          </div>
        </form>
      )}
      <div className="tkv-board">
        {BOARD_COLUMNS.map((col) => {
          const cards = tickets.filter((t) => t.status === col);
          const closed = col === 'done' || col === 'wontfix';
          const shown = closed && !showAllClosed ? cards.slice(0, CLOSED_SHOWN) : cards;
          return (
            <section key={col} className={`tkv-col is-${col}${over === col ? ' is-over' : ''}`}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(col); } }} onDragLeave={() => setOver((o) => (o === col ? null : o))} onDrop={(e) => { e.preventDefault(); drop(col); }}>
              <h3><i style={{ background: STATUS_COLOR[col] }} /> {STATUS_LABEL[col]} <span>{cards.length}</span></h3>
              {shown.map((t) => {
                const area = areaOf(t, places);
                return (
                  <article key={t.id} className={`tkv-card${dragging === t.id ? ' is-dragging' : ''}`} draggable
                    onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); setDragging(t.id); }} onDragEnd={() => { setDragging(null); setOver(null); }}>
                    <button type="button" className="tkv-card-main" onClick={() => onOpen(t.id)}>
                      <span>{KIND_ICON[t.kind] ?? '📝'} {firstLine(t, 70)}</span>
                      <small>{area.icon} {area.label} · {displayName(t)} · {monthDay(t.createdAt.slice(0, 10))}{t.seenAt ? '' : ' · new'}</small>
                    </button>
                    <select aria-label="Move to" value={t.status} onChange={(e) => void move(t, e.target.value as TicketStatus)}>
                      {BOARD_COLUMNS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </article>
                );
              })}
              {cards.length > shown.length && <button type="button" className="tkp-btn" onClick={() => setShowAllClosed(true)}>Show all {cards.length}</button>}
              {cards.length === 0 && <p className="adm-muted tkv-empty">Nothing here. Drag a card in.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
