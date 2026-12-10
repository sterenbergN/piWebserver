// Suggestions for the next brew, from the person's own brews and the usual
// brewing rules of thumb (sour is under-extracted: grind finer, brew hotter or
// longer; bitter is over-extracted: the other way; thin wants more coffee, heavy
// less). Every suggestion says why, and every number it offers stays inside the
// method's usual range.

import {
  brewRatio, daysOffRoast, formatDuration, formatRatio, formatTemp, grindNumber, grinderStep, isHomeBrew, grindStep, methodInfo, recipeOf,
  shiftGrind, tasteSignal, type Brew, type BrewDraft, type CoffeeData, type MethodId,
} from './model';
import { bestBrew, isRated, ratingByBin, type RatedBrew } from './stats';

export type Suggestion = {
  id: string;
  /** fix: something tasted off; try: the data points somewhere; good: keep going; info: worth knowing. */
  tone: 'fix' | 'try' | 'good' | 'info';
  title: string;
  why: string;
  /** The changed recipe to brew next, when the suggestion has one. */
  draft?: BrewDraft;
};

/** Below this many rated brews the log says there isn't enough to go on. */
export const MIN_RATED = 3;

const clamp = (n: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

type Ctx = {
  data: CoffeeData;
  method: MethodId;
  brews: Brew[];
  rated: RatedBrew[];
  last?: Brew;
  unit: 'C' | 'F';
  now: Date;
};

/** "22 clicks" one step finer or coarser on this grinder, or undefined when the setting has no number. */
function grindMove(ctx: Ctx, brew: Brew, finer: boolean): string | undefined {
  const n = grindNumber(brew.grindSetting);
  if (n === undefined || !brew.grindSetting) return undefined;
  const grinder = ctx.data.equipment.find((e) => e.id === brew.grinderId);
  const higherIsFiner = grinder?.higherIsFiner === true;
  const step = grinderStep(n, grinder?.scale);
  return shiftGrind(brew.grindSetting, finer === higherIsFiner ? step : -step, grinder?.scale);
}

function extractionFix(ctx: Ctx, brew: Brew, more: boolean): Suggestion {
  const info = methodInfo(ctx.method);
  const tags = brew.tasteNotes.filter((t) => tasteSignal(t) === (more ? 'under' : 'over'));
  const tasted = tags.length ? tags.join(' and ') : more ? 'sour' : 'bitter';
  const draft = recipeOf(brew);
  const options: string[] = [];
  const grind = grindMove(ctx, brew, more);
  if (grind) {
    draft.grindSetting = grind;
    options.push(`grind ${more ? 'finer' : 'coarser'} (${brew.grindSetting} → ${grind})`);
  } else options.push(`grind ${more ? 'finer' : 'coarser'}`);

  if (info.kind === 'espresso') {
    const ratio = clamp(round1(brewRatio(brew) + (more ? 0.25 : -0.25)), info.ratioRange);
    const yieldG = Math.round(brew.dose * ratio);
    if (yieldG !== brew.water) options.push(`or pull ${more ? 'a longer' : 'a shorter'} shot (${brew.water} g → ${yieldG} g out)`);
    if (!grind) draft.water = yieldG;
  } else if (info.kind === 'moka') {
    options.push(more ? 'or start with hot water in the base' : 'or take it off the heat as soon as it starts to sputter');
  } else {
    if (brew.waterTemp !== undefined) {
      const temp = clamp(brew.waterTemp + (more ? 2 : -2), info.tempRange);
      if (temp !== brew.waterTemp) {
        options.push(`or brew ${more ? 'hotter' : 'cooler'} (${formatTemp(brew.waterTemp, ctx.unit)} → ${formatTemp(temp, ctx.unit)})`);
        if (!grind) draft.waterTemp = temp;
      }
    }
    if ((info.kind === 'immersion' || info.kind === 'cold' || info.kind === 'aeropress') && brew.brewTime) {
      const step = info.kind === 'cold' ? 2 * 3600 : 30;
      const time = clamp(brew.brewTime + (more ? step : -step), info.timeRange);
      if (time !== brew.brewTime) options.push(`or steep ${more ? 'longer' : 'shorter'} (${formatDuration(brew.brewTime, info.timeInHours)} → ${formatDuration(time, info.timeInHours)})`);
    }
  }
  return {
    id: more ? 'under' : 'over',
    tone: 'fix',
    title: more ? 'Pull out more: it tasted under-extracted' : 'Pull out less: it tasted over-extracted',
    why: `Your last brew tasted ${tasted}, which usually means ${more ? 'too little' : 'too much'} was extracted. Change one thing: ${options.join(', ')}.`,
    draft,
  };
}

function strengthFix(ctx: Ctx, brew: Brew, stronger: boolean): Suggestion | undefined {
  const info = methodInfo(ctx.method);
  const ratio = brewRatio(brew);
  const step = info.kind === 'espresso' ? 0.25 : 1;
  const next = clamp(round1(ratio + (stronger ? -step : step)), info.ratioRange);
  if (next === ratio) return undefined;
  const water = Math.round(brew.dose * next);
  const draft = { ...recipeOf(brew), water };
  const tags = brew.tasteNotes.filter((t) => tasteSignal(t) === (stronger ? 'weak' : 'strong')).join(' and ');
  return {
    id: stronger ? 'weak' : 'strong',
    tone: 'fix',
    title: stronger ? 'Make it stronger: less water per gram' : 'Make it lighter: more water per gram',
    why: `It tasted ${tags || (stronger ? 'thin' : 'heavy')}: that's strength more than extraction. Try ${formatRatio(next)} instead of ${formatRatio(ratio)} (${brew.dose} g of coffee to ${water} g ${info.waterLabel === 'Yield' ? 'out' : 'of water'}).`,
    draft,
  };
}

/** Where the best-rated brews cluster on one value, when that's clearly better than the rest. */
function clusterTip(ctx: Ctx, opts: {
  id: string; valueOf: (b: Brew) => number | undefined; bin: number; format: (v: number) => string;
  apply: (draft: BrewDraft, value: number, base: Brew) => void;
}): Suggestion | undefined {
  if (ctx.rated.length < 5 || !ctx.last) return undefined;
  const bins = ratingByBin(ctx.rated, opts.valueOf, opts.bin);
  if (bins.length < 2) return undefined;
  const overall = ctx.rated.reduce((s, b) => s + b.rating, 0) / ctx.rated.length;
  const best = [...bins].filter((b) => b.count >= 2).sort((a, b) => b.avg - a.avg || b.count - a.count)[0];
  if (!best || best.avg < overall + 0.4) return undefined;
  const lastValue = opts.valueOf(ctx.last);
  if (lastValue !== undefined && Math.abs(lastValue - best.value) <= opts.bin / 2) return undefined;
  const draft = recipeOf(ctx.last);
  opts.apply(draft, best.value, ctx.last);
  return {
    id: `cluster-${opts.id}`,
    tone: 'try',
    title: `Your best brews sit around ${opts.format(best.value)}`,
    why: `${best.count} brews at about ${opts.format(best.value)} averaged ${best.avg.toFixed(1)}★, against ${overall.toFixed(1)}★ overall${lastValue !== undefined ? `. Last brew: ${opts.format(lastValue)}` : ''}.`,
    draft,
  };
}

/**
 * Suggestions for the next brew of `beanId` with `method` (bean optional), most
 * pressing first, at most `limit`.
 */
export function suggestNext(data: CoffeeData, opts: { method: MethodId; beanId?: string; now: Date; limit?: number }): Suggestion[] {
  const { method, beanId, now } = opts;
  const info = methodInfo(method);
  const brews = data.brews.filter((b) => isHomeBrew(b) && b.method === method && (!beanId || b.beanId === beanId));
  const rated = brews.filter(isRated);
  const ctx: Ctx = { data, method, brews, rated, last: brews[0], unit: data.settings.tempUnit, now };
  const out: Suggestion[] = [];
  const bean = beanId ? data.beans.find((b) => b.id === beanId) : undefined;

  if (!brews.length) {
    const p = info.preset;
    return [{
      id: 'start',
      tone: 'info',
      title: `Nothing logged for ${info.label}${bean ? ` with ${bean.name}` : ''} yet`,
      why: `A good place to start: ${p.dose} g of coffee to ${p.water} g ${info.waterLabel === 'Yield' ? 'out' : 'of water'} (${formatRatio(round1(p.water / p.dose))})${p.tempC !== undefined && info.fields.includes('temp') ? ` at ${formatTemp(p.tempC, data.settings.tempUnit)}` : ''}${p.brewTime ? `, about ${formatDuration(p.brewTime, info.timeInHours)}` : ''}. Rate it after you taste it, and suggestions build from there.`,
    }];
  }

  // What the most recent tasted brew said (among the last three).
  const tasted = brews.slice(0, 3).find((b) => b.tasteNotes.length);
  if (tasted) {
    const count = (s: string) => tasted.tasteNotes.filter((t) => tasteSignal(t) === s).length;
    const under = count('under');
    const over = count('over');
    if (under > over) out.push(extractionFix(ctx, tasted, true));
    else if (over > under) out.push(extractionFix(ctx, tasted, false));
    if (count('weak') > count('strong')) { const s = strengthFix(ctx, tasted, true); if (s) out.push(s); }
    else if (count('strong') > count('weak')) { const s = strengthFix(ctx, tasted, false); if (s) out.push(s); }
  }

  if (rated.length < MIN_RATED) {
    out.push({
      id: 'more-data',
      tone: 'info',
      title: 'Not enough to spot patterns yet',
      why: `${rated.length ? `Only ${rated.length} rated brew${rated.length === 1 ? '' : 's'}` : 'No rated brews'} of this so far. Rate ${MIN_RATED - rated.length} more after tasting and the log starts comparing them.`,
    });
  } else {
    const last3 = rated.slice(0, 3);
    if (last3.length === 3 && last3.every((b) => b.rating >= 4.5)) {
      out.push({ id: 'dialed', tone: 'good', title: 'Dialed in', why: 'Your last three were all 4.5★ or better. Keep this recipe, and change one thing at a time if you want to explore.' });
    }
    const best = bestBrew(brews);
    const newest = brews[0];
    if (best && best.rating >= 3.5 && best.id !== newest.id && (newest.rating ?? 0) < best.rating) {
      const bits = [`${best.dose} g : ${best.water} g (${formatRatio(brewRatio(best))})`, best.grindSetting, best.waterTemp !== undefined ? formatTemp(best.waterTemp, ctx.unit) : '', best.brewTime ? formatDuration(best.brewTime, info.timeInHours) : ''].filter(Boolean);
      out.push({
        id: 'best',
        tone: 'try',
        title: `Go back to your best: ${best.rating}★`,
        why: `Your best ${info.label}${bean ? ` with ${bean.name}` : ''} was on ${new Date(best.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: ${bits.join(', ')}. Brew it again to check it wasn't a fluke.`,
        draft: recipeOf(best),
      });
    }
    const ratioBin = info.kind === 'espresso' ? 0.25 : 0.5;
    const tips = [
      clusterTip(ctx, { id: 'ratio', valueOf: brewRatio, bin: ratioBin, format: formatRatio, apply: (d, v, base) => { d.water = Math.round(base.dose * v); } }),
      clusterTip(ctx, {
        id: 'grind', valueOf: (b) => grindNumber(b.grindSetting), bin: grindStep(grindNumber(ctx.last?.grindSetting) ?? 10),
        format: (v) => `grind ${v}`, apply: (d, v, base) => { if (base.grindSetting) d.grindSetting = shiftGrind(base.grindSetting, v - (grindNumber(base.grindSetting) ?? v)); },
      }),
      info.fields.includes('temp') ? clusterTip(ctx, { id: 'temp', valueOf: (b) => b.waterTemp, bin: 1, format: (v) => formatTemp(v, ctx.unit), apply: (d, v) => { d.waterTemp = v; } }) : undefined,
    ];
    for (const tip of tips) if (tip) out.push(tip);
  }

  // Freshness.
  if (bean?.roastDate) {
    const days = daysOffRoast({ at: now.toISOString() }, bean);
    const rest = info.kind === 'espresso' ? 7 : 4;
    if (days !== undefined && days < rest) {
      out.push({
        id: 'fresh', tone: 'info', title: 'Very fresh beans',
        why: `Roasted ${days} day${days === 1 ? '' : 's'} ago, so still giving off a lot of gas, which pushes water away from the grounds. ${info.kind === 'espresso' ? 'Most espresso beans taste better after a week or so of rest.' : 'A longer bloom (45 s or more) helps; they usually settle after about a week.'}`,
      });
    } else if (days !== undefined && days > 45) {
      out.push({
        id: 'stale', tone: 'info', title: `${days} days off roast`,
        why: 'Flavour fades after a month or so. Grinding a touch finer or brewing a little hotter pulls more from older beans.',
      });
    }
  }

  const last = brews[0];
  // Bloom.
  if (info.kind === 'pourover' && last && (!last.bloomWater || last.bloomWater < last.dose * 1.8)) {
    const bloomWater = Math.round(last.dose * 2.5);
    out.push({
      id: 'bloom', tone: 'try', title: 'Bloom with more water',
      why: `Wetting the grounds with 2–3× their weight (about ${bloomWater} g for ${last.dose} g) and waiting 30–45 s lets the gas out so the rest of the water extracts evenly.`,
      draft: { ...recipeOf(last), bloomWater, bloomTime: Math.max(30, last.bloomTime ?? 0) },
    });
  }

  // Outside the usual ranges (said once, only when nothing above already covers it).
  if (last && !out.some((s) => s.tone === 'fix')) {
    const ratio = brewRatio(last);
    const [rLo, rHi] = info.ratioRange;
    if (ratio < rLo || ratio > rHi) {
      out.push({ id: 'ratio-range', tone: 'info', title: `${formatRatio(ratio)} is unusual for ${info.label}`, why: `Most ${info.label} recipes sit between ${formatRatio(rLo)} and ${formatRatio(rHi)}. Fine if you like it; if it tastes ${ratio < rLo ? 'heavy, add water' : 'thin, use more coffee'}.` });
    }
    const [tLo, tHi] = info.timeRange;
    if (last.brewTime && (last.brewTime < tLo || last.brewTime > tHi)) {
      const long = last.brewTime > tHi;
      out.push({ id: 'time-range', tone: 'info', title: `${formatDuration(last.brewTime, info.timeInHours)} is ${long ? 'long' : 'short'} for ${info.label}`, why: `Usually ${formatDuration(tLo, info.timeInHours)}–${formatDuration(tHi, info.timeInHours)}. If it tastes ${long ? 'bitter, grind coarser' : 'sour, grind finer'}${info.kind === 'pourover' ? ' (grind size sets how fast the water drains)' : ''}.` });
    }
  }

  const order = { fix: 0, try: 1, good: 2, info: 3 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, opts.limit ?? 6);
}
