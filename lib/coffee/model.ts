// The coffee brew log: equipment, beans and brews, kept on the account. Pure data
// and rules only (shared by the page and the API route), so everything here can be
// tested and the page can apply a change at once before the server saves it.

export type MethodId =
  | 'v60' | 'chemex' | 'kalita' | 'pourover' | 'aeropress' | 'french-press' | 'immersion'
  | 'drip' | 'espresso' | 'moka' | 'cold-brew' | 'other';

/** How a method brews, which decides the fields it shows and the advice it gets. */
export type MethodKind = 'pourover' | 'immersion' | 'aeropress' | 'drip' | 'espresso' | 'moka' | 'cold';

/** Optional fields a method can show, beyond dose, water and grind. */
export type BrewField = 'filter' | 'bloom' | 'pours' | 'drawdown' | 'pressure' | 'temp' | 'tds';

export type MethodInfo = {
  id: MethodId;
  label: string;
  short: string;
  icon: string;
  kind: MethodKind;
  fields: BrewField[];
  /** What the out weight is called: water poured in, or the drink that came out. */
  waterLabel: 'Water' | 'Yield';
  /** What the timed part is called. */
  timeLabel: string;
  /** Times are hours (cold brew), not minutes and seconds. */
  timeInHours?: boolean;
  /** A starting recipe for a first brew. */
  preset: { dose: number; water: number; tempC?: number; brewTime?: number; bloomTime?: number; pours?: number };
  /** The usual range for this method's ratio (water or yield per gram of coffee). */
  ratioRange: [number, number];
  /** The usual range for its timed part, in seconds. */
  timeRange: [number, number];
  /** The usual range for its water temperature, °C. */
  tempRange: [number, number];
};

const POUROVER_FIELDS: BrewField[] = ['filter', 'bloom', 'pours', 'drawdown', 'temp', 'tds'];

export const METHODS: MethodInfo[] = [
  { id: 'v60', label: 'V60', short: 'V60', icon: '🔻', kind: 'pourover', fields: POUROVER_FIELDS, waterLabel: 'Water', timeLabel: 'Total brew time', preset: { dose: 15, water: 250, tempC: 94, brewTime: 180, bloomTime: 45, pours: 3 }, ratioRange: [14, 17.5], timeRange: [150, 240], tempRange: [88, 100] },
  { id: 'chemex', label: 'Chemex', short: 'Chemex', icon: '⏳', kind: 'pourover', fields: POUROVER_FIELDS, waterLabel: 'Water', timeLabel: 'Total brew time', preset: { dose: 30, water: 500, tempC: 95, brewTime: 270, bloomTime: 45, pours: 4 }, ratioRange: [14.5, 17.5], timeRange: [210, 330], tempRange: [90, 100] },
  { id: 'kalita', label: 'Kalita Wave', short: 'Kalita', icon: '〰️', kind: 'pourover', fields: POUROVER_FIELDS, waterLabel: 'Water', timeLabel: 'Total brew time', preset: { dose: 20, water: 320, tempC: 94, brewTime: 210, bloomTime: 40, pours: 4 }, ratioRange: [14.5, 17.5], timeRange: [180, 255], tempRange: [88, 100] },
  { id: 'pourover', label: 'Other pourover', short: 'Pourover', icon: '💧', kind: 'pourover', fields: POUROVER_FIELDS, waterLabel: 'Water', timeLabel: 'Total brew time', preset: { dose: 15, water: 250, tempC: 94, brewTime: 180, bloomTime: 40, pours: 3 }, ratioRange: [14, 17.5], timeRange: [150, 270], tempRange: [88, 100] },
  { id: 'aeropress', label: 'AeroPress', short: 'AeroPress', icon: '🧪', kind: 'aeropress', fields: ['filter', 'bloom', 'temp', 'tds'], waterLabel: 'Water', timeLabel: 'Steep + press', preset: { dose: 15, water: 230, tempC: 88, brewTime: 150, bloomTime: 30 }, ratioRange: [11, 17], timeRange: [60, 240], tempRange: [80, 98] },
  { id: 'french-press', label: 'French press', short: 'French press', icon: '🫖', kind: 'immersion', fields: ['temp', 'tds'], waterLabel: 'Water', timeLabel: 'Steep time', preset: { dose: 30, water: 500, tempC: 95, brewTime: 240 }, ratioRange: [12, 17], timeRange: [180, 540], tempRange: [90, 100] },
  { id: 'immersion', label: 'Clever / immersion dripper', short: 'Clever', icon: '🍀', kind: 'immersion', fields: ['filter', 'temp', 'drawdown', 'tds'], waterLabel: 'Water', timeLabel: 'Steep time', preset: { dose: 20, water: 320, tempC: 94, brewTime: 180 }, ratioRange: [13, 17.5], timeRange: [120, 300], tempRange: [88, 100] },
  { id: 'drip', label: 'Drip machine', short: 'Drip', icon: '☕', kind: 'drip', fields: ['filter', 'temp', 'tds'], waterLabel: 'Water', timeLabel: 'Brew time', preset: { dose: 55, water: 1000 }, ratioRange: [14, 18], timeRange: [240, 480], tempRange: [88, 98] },
  { id: 'espresso', label: 'Espresso', short: 'Espresso', icon: '⚡', kind: 'espresso', fields: ['pressure', 'temp', 'tds'], waterLabel: 'Yield', timeLabel: 'Shot time', preset: { dose: 18, water: 36, tempC: 93, brewTime: 28 }, ratioRange: [1.5, 3], timeRange: [22, 35], tempRange: [88, 96] },
  { id: 'moka', label: 'Moka pot', short: 'Moka', icon: '🔥', kind: 'moka', fields: ['temp'], waterLabel: 'Water', timeLabel: 'Brew time', preset: { dose: 15, water: 150, tempC: 70, brewTime: 300 }, ratioRange: [7, 12], timeRange: [180, 480], tempRange: [20, 100] },
  { id: 'cold-brew', label: 'Cold brew', short: 'Cold brew', icon: '🧊', kind: 'cold', fields: ['filter', 'temp', 'tds'], waterLabel: 'Water', timeLabel: 'Steep time', timeInHours: true, preset: { dose: 100, water: 800, tempC: 20, brewTime: 16 * 3600 }, ratioRange: [4, 12], timeRange: [12 * 3600, 24 * 3600], tempRange: [2, 25] },
  { id: 'other', label: 'Other', short: 'Other', icon: '🫘', kind: 'immersion', fields: ['filter', 'bloom', 'pours', 'drawdown', 'pressure', 'temp', 'tds'], waterLabel: 'Water', timeLabel: 'Brew time', preset: { dose: 15, water: 250, tempC: 94, brewTime: 180 }, ratioRange: [12, 18], timeRange: [60, 600], tempRange: [80, 100] },
];

