// The tickets seen from above, for Admin › Tickets: how many come in and get closed each week,
// how long they take, which parts of the site they're about, and how they're tied together.
// Pure functions over the ticket list, so the views only draw.

import { addDays, weekStart, type DateKey } from '@/lib/habits/dates';
import { closedAt, isClosed } from './history';
import type { Ticket, TicketStatus } from './tickets';

const DAY_MS = 86_400_000;
const dayOf = (iso: string) => iso.slice(0, 10) as DateKey;

// ─── Flow over time ───────────────────────────────────────────────────────────

export type WeekFlow = { week: DateKey; filed: number; closed: number; open: number };

/**
 * The last `weeks` weeks (Monday to Sunday, ending with this one): how many were filed and closed
 * in each, and how many were still open at its end. A ticket closed and reopened counts as open
 * from its reopening, as far as the timeline can tell (its last close).
 */
export function weeklyFlow(tickets: Ticket[], now = new Date(), weeks = 12): WeekFlow[] {
  const last = weekStart(dayOf(now.toISOString()));
  const out: WeekFlow[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const week = addDays(last, -7 * i);
    const end = addDays(week, 7);
    let filed = 0;
    let closed = 0;
    let open = 0;
    for (const t of tickets) {
      const made = dayOf(t.createdAt);
      const shut = closedAt(t);
      const shutDay = shut ? dayOf(shut) : null;
      if (made >= week && made < end) filed++;
      if (shutDay && shutDay >= week && shutDay < end) closed++;
      if (made < end && (!shutDay || shutDay >= end)) open++;
    }
    out.push({ week, filed, closed, open });
  }
  return out;
}

// ─── How long they take ───────────────────────────────────────────────────────

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export type CloseTimes = { kind: string; closed: number; medianDays: number | null };

/** Days from filed to done (won't fix left out: that's a decision, not work), by kind and overall. */
export function timeToClose(tickets: Ticket[]): { overall: number | null; byKind: CloseTimes[] } {
  const days = new Map<string, number[]>();
  const all: number[] = [];
  for (const t of tickets) {
    if (t.status !== 'done') continue;
    const shut = closedAt(t);
    if (!shut) continue;
    const d = Math.max(0, (Date.parse(shut) - Date.parse(t.createdAt)) / DAY_MS);
    const kind = t.auto ? 'auto' : t.kind;
    if (!days.has(kind)) days.set(kind, []);
    days.get(kind)!.push(d);
    all.push(d);
  }
  const byKind = [...days].map(([kind, list]) => ({ kind, closed: list.length, medianDays: median(list) })).sort((a, b) => b.closed - a.closed);
  return { overall: median(all), byKind };
}

