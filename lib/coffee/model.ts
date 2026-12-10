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

export type EquipmentKind = 'brewer' | 'grinder' | 'kettle' | 'scale' | 'filter' | 'other';
export const EQUIPMENT_KINDS: { id: EquipmentKind; label: string; plural: string; icon: string }[] = [
  { id: 'brewer', label: 'Brewer', plural: 'Brewers', icon: '🔻' },
  { id: 'grinder', label: 'Grinder', plural: 'Grinders', icon: '⚙️' },
  { id: 'kettle', label: 'Kettle', plural: 'Kettles', icon: '🫖' },
  { id: 'scale', label: 'Scale', plural: 'Scales', icon: '⚖️' },
  { id: 'filter', label: 'Filter', plural: 'Filters', icon: '📄' },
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
  notes?: string;
  /** Kept for old brews, hidden from the pickers. */
  retired?: boolean;
};

export const ROAST_LEVELS = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
export type RoastLevel = (typeof ROAST_LEVELS)[number];

export type Bean = {
  id: string;
  name: string;
  roaster: string;
  origin?: string;
  process?: string;
  roastLevel?: RoastLevel;
  /** YYYY-MM-DD. */
  roastDate?: string;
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
  filterId?: string;
  beanId?: string;
  /** In the grinder's own terms: "24 clicks", "2.5", "15". */
  grindSetting?: string;
  /** Coffee in, grams. */
  dose: number;
  /** Water in, grams; for espresso, the drink out (yield). */
  water: number;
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
    roastDate: isoDay(raw.roastDate),
    bagGrams: positiveNumber(raw.bagGrams, 1, 10_000, 1),
    notes: text(raw.notes, 1000),
    finished: raw.finished === true ? true : undefined,
  });
}

/** A brew as stored, or null when it lacks what every brew needs (id, time, method, dose and water). */
export function cleanBrew(value: unknown): Brew | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const at = isoTime(raw.at);
  const method = isMethodId(raw.method) ? raw.method : undefined;
  const dose = positiveNumber(raw.dose, 0.5, 2000, 0.1);
  const water = positiveNumber(raw.water, 1, 20_000, 1);
  if (!isCoffeeId(raw.id) || !at || !method || !dose || !water) return null;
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
    filterId: ref(raw.filterId),
    beanId: ref(raw.beanId),
    grindSetting: line(raw.grindSetting, 30),
    dose,
    water,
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
      const used = data.brews.some((b) => [b.brewerId, b.grinderId, b.kettleId, b.filterId].includes(action.id));
      if (used) {
        const item = data.equipment.find((e) => e.id === action.id);
        if (item) item.retired = true;
      } else data.equipment = data.equipment.filter((e) => e.id !== action.id);
      break;
    }
    case 'save-bean': {
      const bean = cleanBean(action.bean);
      if (!bean) throw new CoffeeInputError('Beans need a name.');
      upsert(data.beans, bean, MAX_BEANS, 'beans');
      break;
    }
    case 'remove-bean': {
      if (data.brews.some((b) => b.beanId === action.id)) {
        const bean = data.beans.find((b) => b.id === action.id);
        if (bean) bean.finished = true;
      } else data.beans = data.beans.filter((b) => b.id !== action.id);
      break;
    }
    case 'settings':
      data.settings = { tempUnit: action.settings?.tempUnit === 'F' ? 'F' : action.settings?.tempUnit === 'C' ? 'C' : data.settings.tempUnit };
      break;
    default:
      throw new CoffeeInputError('Unknown change.');
  }
  // A photo another brew still shows stays.
  const inUse = new Set(data.brews.map((b) => b.photo).filter(Boolean));
  return { orphanedPhotos: orphaned.filter((p) => !inUse.has(p)) };
}

// ---- Derived values -----------------------------------------------------------------

/** Water (or yield) per gram of coffee, to one decimal place. */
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

/** The first number in a grind setting ("24 clicks" → 24, "2.5" → 2.5), for charts and steps. */
export function grindNumber(setting: string | undefined): number | undefined {
  const m = setting?.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return undefined;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/** The setting with its number moved by `delta`, keeping any words ("24 clicks" + -2 → "22 clicks"). */
export function shiftGrind(setting: string, delta: number): string {
  const m = setting.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return setting;
  const decimals = Math.max((m[0].split(/[.,]/)[1] ?? '').length, (String(delta).split('.')[1] ?? '').length);
  const next = Math.max(0, Number(m[0].replace(',', '.')) + delta);
  return setting.slice(0, m.index) + next.toFixed(decimals) + setting.slice(m.index! + m[0].length);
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

const RECIPE_KEYS = ['method', 'brewerId', 'grinderId', 'kettleId', 'filterId', 'beanId', 'grindSetting', 'dose', 'water', 'waterTemp', 'bloomWater', 'bloomTime', 'pours', 'brewTime', 'drawdown', 'pressure'] as const;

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
  const brews = data.brews; // newest first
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
  if (!active(draft.filterId, 'filter')) delete draft.filterId;
  if (draft.beanId && !data.beans.some((b) => b.id === draft.beanId && !b.finished)) delete draft.beanId;
  // An only grinder or kettle is the one being used.
  const only = (kind: EquipmentKind) => {
    const list = data.equipment.filter((e) => e.kind === kind && !e.retired);
    return list.length === 1 ? list[0].id : undefined;
  };
  draft.grinderId ??= only('grinder');
  draft.kettleId ??= only('kettle');
  // So is an only open bag.
  if (!draft.beanId) {
    const open = data.beans.filter((b) => !b.finished);
    if (open.length === 1) draft.beanId = open[0].id;
  }
  if (!draft.brewerId) {
    const brewer = data.equipment.find((e) => e.kind === 'brewer' && !e.retired && e.method === draft.method);
    if (brewer) draft.brewerId = brewer.id;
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