const METHOD_BY_ID = new Map(METHODS.map((m) => [m.id, m]));
export const isMethodId = (value: unknown): value is MethodId => typeof value === 'string' && METHOD_BY_ID.has(value as MethodId);
export const methodInfo = (id: MethodId | string | undefined): MethodInfo => METHOD_BY_ID.get(id as MethodId) ?? METHOD_BY_ID.get('other')!;
export const hasField = (method: MethodId, field: BrewField) => methodInfo(method).fields.includes(field);

export type EquipmentKind = 'brewer' | 'grinder' | 'kettle' | 'scale' | 'filter' | 'water' | 'other';
export const EQUIPMENT_KINDS: { id: EquipmentKind; label: string; plural: string; icon: string }[] = [
  { id: 'brewer', label: 'Brewer', plural: 'Brewers', icon: '🔻' },
  { id: 'grinder', label: 'Grinder', plural: 'Grinders', icon: '⚙️' },
  { id: 'kettle', label: 'Kettle', plural: 'Kettles', icon: '🫖' },
  { id: 'scale', label: 'Scale', plural: 'Scales', icon: '⚖️' },
  { id: 'filter', label: 'Filter', plural: 'Filters', icon: '📄' },
  { id: 'water', label: 'Water', plural: 'Water', icon: '💧' },
  { id: 'other', label: 'Other', plural: 'Other gear', icon: '🧰' },
];
const isEquipmentKind = (value: unknown): value is EquipmentKind => EQUIPMENT_KINDS.some((k) => k.id === value);

export type Equipment = {
  id: string;
  kind: EquipmentKind;
  name: string;
  /** A brewer's method, so picking it picks the method too. */
  method?: MethodId;
  /** A grinder whose higher numbers are finer (most go the other way). */
  higherIsFiner?: boolean;
  /** A grinder turned by hand or by a motor. */
  grindType?: GrindType;
  /** Every setting a grinder has: from min to max, with `marks` steps per number (1: whole numbers only). */
  scale?: GrindScale;
  /** How many cups a brewer makes, at CUP_ML a cup. */
  cups?: { min: number; max: number };
  /** The brewers a filter fits; none means any. */
  fits?: string[];
  notes?: string;
  /** Kept for old brews, hidden from the pickers. */
  retired?: boolean;
};

export type GrindType = 'hand' | 'electric';
export type GrindScale = { min: number; max: number; marks: number };
/** The steps between numbers a grinder can have: whole numbers, halves, thirds, quarters… */
export const GRIND_MARKS = [1, 2, 3, 4, 5, 6, 8, 10] as const;
/** A brewer's "cup", as brewer makers count them (a 6-cup Chemex holds about 900 ml). */
export const CUP_ML = 150;

export const ROAST_LEVELS = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
export type RoastLevel = (typeof ROAST_LEVELS)[number];

export type Bean = {
  id: string;
  name: string;
  roaster: string;
  origin?: string;
  process?: string;
  /** The roast the bag says. */
  roastLevel?: RoastLevel;
  /** The roast it looks to you, from the beans or their photo (axSvcDw0): some "medium" bags are darker. */
  actualRoast?: RoastLevel;
  /** A picture of the beans, to judge the roast by their colour (an id under the account's photos). */
  photo?: string;
  /** YYYY-MM-DD. */
  roastDate?: string;
  /** YYYY-MM-DD: the "best by" date, all most grocery-store bags have. */
  bestBy?: string;
  /** The flavours the bag lists. */
  tastingNotes?: string[];
  /** What the bag cost, in the person's own currency. */
  price?: number;
  /** How much was in the bag, to show what's left. */
  bagGrams?: number;
  notes?: string;
  /** Used up: hidden from the pickers, kept for its brews and stats. */
  finished?: boolean;
};