/** How many of each, biggest first. */
export function countBy(tickets: Ticket[], key: (t: Ticket) => string): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of tickets) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
  return [...counts].map(([k, count]) => ({ key: k, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

// ─── Where on the site ────────────────────────────────────────────────────────

export type Place = { href: string; label: string; icon: string };
export type Area = { id: string; label: string; icon: string };

const SITE_AREA: Area = { id: 'site', label: 'Behind the scenes', icon: '🤖' };
const HOME_AREA: Area = { id: '/', label: 'Home', icon: '🏠' };

/**
 * The part of the site a ticket is about, from the page it was sent on: the longest site place
 * whose address the page starts with (/study/tests/x → Study), else its first folder. An API
 * address counts as its app's (/api/recipes → Recipes). The site's own tickets about the server
 * or a job, with no page or an API no app owns, go together.
 */
export function areaOf(t: Pick<Ticket, 'context' | 'auto'>, places: Place[]): Area {
  const page = (t.context.path || '/').split(/[?#]/)[0];
  // A server error on /api/recipes is about Recipes; one on an API no app owns is behind the scenes.
  const api = page === '/api' || page.startsWith('/api/');
  const path = api ? page.slice(4) || '/' : page;
  if ((t.auto && path === '/') || (api && !places.some((p) => p.href.split(/[?#]/)[0] === `/${path.split('/')[1]}`))) return SITE_AREA;
  if (path === '/') return HOME_AREA;
  const top = `/${path.split('/')[1]}`;
  // An app's own page decides (/workout/food is the Workout app, not a separate one).
  const app = places.find((p) => p.href.split(/[?#]/)[0] === top);
  if (app) return { id: top, label: app.label, icon: app.icon };
  const nearest = places
    .filter((p) => { const h = p.href.split(/[?#]/)[0]; return h !== '/' && (path === h || path.startsWith(`${h}/`)); })
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (nearest) return { id: top, label: nearest.label, icon: nearest.icon };
  const name = top.slice(1).replace(/-/g, ' ');
  return { id: top, label: name ? name[0].toUpperCase() + name.slice(1) : 'Home', icon: '📄' };
}

export type AreaTile = Area & { total: number; open: number; inProgress: number; done: number; wontfix: number; bugs: number; lastAt: string };

/** One tile per part of the site, the busiest first. */
export function areaTiles(tickets: Ticket[], places: Place[]): AreaTile[] {
  const tiles = new Map<string, AreaTile>();
  for (const t of tickets) {
    const area = areaOf(t, places);
    const tile = tiles.get(area.id) ?? { ...area, total: 0, open: 0, inProgress: 0, done: 0, wontfix: 0, bugs: 0, lastAt: t.createdAt };
    tile.total++;
    if (t.status === 'open') tile.open++;
    else if (t.status === 'in_progress') tile.inProgress++;
    else if (t.status === 'done') tile.done++;
    else tile.wontfix++;
    if (t.kind === 'bug') tile.bugs++;
    if (t.createdAt > tile.lastAt) tile.lastAt = t.createdAt;
    tiles.set(area.id, tile);
  }
  return [...tiles.values()].sort((a, b) => b.open + b.inProgress - (a.open + a.inProgress) || b.total - a.total || a.label.localeCompare(b.label));
}

// ─── How they're tied together ────────────────────────────────────────────────

export type GraphNode = { id: string; area: string; status: TicketStatus; kind: string; auto: boolean; degree: number; x: number; y: number };
export type GraphEdge = { a: string; b: string; duplicate: boolean };

/** Every ticket, and one edge per linked pair (both tickets hold the link; it's drawn once). */
export function ticketGraph(tickets: Ticket[], places: Place[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const ids = new Set(tickets.map((t) => t.id));
  const edges = new Map<string, GraphEdge>();
  for (const t of tickets) {
    for (const link of t.links ?? []) {
      if (!ids.has(link.id) || link.id === t.id) continue;
      const [a, b] = t.id < link.id ? [t.id, link.id] : [link.id, t.id];
      const key = `${a}|${b}`;
      const duplicate = link.rel !== 'related';
      const held = edges.get(key);
      edges.set(key, { a, b, duplicate: duplicate || !!held?.duplicate });
    }
  }
  const degree = new Map<string, number>();
  for (const e of edges.values()) {
    degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
    degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
  }
  const nodes = tickets.map((t) => ({
    id: t.id, area: areaOf(t, places).id, status: t.status, kind: t.auto ? 'auto' : t.kind, auto: !!t.auto, degree: degree.get(t.id) ?? 0, x: 0, y: 0,
  }));
  return { nodes, edges: [...edges.values()] };
}

/** A small, repeatable pseudo-random number from a string, so the picture doesn't jump between loads. */
function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

export type Cluster = { area: string; x: number; y: number };

/**
 * Places the nodes: each part of the site gets a spot round a ring (the busiest near the top),
 * its tickets gather there, linked tickets pull together and every pair pushes apart a little.
 * Deterministic for the same tickets, and kept inside the width and height.
 */
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[], size: { width: number; height: number }, iterations = 220): { nodes: GraphNode[]; clusters: Cluster[] } {
  const { width, height } = size;
  const cx = width / 2;
  const cy = height / 2;
  const sizes = new Map<string, number>();
  for (const n of nodes) sizes.set(n.area, (sizes.get(n.area) ?? 0) + 1);
  const areas = [...sizes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([area]) => area);
  const ring = Math.min(width, height) * (areas.length > 1 ? 0.36 : 0);
  const clusters: Cluster[] = areas.map((area, i) => {
    const angle = -Math.PI / 2 + (i / Math.max(1, areas.length)) * Math.PI * 2;
    return { area, x: cx + Math.cos(angle) * ring, y: cy + Math.sin(angle) * ring };
  });
  const home = new Map(clusters.map((c) => [c.area, c]));
  const placed = nodes.map((n) => {
    const c = home.get(n.area)!;
    return { ...n, x: c.x + (hash(n.id) - 0.5) * 60, y: c.y + (hash(`${n.id}y`) - 0.5) * 60 };
  });
  const index = new Map(placed.map((n, i) => [n.id, i]));
  const links = edges.flatMap((e) => (index.has(e.a) && index.has(e.b) ? [[index.get(e.a)!, index.get(e.b)!] as const] : []));
  const pad = 14;
  for (let step = 0; step < iterations; step++) {
    const heat = 1 - step / iterations;
    const fx = new Float64Array(placed.length);
    const fy = new Float64Array(placed.length);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        let dx = placed[i].x - placed[j].x;
        let dy = placed[i].y - placed[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = hash(placed[i].id + placed[j].id) - 0.5; dy = 0.5 - hash(placed[j].id); d2 = dx * dx + dy * dy || 0.01; }
        if (d2 > 160 * 160) continue;
        const push = 220 / d2;
        fx[i] += dx * push; fy[i] += dy * push;
        fx[j] -= dx * push; fy[j] -= dy * push;
      }
      const c = home.get(placed[i].area)!;
      fx[i] += (c.x - placed[i].x) * 0.02;
      fy[i] += (c.y - placed[i].y) * 0.02;
    }
    for (const [i, j] of links) {
      const dx = placed[j].x - placed[i].x;
      const dy = placed[j].y - placed[i].y;
      fx[i] += dx * 0.06; fy[i] += dy * 0.06;
      fx[j] -= dx * 0.06; fy[j] -= dy * 0.06;
    }
    for (let i = 0; i < placed.length; i++) {
      const limit = 12 * heat + 0.5;
      placed[i].x = Math.min(width - pad, Math.max(pad, placed[i].x + Math.max(-limit, Math.min(limit, fx[i]))));
      placed[i].y = Math.min(height - pad, Math.max(pad, placed[i].y + Math.max(-limit, Math.min(limit, fy[i]))));
    }
  }
  return { nodes: placed, clusters };
}

// ─── The board ────────────────────────────────────────────────────────────────

export const BOARD_COLUMNS: TicketStatus[] = ['open', 'in_progress', 'done', 'wontfix'];

/** Moving a card from `from` to `to` needs a reason when it reopens a closed ticket. */
export const needsReason = (from: TicketStatus, to: TicketStatus) => isClosed(from) && !isClosed(to);
