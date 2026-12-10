// The brew form's fields as typed (strings, the person's temperature unit, times
// as "3:05"), and the conversions to and from a stored brew.

import {
  cToF, fToC, formatDuration, methodInfo, parseDuration, type Brew, type BrewDraft, type MethodId, type PourMark,
} from './model';

export type BrewForm = {
  id: string;
  /** datetime-local value: "2026-12-10T08:15". */
  at: string;
  method: MethodId;
  brewerId: string;
  grinderId: string;
  kettleId: string;
  scaleId: string;
  filterId: string;
  waterId: string;
  beanId: string;
  rinsed: boolean;
  /** A café coffee: only the method, beans, place and taste. */
  cafe: boolean;
  place: string;
  pourLog: PourMark[];
  /** The pours of the brew this one starts from, as a guide while timing (not saved). */
  pourPlan: PourMark[];
  grindSetting: string;
  dose: string;
  water: string;
  temp: string;
  bloomWater: string;
  bloomTime: string;
  pours: string;
  brewTime: string;
  drawdown: string;
  pressure: string;
  tds: string;
  rating?: number;
  tasteNotes: string[];
  notes: string;
  photo: string;
};

const s = (n: number | undefined) => (n === undefined ? '' : String(n));

/** A Date as a datetime-local value in local time. */
export function toLocalInput(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

const timeText = (seconds: number | undefined, hours = false) => (seconds === undefined ? '' : hours ? s(Math.round((seconds / 3600) * 10) / 10) : formatDuration(seconds));

/** The form for a new brew from a draft, or for editing a saved brew. */
export function formFrom(source: BrewDraft | Brew, opts: { id: string; at: Date; unit: 'C' | 'F' }): BrewForm {
  const brew = source as Partial<Brew>;
  const info = methodInfo(source.method);
  return {
    id: brew.id ?? opts.id,
    at: toLocalInput(brew.at ? new Date(brew.at) : opts.at),
    method: source.method,
    brewerId: source.brewerId ?? '',
    grinderId: source.grinderId ?? '',
    kettleId: source.kettleId ?? '',
    scaleId: source.scaleId ?? '',
    filterId: source.filterId ?? '',
    waterId: source.waterId ?? '',
    beanId: source.beanId ?? '',
    rinsed: source.rinsed === true,
    cafe: brew.cafe === true,
    place: brew.place ?? '',
    // A new brew starts a fresh pour log; editing keeps the one it has.
    pourLog: brew.id && source.pourLog ? source.pourLog.map((p) => ({ ...p })) : [],
    pourPlan: !brew.id && source.pourLog ? source.pourLog.map((p) => ({ ...p })) : [],
    grindSetting: source.grindSetting ?? '',
    dose: source.dose ? s(source.dose) : '',
    water: source.water ? s(source.water) : '',
    temp: source.waterTemp === undefined ? '' : s(opts.unit === 'F' ? cToF(source.waterTemp) : source.waterTemp),
    bloomWater: s(source.bloomWater),
    bloomTime: s(source.bloomTime),
    pours: s(source.pours),
    brewTime: timeText(source.brewTime, info.timeInHours),
    drawdown: timeText(source.drawdown),
    pressure: s(source.pressure),
    tds: s(brew.tds),
    rating: brew.rating,
    tasteNotes: brew.tasteNotes ? [...brew.tasteNotes] : [],
    notes: brew.notes ?? '',
    photo: brew.photo ?? '',
  };
}

const num = (v: string) => {
  const n = Number(v.replace(',', '.').trim());
  return v.trim() && Number.isFinite(n) ? n : undefined;
};

/** The brew to save (the server cleans and clamps it again). */
export function brewFromForm(form: BrewForm, unit: 'C' | 'F'): Record<string, unknown> {
  const info = methodInfo(form.method);
  const temp = num(form.temp);
  const at = new Date(form.at);
  // A café coffee keeps only what the café form asks for: the hidden recipe and gear were never typed.
  if (form.cafe) {
    return {
      id: form.id, at: Number.isNaN(at.getTime()) ? undefined : at.toISOString(), method: form.method, beanId: form.beanId || undefined,
      cafe: true, place: form.place.trim() || undefined, rating: form.rating, tasteNotes: form.tasteNotes, notes: form.notes, photo: form.photo || undefined,
    };
  }
  return {
    id: form.id,
    at: Number.isNaN(at.getTime()) ? undefined : at.toISOString(),
    method: form.method,
    brewerId: form.brewerId || undefined,
    grinderId: form.grinderId || undefined,
    kettleId: form.kettleId || undefined,
    scaleId: form.scaleId || undefined,
    filterId: form.filterId || undefined,
    waterId: form.waterId || undefined,
    beanId: form.beanId || undefined,
    rinsed: form.rinsed || undefined,
    cafe: form.cafe || undefined,
    place: form.cafe ? form.place.trim() || undefined : undefined,
    pourLog: form.pourLog.length ? form.pourLog : undefined,
    grindSetting: form.grindSetting,
    dose: num(form.dose),
    water: num(form.water),
    waterTemp: temp === undefined ? undefined : unit === 'F' ? fToC(temp) : temp,
    bloomWater: num(form.bloomWater),
    bloomTime: parseDuration(form.bloomTime),
    pours: num(form.pours),
    brewTime: parseDuration(form.brewTime, info.timeInHours),
    drawdown: parseDuration(form.drawdown),
    pressure: num(form.pressure),
    tds: num(form.tds),
    rating: form.rating,
    tasteNotes: form.tasteNotes,
    notes: form.notes,
    photo: form.photo || undefined,
  };
}

/** What's missing before the form can be saved, or '' when it's ready. */
export function formProblem(form: BrewForm): string {
  const dose = num(form.dose);
  const water = num(form.water);
  if (form.cafe) return Number.isNaN(new Date(form.at).getTime()) ? 'Pick when you had it.' : '';
  if (!dose || dose <= 0) return 'Add how much coffee went in.';
  if (!water || water <= 0) return `Add the ${methodInfo(form.method).waterLabel === 'Yield' ? 'yield' : 'water'}.`;
  if (Number.isNaN(new Date(form.at).getTime())) return 'Pick when it was brewed.';
  return '';
}

/** The live ratio for the form, or 0 while dose or water is missing. */
export function formRatio(form: Pick<BrewForm, 'dose' | 'water'>): number {
  const dose = num(form.dose);
  const water = num(form.water);
  return dose && water && dose > 0 ? Math.round((water / dose) * 10) / 10 : 0;
}

/** What a pour log fills in: the log itself, and from it the bloom and the number of pours. */
export function pourFields(form: Pick<BrewForm, 'method'>, pourLog: PourMark[]): Partial<BrewForm> {
  const info = methodInfo(form.method);
  const bloom = info.fields.includes('bloom') && pourLog.length > 1 ? pourLog[0] : undefined;
  const pours = pourLog.length - (bloom ? 1 : 0);
  return {
    pourLog,
    ...(bloom ? { bloomTime: String(bloom.t), ...(bloom.g ? { bloomWater: String(bloom.g) } : {}) } : {}),
    ...(info.fields.includes('pours') && pours > 0 ? { pours: String(pours) } : {}),
  };
}

/** What stopping the timer fills in: the time, and everything the pour log does. */
export function timerResult(form: Pick<BrewForm, 'method'>, total: number, pourLog: PourMark[]): Partial<BrewForm> {
  return { brewTime: formatDuration(total), ...pourFields(form, pourLog) };
}

/**
 * A pour typed or changed after the brew (TpeHN0H6): set mark `i` to a new time and weight,
 * or add one past the end, keeping the log in time order. A time that doesn't read is ignored.
 */
export function editPour(log: PourMark[], i: number, time: string, grams: string): PourMark[] {
  const t = parseDuration(time);
  const g = Math.round(Number(grams));
  if (t === undefined || !(t >= 0) || t > 6 * 3600) return log;
  const mark: PourMark = { t: Math.round(t), ...(g > 0 && g < 10000 ? { g } : {}) };
  const next = i >= log.length ? [...log, mark] : log.map((p, j) => (j === i ? mark : p));
  return next.sort((a, b) => a.t - b.t).slice(0, 20);
}

/** A step of the guided brew: what to pour to, and when it ended last time. */
export type PourTarget = { label: string; g?: number; t?: number };

/** "Bloom", "Pour 1"… for the `i`th of `total` timer marks on this method. */
export function pourLabel(method: MethodId, i: number, total: number): string {
  const bloom = methodInfo(method).fields.includes('bloom') && total > 1;
  return bloom && i === 0 ? 'Bloom' : `Pour ${bloom ? i : i + 1}`;
}

/**
 * The pours to aim for: last time's (times and weights), else the recipe split evenly, the
 * bloom first, each pour to the scale weight it should reach.
 */
export function pourTargets(form: Pick<BrewForm, 'method' | 'water' | 'bloomWater' | 'pours' | 'pourPlan'>): PourTarget[] {
  if (form.pourPlan.length) return form.pourPlan.map((p, i) => ({ label: pourLabel(form.method, i, form.pourPlan.length), ...(p.g ? { g: p.g } : {}), t: p.t }));
  const info = methodInfo(form.method);
  const water = num(form.water);
  if (!water || info.kind === 'espresso' || info.kind === 'cold') return [];
  const bloomWater = info.fields.includes('bloom') ? num(form.bloomWater) : undefined;
  const start = bloomWater && bloomWater < water ? bloomWater : 0;
  const n = Math.max(1, Math.min(10, Math.round(num(form.pours) ?? (info.fields.includes('pours') ? 3 : 1))));
  const out: PourTarget[] = start ? [{ label: 'Bloom', g: Math.round(start) }] : [];
  for (let k = 1; k <= n; k++) out.push({ label: `Pour ${k}`, g: Math.round(start + ((water - start) * k) / n) });
  return out;
}

/** A brew's timed pours for the log: "Bloom 0:40 · 40s · 45 g", "Pour 1 1:30 · 50s · 150 g". */
export function pourLines(brew: Pick<Brew, 'method' | 'pourLog'>): { label: string; at: string; takes: string; grams?: string }[] {
  const log = brew.pourLog ?? [];
  return log.map((p, i) => ({
    label: pourLabel(brew.method, i, log.length),
    at: formatDuration(p.t),
    takes: `${p.t - (i ? log[i - 1].t : 0)}s`,
    ...(p.g ? { grams: `${p.g} g` } : {}),
  }));
}