export type Brew = {
  id: string;
  /** ISO time it was brewed. */
  at: string;
  method: MethodId;
  brewerId?: string;
  grinderId?: string;
  kettleId?: string;
  /** The scale it was weighed on. */
  scaleId?: string;
  filterId?: string;
  /** The water used (tap, filtered, a mineral recipe), kept as gear of kind 'water'. */
  waterId?: string;
  beanId?: string;
  /** The paper filter was rinsed (and the brewer preheated) first. */
  rinsed?: boolean;
  /** Each pour the timer marked: seconds from the start and, if typed, the scale's weight after it. */
  pourLog?: PourMark[];
  /** In the grinder's own terms: "24 clicks", "2.5", "15". */
  grindSetting?: string;
  /** Coffee in, grams (0 for a café coffee whose recipe isn't known). */
  dose: number;
  /** Water in, grams; for espresso, the drink out (yield). 0 when not known (a café coffee). */
  water: number;
  /** Bought, not brewed at home (MCP1Ot0Q): only what's known is kept, and the recipe stats leave it out. */
  cafe?: boolean;
  /** Where a café coffee came from. */
  place?: string;
  /** °C, whatever unit the person types in. */
  waterTemp?: number;
  bloomWater?: number;
  /** Seconds. */
  bloomTime?: number;
  pours?: number;
  /** The timed part (brew, steep or shot), seconds. */
  brewTime?: number;
  /** Seconds from the last pour to the bed running dry. */
  drawdown?: number;
  /** Espresso pressure, bar. */
  pressure?: number;
  /** Total dissolved solids, %. */
  tds?: number;
  /** 0.5 to 5 in half steps; absent until it's been tasted. */
  rating?: number;
  tasteNotes: string[];
  notes?: string;
  /** A picture of the grounds or the cup (an id under the account's photos). */
  photo?: string;
};

export type PourMark = { t: number; g?: number };
export const MAX_POURS = 20;

export type CoffeeSettings = { tempUnit: 'C' | 'F' };

export type CoffeeData = {
  equipment: Equipment[];
  beans: Bean[];
  brews: Brew[];
  settings: CoffeeSettings;
};

export const MAX_BREWS = 5000;
export const MAX_EQUIPMENT = 100;
export const MAX_BEANS = 400;
export const MAX_TAGS = 12;

export const emptyCoffee = (): CoffeeData => ({ equipment: [], beans: [], brews: [], settings: { tempUnit: 'C' } });

// ---- Taste notes --------------------------------------------------------------------

/** What a taste note says about the brew, which the suggestions act on. */
export type TasteSignal = 'under' | 'over' | 'weak' | 'strong' | 'good' | 'flavor';

export const TASTE_GROUPS: { label: string; tags: { tag: string; signal: TasteSignal }[] }[] = [
  { label: 'Off', tags: [
    { tag: 'sour', signal: 'under' }, { tag: 'salty', signal: 'under' }, { tag: 'grassy', signal: 'under' },
    { tag: 'bitter', signal: 'over' }, { tag: 'harsh', signal: 'over' }, { tag: 'astringent', signal: 'over' }, { tag: 'dry', signal: 'over' },
    { tag: 'thin', signal: 'weak' }, { tag: 'watery', signal: 'weak' }, { tag: 'heavy', signal: 'strong' }, { tag: 'muddy', signal: 'strong' },
  ] },
  { label: 'Good', tags: [
    { tag: 'sweet', signal: 'good' }, { tag: 'balanced', signal: 'good' }, { tag: 'clean', signal: 'good' }, { tag: 'juicy', signal: 'good' },
    { tag: 'bright', signal: 'good' }, { tag: 'syrupy', signal: 'good' }, { tag: 'smooth', signal: 'good' },
  ] },
  { label: 'Flavour', tags: [
    { tag: 'fruity', signal: 'flavor' }, { tag: 'berry', signal: 'flavor' }, { tag: 'citrus', signal: 'flavor' }, { tag: 'floral', signal: 'flavor' },
    { tag: 'chocolatey', signal: 'flavor' }, { tag: 'nutty', signal: 'flavor' }, { tag: 'caramel', signal: 'flavor' }, { tag: 'tea-like', signal: 'flavor' },
    { tag: 'spicy', signal: 'flavor' }, { tag: 'earthy', signal: 'flavor' },
  ] },
];

const SIGNAL_BY_TAG = new Map(TASTE_GROUPS.flatMap((g) => g.tags.map((t) => [t.tag, t.signal] as const)));
// A few words people type for the same thing.
const ALIASES: Record<string, TasteSignal> = { acidic: 'under', tart: 'under', underextracted: 'under', 'under-extracted': 'under', burnt: 'over', overextracted: 'over', 'over-extracted': 'over', ashy: 'over', weak: 'weak', strong: 'strong', chalky: 'over', hollow: 'under' };
export const tasteSignal = (tag: string): TasteSignal => SIGNAL_BY_TAG.get(tag) ?? ALIASES[tag] ?? 'flavor';

export function cleanTag(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24).trim();
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const raw of value) {
    const tag = cleanTag(raw);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// ---- Cleaning -----------------------------------------------------------------------

export class CoffeeInputError extends Error {}

const ID = /^[\w-]{1,40}$/;
export const isCoffeeId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, max).trim() : '');
const line = (value: unknown, max: number) => text(value, max).replace(/\s+/g, ' ');

/** A finite number within [min, max] rounded to `step`, or undefined when there isn't one. */
export function clampNumber(value: unknown, min: number, max: number, step = 0.1): number | undefined {
  const n = typeof value === 'string' ? Number(value.replace(',', '.').trim()) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || (typeof value === 'string' && !value.trim())) return undefined;
  const clamped = Math.min(max, Math.max(min, n));
  const rounded = Math.round(clamped / step) * step;
  return Number(rounded.toFixed(4));
}

/** Like clampNumber, but zero or less means "not given" rather than the minimum. */
export function positiveNumber(value: unknown, min: number, max: number, step = 0.1): number | undefined {
  const n = clampNumber(value, -Infinity, Infinity, step);
  return n !== undefined && n > 0 ? clampNumber(n, min, max, step) : undefined;
}

/** A rating from 0.5 to 5 in half steps; anything else is "not rated yet". */
export function cleanRating(value: unknown): number | undefined {
  const n = clampNumber(value, 0, 5, 0.5);
  return n && n > 0 ? n : undefined;
}

const isoDay = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : undefined);
const isoTime = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined);

/** Drop keys whose value is undefined or '' so stored records stay small. */
function compact<T extends Record<string, unknown>>(record: T): T {
  for (const key of Object.keys(record)) if (record[key] === undefined || record[key] === '') delete record[key];
  return record;
}

function cleanScale(value: unknown): GrindScale | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const min = clampNumber(raw.min, 0, 1000, 0.01);
  const max = clampNumber(raw.max, 0, 1000, 0.01);
  const marks = GRIND_MARKS.find((m) => m === Number(raw.marks)) ?? 1;
  if (min === undefined || max === undefined || max <= min) return undefined;
  return { min, max, marks };
}

function cleanCups(value: unknown): { min: number; max: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const min = positiveNumber(raw.min, 0.5, 40, 0.5);
  const max = positiveNumber(raw.max, 0.5, 40, 0.5);
  if (!min && !max) return undefined;
  const lo = min ?? max!;
  const hi = max ?? min!;
  return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
}

function cleanPours(value: unknown): PourMark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: PourMark[] = [];
  for (const item of value.slice(0, MAX_POURS)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const t = clampNumber(r.t, 0, 48 * 3600, 1);
    if (t === undefined) continue;
    const g = positiveNumber(r.g, 1, 20_000, 1);
    out.push(g ? { t, g } : { t });
  }
  out.sort((a, b) => a.t - b.t);
  return out.length ? out : undefined;
}

export function cleanEquipment(value: unknown): Equipment | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = line(raw.name, 60);
  if (!isCoffeeId(raw.id) || !name || !isEquipmentKind(raw.kind)) return null;
  return compact({
    id: raw.id,
    kind: raw.kind,
    name,
    method: raw.kind === 'brewer' && isMethodId(raw.method) ? raw.method : undefined,
    higherIsFiner: raw.kind === 'grinder' && raw.higherIsFiner === true ? true : undefined,
    grindType: raw.kind === 'grinder' && (raw.grindType === 'hand' || raw.grindType === 'electric') ? (raw.grindType as GrindType) : undefined,
    scale: raw.kind === 'grinder' ? cleanScale(raw.scale) : undefined,
    cups: raw.kind === 'brewer' ? cleanCups(raw.cups) : undefined,
    fits: raw.kind === 'filter' && Array.isArray(raw.fits) && raw.fits.some(isCoffeeId) ? [...new Set(raw.fits.filter(isCoffeeId))].slice(0, 30) : undefined,
    notes: text(raw.notes, 500),
    retired: raw.retired === true ? true : undefined,
  });
}

export function cleanBean(value: unknown): Bean | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = line(raw.name, 80);
  if (!isCoffeeId(raw.id) || !name) return null;
  return compact({
    id: raw.id,
    name,
    roaster: line(raw.roaster, 60),
    origin: line(raw.origin, 60),
    process: line(raw.process, 40),
    roastLevel: ROAST_LEVELS.includes(raw.roastLevel as RoastLevel) ? (raw.roastLevel as RoastLevel) : undefined,
    actualRoast: ROAST_LEVELS.includes(raw.actualRoast as RoastLevel) ? (raw.actualRoast as RoastLevel) : undefined,
    photo: isCoffeeId(raw.photo) ? raw.photo : undefined,
    roastDate: isoDay(raw.roastDate),
    bestBy: isoDay(raw.bestBy),
    tastingNotes: Array.isArray(raw.tastingNotes) && cleanTags(raw.tastingNotes).length ? cleanTags(raw.tastingNotes) : undefined,
    price: positiveNumber(raw.price, 0.01, 10_000, 0.01),
    bagGrams: positiveNumber(raw.bagGrams, 1, 10_000, 1),
    notes: text(raw.notes, 1000),
    finished: raw.finished === true ? true : undefined,
  });
}

/** A brew as stored, or null when it lacks what every brew needs (id, time, method, and dose and water unless it's a café coffee). */
export function cleanBrew(value: unknown): Brew | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const at = isoTime(raw.at);
  const method = isMethodId(raw.method) ? raw.method : undefined;
  const dose = positiveNumber(raw.dose, 0.5, 2000, 0.1);
  const water = positiveNumber(raw.water, 1, 20_000, 1);
  const cafe = raw.cafe === true;
  if (!isCoffeeId(raw.id) || !at || !method || (!cafe && (!dose || !water))) return null;
  const ref = (v: unknown) => (isCoffeeId(v) ? v : undefined);
  const info = methodInfo(method);
  const has = (f: BrewField) => info.fields.includes(f);
  const bloomWater = has('bloom') ? positiveNumber(raw.bloomWater, 1, 2000, 1) : undefined;
  return compact({
    id: raw.id,
    at,
    method,
    brewerId: ref(raw.brewerId),
    grinderId: ref(raw.grinderId),
    kettleId: ref(raw.kettleId),
    scaleId: ref(raw.scaleId),
    filterId: ref(raw.filterId),
    waterId: ref(raw.waterId),
    beanId: ref(raw.beanId),
    rinsed: has('filter') && raw.rinsed === true ? true : undefined,
    pourLog: cleanPours(raw.pourLog),
    grindSetting: line(raw.grindSetting, 30),
    dose: dose ?? 0,
    water: water ?? 0,
    cafe: cafe || undefined,
    place: cafe ? line(raw.place, 80) : undefined,
    waterTemp: has('temp') ? clampNumber(raw.waterTemp, 0, 100, 0.5) : undefined,
    bloomWater,
    bloomTime: has('bloom') ? positiveNumber(raw.bloomTime, 1, 600, 1) : undefined,
    pours: has('pours') ? positiveNumber(raw.pours, 1, 20, 1) : undefined,
    brewTime: positiveNumber(raw.brewTime, 1, 48 * 3600, 1),
    drawdown: has('drawdown') ? positiveNumber(raw.drawdown, 1, 1200, 1) : undefined,
    pressure: has('pressure') ? positiveNumber(raw.pressure, 0.5, 20, 0.1) : undefined,
    tds: has('tds') ? positiveNumber(raw.tds, 0.1, 25, 0.01) : undefined,
    rating: cleanRating(raw.rating),
    tasteNotes: cleanTags(raw.tasteNotes),
    notes: text(raw.notes, 2000),
    photo: ref(raw.photo),
  });
}

const byNewest = (a: Brew, b: Brew) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

function uniqueById<T extends { id: string }>(list: unknown, clean: (v: unknown) => T | null, max: number): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(list) ? list : []) {
    const cleaned = clean(item);
    if (!cleaned || seen.has(cleaned.id)) continue;
    seen.add(cleaned.id);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

/** Whatever was stored, as valid data: each thing once, brews newest first. */
export function normalizeCoffee(value: unknown): CoffeeData {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const settings = raw.settings && typeof raw.settings === 'object' ? (raw.settings as Record<string, unknown>) : {};
  return {
    equipment: uniqueById(raw.equipment, cleanEquipment, MAX_EQUIPMENT),
    beans: uniqueById(raw.beans, cleanBean, MAX_BEANS),
    brews: uniqueById(raw.brews, cleanBrew, MAX_BREWS).sort(byNewest),
    settings: { tempUnit: settings.tempUnit === 'F' ? 'F' : 'C' },
  };
}

// ---- Changes ------------------------------------------------------------------------

export type CoffeeAction =
  | { type: 'save-brew'; brew: unknown }
  | { type: 'rate-brew'; id: string; rating?: unknown; tasteNotes?: unknown; notes?: unknown }
  | { type: 'remove-brew'; id: string }
  | { type: 'save-equipment'; item: unknown }
  | { type: 'remove-equipment'; id: string }
  | { type: 'save-bean'; bean: unknown }
  | { type: 'remove-bean'; id: string }
  | { type: 'settings'; settings: Partial<CoffeeSettings> };

function upsert<T extends { id: string }>(list: T[], item: T, max: number, what: string) {
  const at = list.findIndex((x) => x.id === item.id);
  if (at >= 0) list[at] = item;
  else {
    if (list.length >= max) throw new CoffeeInputError(`That’s the most ${what} the log keeps (${max}).`);
    list.push(item);
  }
}

/**
 * Apply one change to `data` in place. Things still used by a brew are retired
 * (equipment) or marked finished (beans) rather than deleted, so old brews keep
 * their names. Returns the photo ids no brew uses any more, to delete.
 */
export function applyCoffeeAction(data: CoffeeData, action: CoffeeAction): { orphanedPhotos: string[] } {
  const orphaned: string[] = [];
  switch (action?.type) {
    case 'save-brew': {
      const brew = cleanBrew(action.brew);
      if (!brew) throw new CoffeeInputError('A brew needs a method, the coffee’s weight and the water’s.');
      const old = data.brews.find((b) => b.id === brew.id);
      if (old?.photo && old.photo !== brew.photo) orphaned.push(old.photo);
      upsert(data.brews, brew, MAX_BREWS, 'brews');
      data.brews.sort(byNewest);
      break;
    }
    case 'rate-brew': {
      const brew = data.brews.find((b) => b.id === action.id);
      if (!brew) throw new CoffeeInputError('That brew isn’t there any more.');
      if ('rating' in action) {
        const rating = cleanRating(action.rating);
        if (rating) brew.rating = rating;
        else delete brew.rating;
      }
      if ('tasteNotes' in action) brew.tasteNotes = cleanTags(action.tasteNotes);
      if ('notes' in action) {
        const notes = text(action.notes, 2000);
        if (notes) brew.notes = notes;
        else delete brew.notes;
      }
      break;
    }
    case 'remove-brew': {
      const brew = data.brews.find((b) => b.id === action.id);
      if (brew?.photo) orphaned.push(brew.photo);
      data.brews = data.brews.filter((b) => b.id !== action.id);
      break;
    }
    case 'save-equipment': {
      const item = cleanEquipment(action.item);
      if (!item) throw new CoffeeInputError('Equipment needs a name.');
      upsert(data.equipment, item, MAX_EQUIPMENT, 'pieces of equipment');
      break;
    }
    case 'remove-equipment': {
      const used = data.brews.some((b) => gearOf(b).includes(action.id));
      if (used) {
        const item = data.equipment.find((e) => e.id === action.id);
        if (item) item.retired = true;
      } else data.equipment = data.equipment.filter((e) => e.id !== action.id);
      break;
    }
    case 'save-bean': {
      const bean = cleanBean(action.bean);
      if (!bean) throw new CoffeeInputError('Beans need a name.');
      const old = data.beans.find((b) => b.id === bean.id);
      if (old?.photo && old.photo !== bean.photo) orphaned.push(old.photo);
      upsert(data.beans, bean, MAX_BEANS, 'beans');
      break;
    }
    case 'remove-bean': {
      if (data.brews.some((b) => b.beanId === action.id)) {
        const bean = data.beans.find((b) => b.id === action.id);
        if (bean) bean.finished = true;
      } else {
        const gone = data.beans.find((b) => b.id === action.id);
        if (gone?.photo) orphaned.push(gone.photo);
        data.beans = data.beans.filter((b) => b.id !== action.id);
      }
      break;
    }
    case 'settings':
      data.settings = { tempUnit: action.settings?.tempUnit === 'F' ? 'F' : action.settings?.tempUnit === 'C' ? 'C' : data.settings.tempUnit };
      break;
    default:
      throw new CoffeeInputError('Unknown change.');
  }
  // A photo another brew or a bean still shows stays.
  const inUse = new Set([...data.brews, ...data.beans].map((b) => b.photo).filter(Boolean));
  return { orphanedPhotos: orphaned.filter((p) => !inUse.has(p)) };
}

// ---- Derived values -----------------------------------------------------------------

/** Water (or yield) per gram of coffee, to one decimal place. */
/** The roast to go by: yours when you've judged it, else the bag's. */
export const roastOf = (bean: Pick<Bean, 'roastLevel' | 'actualRoast'>): RoastLevel | undefined => bean.actualRoast ?? bean.roastLevel;

/** "medium-dark (bag says medium)" when you see it differently from the bag, else the one roast known. */
export function roastText(bean: Pick<Bean, 'roastLevel' | 'actualRoast'>): string {
  const { roastLevel: bag, actualRoast: seen } = bean;
  if (seen && bag && seen !== bag) return `${seen} (bag says ${bag})`;
  return seen ?? bag ?? '';
}

/** Brewed at home with a known recipe: what the recipe stats, suggestions and "brew again" use. */
export const isHomeBrew = (b: Pick<Brew, 'cafe' | 'dose' | 'water'>) => !b.cafe && b.dose > 0 && b.water > 0;

export const brewRatio = (brew: Pick<Brew, 'dose' | 'water'>) => (brew.dose > 0 ? Math.round((brew.water / brew.dose) * 10) / 10 : 0);

/** "1:16.0" (espresso keeps one decimal as well: "1:2.0"). */
export const formatRatio = (ratio: number) => (ratio > 0 ? `1:${ratio.toFixed(1)}` : '—');

/** Whole days from roasting to brewing, or undefined without a roast date. */
export function daysOffRoast(brew: Pick<Brew, 'at'>, bean: Pick<Bean, 'roastDate'> | undefined): number | undefined {
  if (!bean?.roastDate) return undefined;
  const roasted = Date.parse(`${bean.roastDate}T00:00:00`);
  const brewed = new Date(brew.at);
  const brewDay = new Date(brewed.getFullYear(), brewed.getMonth(), brewed.getDate()).getTime();
  const days = Math.round((brewDay - roasted) / 86_400_000);
  return days >= 0 ? days : undefined;
}

/**
 * Extraction yield (%) from a TDS reading: dissolved coffee in the cup over the
 * dose. The drink weight is the yield for espresso; for everything else it's the
 * water less what the grounds hold back (about twice the dose).
 */
export function extractionYield(brew: Pick<Brew, 'method' | 'dose' | 'water' | 'tds'>): number | undefined {
  if (!brew.tds || !brew.dose) return undefined;
  const kind = methodInfo(brew.method).kind;
  const drink = kind === 'espresso' ? brew.water : Math.max(0, brew.water - 2 * brew.dose);
  const ey = (brew.tds * drink) / brew.dose;
  return ey > 0 ? Math.round(ey * 10) / 10 : undefined;
}

const GLYPHS: Record<string, string> = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/5': '⅕', '2/5': '⅖', '3/5': '⅗', '4/5': '⅘', '1/6': '⅙', '5/6': '⅚', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };
const GLYPH_VALUE = new Map(Object.entries(GLYPHS).map(([f, g]) => { const [a, b] = f.split('/').map(Number); return [g, a / b]; }));
/** A number, then maybe a fraction: "24", "2.5", "5⅓", "5 1/3". */
const GRIND_RE = /-?\d+(?:[.,]\d+)?(?:\s*[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\s+\d+\/\d+(?!\d))?/;

/** The first number in a grind setting ("24 clicks" → 24, "2.5" → 2.5, "5⅓" → 5.33), for charts and steps. */
export function grindNumber(setting: string | undefined): number | undefined {
  const m = setting?.match(GRIND_RE);
  if (!m) return undefined;
  const whole = m[0].match(/^-?\d+(?:[.,]\d+)?/)![0];
  let n = Number(whole.replace(',', '.'));
  const rest = m[0].slice(whole.length).trim();
  if (rest) {
    const frac = GLYPH_VALUE.get(rest) ?? (() => { const [a, b] = rest.split('/').map(Number); return b ? a / b : 0; })();
    n += n < 0 ? -frac : frac;
  }
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : undefined;
}

/**
 * A setting on a grinder with `marks` steps per number: halves, quarters, fifths, eighths and
 * tenths as decimals (5.5, 5.25); thirds and sixths as fractions (5⅓, 5⅚).
 */
export function formatGrind(value: number, marks = 1): string {
  const steps = Math.round(value * marks);
  const whole = Math.floor(steps / marks);
  let k = steps - whole * marks;
  if (!k) return String(whole);
  let d = marks;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(k, d);
  k /= g; d /= g;
  if ([2, 4, 5, 8, 10].includes(d)) return String(Number((whole + k / d).toFixed(3)));
  return GLYPHS[`${k}/${d}`] ? `${whole}${GLYPHS[`${k}/${d}`]}` : `${whole} ${k}/${d}`;
}

/** Every setting on a grinder's scale, lowest first. */
export function grindSettings(scale: GrindScale): string[] {
  const out: string[] = [];
  const from = Math.ceil(scale.min * scale.marks - 1e-6);
  const to = Math.floor(scale.max * scale.marks + 1e-6);
  for (let i = from; i <= to && out.length < 2000; i++) out.push(formatGrind(i / scale.marks, scale.marks));
  return out;
}

/** The setting with its number moved by `delta`, keeping any words ("24 clicks" + -2 → "22 clicks"). On a grinder with a scale it snaps to its marks and stays within it. */
export function shiftGrind(setting: string, delta: number, scale?: GrindScale): string {
  const m = setting.match(GRIND_RE);
  if (!m) return setting;
  const n = grindNumber(m[0])!;
  let text: string;
  if (scale) {
    const next = Math.min(scale.max, Math.max(scale.min, Math.round((n + delta) * scale.marks) / scale.marks));
    text = formatGrind(next, scale.marks);
  } else {
    const decimals = Math.max((m[0].split(/[.,]/)[1] ?? '').length, (String(delta).split('.')[1] ?? '').length);
    text = Math.max(0, n + delta).toFixed(decimals);
  }
  return setting.slice(0, m.index) + text + setting.slice(m.index! + m[0].length);
}

/** One step for suggestions on this grinder: grindStep's size, rounded to the grinder's marks. */
export function grinderStep(value: number, scale?: GrindScale): number {
  if (!scale) return grindStep(value);
  return Math.max(1, Math.round(grindStep(value) * scale.marks)) / scale.marks;
}

/** "1–11, in thirds" */
export function describeScale(scale: GrindScale): string {
  const names: Record<number, string> = { 1: 'whole numbers', 2: 'halves', 3: 'thirds', 4: 'quarters', 5: 'fifths', 6: 'sixths', 8: 'eighths', 10: 'tenths' };
  return `${formatGrind(scale.min, scale.marks)}–${formatGrind(scale.max, scale.marks)}, ${scale.marks === 1 ? 'whole numbers' : `in ${names[scale.marks]}`}`;
}

/** A brewer's capacity in water: "1–4 cups (150–600 ml)". */
export const describeCups = (cups: { min: number; max: number }) =>
  `${cups.min === cups.max ? cups.min : `${cups.min}–${cups.max}`} cup${cups.max === 1 ? '' : 's'} (${cups.min === cups.max ? cups.min * CUP_ML : `${cups.min * CUP_ML}–${cups.max * CUP_ML}`} ml)`;

/** What's wrong with this much water in this brewer, or '' when it fits (or the brewer has no range). Espresso's "water" is the yield, so it's never checked. */
export function capacityProblem(brewer: Pick<Equipment, 'cups' | 'name'> | undefined, water: number, method: MethodId): string {
  if (!brewer?.cups || !water || methodInfo(method).kind === 'espresso') return '';
  const lo = brewer.cups.min * CUP_ML;
  const hi = brewer.cups.max * CUP_ML;
  if (water > hi * 1.05) return `More than the ${brewer.name} makes (up to ${hi} ml).`;
  if (water < lo * 0.8) return `Less than the ${brewer.name} is made for (from ${lo} ml).`;
  return '';
}

/** Every piece of gear a brew used. */
export const gearOf = (b: Brew) => [b.brewerId, b.grinderId, b.kettleId, b.scaleId, b.filterId, b.waterId].filter((id): id is string => !!id);

/** Filters to offer for a brewer: the ones tied to it, and those not tied to any brewer. */
export function filtersFor(data: CoffeeData, brewerId: string | undefined, keep?: string): Equipment[] {
  return data.equipment.filter((e) => e.kind === 'filter' && (!e.retired || e.id === keep) && (!brewerId || !e.fits?.length || e.fits.includes(brewerId) || e.id === keep));
}

/**
 * The filter a brew with this brewer should use: the current one if it fits, else the only
 * filter tied to this brewer, else the only filter there is (when it fits), else none.
 */
export function filterForBrewer(data: CoffeeData, brewerId: string | undefined, current?: string): string | undefined {
  const fitting = filtersFor(data, brewerId);
  if (current && fitting.some((f) => f.id === current)) return current;
  const tied = brewerId ? fitting.filter((f) => f.fits?.includes(brewerId)) : [];
  if (tied.length === 1) return tied[0].id;
  if (!tied.length && fitting.length === 1 && !current) return fitting[0].id;
  return undefined;
}

/** A grind step that suits the grinder's scale: 2 on a 0–40 dial, 0.5 on 0–10, 0.2 below 3. */
export function grindStep(value: number): number {
  const abs = Math.abs(value);
  if (abs >= 15) return Math.max(1, Math.round(abs * 0.08));
  if (abs >= 3) return 0.5;
  return 0.2;
}

export const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
export const fToC = (f: number) => Math.round((((f - 32) * 5) / 9) * 2) / 2;
export const formatTemp = (c: number | undefined, unit: 'C' | 'F') => (c === undefined ? '—' : unit === 'F' ? `${cToF(c)}°F` : `${Number.isInteger(c) ? c : c.toFixed(1)}°C`);

/** 185 → "3:05"; with `hours`, 57600 → "16 h". */
export function formatDuration(seconds: number | undefined, hours = false): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '—';
  if (hours || seconds >= 3600) {
    const h = seconds / 3600;
    return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
  }
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * What someone typed as a time, in seconds: "3:30", "3m30s", "210", "45s", "4m",
 * "16h", "1:02:00". A bare number is seconds, or hours when `hours` is set.
 */
export function parseDuration(value: string, hours = false): number | undefined {
  const v = value.trim().toLowerCase().replace(',', '.');
  if (!v) return undefined;
  const colon = v.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colon) {
    const [a, b, c] = [Number(colon[1]), Number(colon[2]), colon[3] === undefined ? undefined : Number(colon[3])];
    return c === undefined ? a * 60 + b : a * 3600 + b * 60 + c;
  }
  const units = v.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?|s)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?|s)?)?)?$/);
  if (units && (units[1] || units[2] || units[3])) {
    return Math.round(Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0));
  }
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * (hours ? 3600 : 1));
  return undefined;
}

// ---- New brews ----------------------------------------------------------------------

/** What the brew form starts from: everything but the id, time, tasting and photo. */
export type BrewDraft = Omit<Brew, 'id' | 'at' | 'rating' | 'tasteNotes' | 'notes' | 'photo'>;

const RECIPE_KEYS = ['method', 'brewerId', 'grinderId', 'kettleId', 'scaleId', 'filterId', 'waterId', 'rinsed', 'beanId', 'grindSetting', 'dose', 'water', 'waterTemp', 'bloomWater', 'bloomTime', 'pours', 'brewTime', 'drawdown', 'pressure', 'pourLog'] as const;

/** A brew's recipe, ready to brew again. */
export function recipeOf(brew: Brew): BrewDraft {
  const draft = {} as Record<string, unknown>;
  for (const key of RECIPE_KEYS) if (brew[key] !== undefined) draft[key] = brew[key];
  return draft as BrewDraft;
}

/** A method's starting recipe, with the first brewer saved for it. */
export function presetDraft(method: MethodId, data?: CoffeeData): BrewDraft {
  const info = methodInfo(method);
  const p = info.preset;
  const brewer = data?.equipment.find((e) => e.kind === 'brewer' && !e.retired && e.method === method);
  return compact({
    method,
    brewerId: brewer?.id,
    dose: p.dose,
    water: p.water,
    waterTemp: info.fields.includes('temp') ? p.tempC : undefined,
    bloomWater: info.fields.includes('bloom') && p.bloomTime ? Math.round(p.dose * 2.5) : undefined,
    bloomTime: info.fields.includes('bloom') ? p.bloomTime : undefined,
    pours: info.fields.includes('pours') ? p.pours : undefined,
    brewTime: p.brewTime,
  }) as BrewDraft;
}

/**
 * Where a new brew starts: the last brew of this bean with this method, else the
 * last with this method, else (with no method asked for) the last brew of all,
 * else the method's preset. Gear and beans that have been put away are left out.
 */
export function brewDefaults(data: CoffeeData, opts: { method?: MethodId; beanId?: string } = {}): BrewDraft {
  const { method, beanId } = opts;
  const brews = data.brews.filter(isHomeBrew); // newest first; a café coffee is no recipe to follow
  const match = (method && beanId && brews.find((b) => b.method === method && b.beanId === beanId))
    || (method && brews.find((b) => b.method === method))
    || (!method && beanId && brews.find((b) => b.beanId === beanId))
    || (!method && brews[0]);
  const draft: BrewDraft = match ? recipeOf(match) : presetDraft(method ?? 'v60', data);
  if (beanId) draft.beanId = beanId;
  const active = (id: string | undefined, kind: EquipmentKind) => !!id && data.equipment.some((e) => e.id === id && e.kind === kind && !e.retired);
  if (!active(draft.brewerId, 'brewer')) delete draft.brewerId;
  if (!active(draft.grinderId, 'grinder')) delete draft.grinderId;
  if (!active(draft.kettleId, 'kettle')) delete draft.kettleId;
  if (!active(draft.scaleId, 'scale')) delete draft.scaleId;
  if (!active(draft.filterId, 'filter')) delete draft.filterId;
  if (!active(draft.waterId, 'water')) delete draft.waterId;
  if (draft.beanId && !data.beans.some((b) => b.id === draft.beanId && !b.finished)) delete draft.beanId;
  // An only grinder or kettle is the one being used.
  const only = (kind: EquipmentKind) => {
    const list = data.equipment.filter((e) => e.kind === kind && !e.retired);
    return list.length === 1 ? list[0].id : undefined;
  };
  draft.grinderId ??= only('grinder');
  draft.kettleId ??= only('kettle');
  draft.scaleId ??= only('scale');
  draft.waterId ??= only('water');
  // So is an only open bag.
  if (!draft.beanId) {
    const open = data.beans.filter((b) => !b.finished);
    if (open.length === 1) draft.beanId = open[0].id;
  }
  if (!draft.brewerId) {
    const brewer = data.equipment.find((e) => e.kind === 'brewer' && !e.retired && e.method === draft.method);
    if (brewer) draft.brewerId = brewer.id;
  }
  if (hasField(draft.method, 'filter')) {
    const filter = filterForBrewer(data, draft.brewerId, draft.filterId);
    if (filter) draft.filterId = filter;
    else delete draft.filterId;
  }
  return draft;
}

/** Grams of a bag used so far, and what's left when the bag's weight is known. */
export function beanUsage(data: CoffeeData, bean: Bean): { used: number; left?: number; brews: number } {
  const brews = data.brews.filter((b) => b.beanId === bean.id);
  const used = Math.round(brews.reduce((sum, b) => sum + b.dose, 0));
  return { used, brews: brews.length, ...(bean.bagGrams ? { left: Math.max(0, bean.bagGrams - used) } : {}) };
}

export const beanLabel = (bean: Bean | undefined) => (bean ? (bean.roaster ? `${bean.name} · ${bean.roaster}` : bean.name) : 'Unknown beans');
