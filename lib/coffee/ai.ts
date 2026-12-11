// The AI brew coach: a prompt built from the person's recent brews of one bean
// and method, their gear and what the log already sees, asking for concrete
// changes for the next brew; and a reader for the reply. The reply is asked for
// as a small JSON object, but a plain-text answer is still shown as it is.

import {
  brewRatio, daysOffRoast, extractionYield, formatDuration, formatRatio, formatTemp, methodInfo,
  parseDuration, recipeOf, type Brew, type BrewDraft, type CoffeeData, type MethodId,
  roastText,
} from './model';
import { averageBy, bestBrew, isRated } from './stats';
import type { Suggestion } from './suggest';

/** How many brews the prompt carries. */
export const COACH_BREWS = 18;

function brewLine(data: CoffeeData, b: Brew, unit: 'C' | 'F'): string {
  const info = methodInfo(b.method);
  const bean = data.beans.find((x) => x.id === b.beanId);
  const grinder = data.equipment.find((e) => e.id === b.grinderId);
  const water = data.equipment.find((e) => e.id === b.waterId);
  const days = daysOffRoast(b, bean);
  const ey = extractionYield(b);
  const parts = [
    new Date(b.at).toISOString().slice(0, 10),
    b.cafe ? `bought at ${b.place || 'a café'}, recipe unknown` : `${b.dose} g in, ${b.water} g ${info.waterLabel === 'Yield' ? 'out' : 'water'} (${formatRatio(brewRatio(b))})`,
    b.grindSetting ? `grind ${b.grindSetting}${grinder ? ` on ${grinder.name}` : ''}` : '',
    b.waterTemp !== undefined ? formatTemp(b.waterTemp, unit) : '',
    b.bloomWater || b.bloomTime ? `bloom ${b.bloomWater ? `${b.bloomWater} g` : ''}${b.bloomTime ? ` for ${b.bloomTime} s` : ''}`.replace('bloom  for', 'bloom for') : '',
    b.pourLog?.length ? `pours ${b.pourLog.map((p) => `${p.start !== undefined ? `${formatDuration(p.start)}–` : 'ended '}${formatDuration(p.t)}${p.g ? `→${p.g} g` : ''}`).join(', ')}` : b.pours ? `${b.pours} pours` : '',
    b.rinsed ? 'filter rinsed' : '',
    b.setting ? `machine setting ${b.setting}` : '',
    water ? `water: ${water.name}` : '',
    b.brewTime ? `${info.timeLabel.toLowerCase()} ${formatDuration(b.brewTime, info.timeInHours)}` : '',
    b.drawdown ? `drawdown ${formatDuration(b.drawdown)}` : '',
    b.pressure ? `${b.pressure} bar` : '',
    b.tds ? `TDS ${b.tds}%${ey ? ` (EY ~${ey}%)` : ''}` : '',
    days !== undefined ? `${days} day${days === 1 ? '' : 's'} off roast` : '',
    isRated(b) ? `rated ${b.rating}/5` : 'not rated',
    b.tasteNotes.length ? `tasted: ${b.tasteNotes.join(', ')}` : '',
    b.notes ? `notes: "${b.notes.replace(/\s+/g, ' ').slice(0, 160)}"` : '',
  ];
  return `- ${parts.filter(Boolean).join('; ')}`;
}

/** The coach prompt for the next brew of `beanId` (optional) with `method`. */
export function buildCoachPrompt(data: CoffeeData, opts: { method: MethodId; beanId?: string; suggestions?: Suggestion[]; question?: string }): string {
  const { method, beanId } = opts;
  const unit = data.settings.tempUnit;
  const info = methodInfo(method);
  const bean = beanId ? data.beans.find((b) => b.id === beanId) : undefined;
  const brews = data.brews.filter((b) => b.method === method && (!beanId || b.beanId === beanId)).slice(0, COACH_BREWS);
  const gear = data.equipment.filter((e) => !e.retired);
  const rated = brews.filter(isRated);
  const best = bestBrew(brews);
  const byGrind = averageBy(rated, (b) => b.grindSetting).filter((a) => a.rated >= 2).slice(0, 6);

  const lines: string[] = [
    `You are an experienced specialty-coffee barista coaching a home brewer. Help them make their next ${info.label} better.`,
    '',
    `## Method: ${info.label}`,
    `"${info.waterLabel}" is ${info.waterLabel === 'Yield' ? 'the weight of the drink out' : 'the water poured in'}; temperatures are in °${unit}.`,
  ];
  if (bean) {
    const bits = [bean.roaster && `roaster ${bean.roaster}`, bean.origin && `origin ${bean.origin}`, bean.process && `${bean.process} process`, roastText(bean) && `${roastText(bean)} roast`, bean.roastDate && `roasted ${bean.roastDate}`, bean.bestBy && `best by ${bean.bestBy}`].filter(Boolean);
    lines.push('', `## Beans: ${bean.name}`, bits.length ? bits.join(', ') : '(no details)');
    if (bean.tastingNotes?.length) lines.push(`The bag's tasting notes: ${bean.tastingNotes.join(', ')}`);
    if (bean.notes) lines.push(`Bag notes: ${bean.notes.replace(/\s+/g, ' ').slice(0, 300)}`);
  } else lines.push('', '## Beans: all beans brewed this way');
  if (gear.length) {
    lines.push('', '## Their equipment');
    for (const e of gear) lines.push(`- ${e.kind}: ${e.name}${e.kind === 'grinder' ? ` (${e.higherIsFiner ? 'higher numbers are finer' : 'lower numbers are finer'})` : ''}${e.method ? ` (${methodInfo(e.method).label})` : ''}`);
  }
  lines.push('', `## Recent brews, newest first (${brews.length})`);
  if (brews.length) for (const b of brews) lines.push(brewLine(data, b, unit));
  else lines.push('(none yet: suggest a starting recipe)');
  if (rated.length) {
    const avg = rated.reduce((s, b) => s + b.rating, 0) / rated.length;
    lines.push('', '## What the log sees', `Average rating ${avg.toFixed(1)}/5 over ${rated.length} rated brews.`);
    if (best) lines.push(`Best: ${best.rating}/5 on ${best.at.slice(0, 10)} (${formatRatio(brewRatio(best))}${best.grindSetting ? `, grind ${best.grindSetting}` : ''}${best.waterTemp !== undefined ? `, ${formatTemp(best.waterTemp, unit)}` : ''}).`);
    if (byGrind.length > 1) lines.push(`By grind: ${byGrind.map((g) => `${g.label} → ${g.avg}/5 (${g.rated})`).join('; ')}.`);
  }
  if (opts.suggestions?.length) {
    lines.push('', '## The log’s own rule-of-thumb suggestions (agree or disagree)');
    for (const s of opts.suggestions) lines.push(`- ${s.title}: ${s.why}`);
  }
  if (opts.question?.trim()) lines.push('', '## Their question', opts.question.trim().slice(0, 1000));
  lines.push(
    '',
    '## What to send back',
    'Look for patterns between the settings, the ratings and the taste notes. Recommend one or two concrete changes for the next brew (change one variable at a time where you can), and a full recipe to try. Keep numbers realistic for this method and their grinder.',
    'Reply with only a JSON object, no other text:',
    '{',
    '  "summary": "one or two sentences on what the brews show",',
    '  "suggestions": [ { "change": "the change, with numbers", "why": "the reason, from their data or brewing principles" } ],',
    `  "nextRecipe": { "dose": 15, "water": 250, "grind": "in their grinder's terms", "temp": ${unit === 'F' ? 201 : 94}, "time": "3:00"${info.fields.includes('bloom') ? ', "bloomWater": 40, "bloomTime": 45' : ''}${info.fields.includes('pours') ? ', "pours": 3' : ''}, "notes": "how to brew it" }`,
    '}',
    `"water" is ${info.waterLabel === 'Yield' ? 'the yield (drink out) in grams' : 'grams of water'}; "temp" is °${unit}; "time" is ${info.timeInHours ? 'hours' : 'm:ss'}.`,
  );
  return lines.join('\n');
}

export type CoachAdvice = {
  summary?: string;
  suggestions: { change: string; why?: string }[];
  /** A recipe to brew next, ready for the brew form. */
  next?: Partial<BrewDraft>;
  nextNotes?: string;
  /** The reply wasn't JSON: shown as it came. */
  text?: string;
};

export class CoachReplyError extends Error {}

const str = (v: unknown, max = 600) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number.parseFloat(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** The first {...} that parses, from a reply that may wrap it in a code fence or prose. */
function findJson(reply: string): unknown {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], reply];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.indexOf('{');
    const end = c.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    const body = c.slice(start, end + 1);
    for (const attempt of [body, body.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')]) {
      try { return JSON.parse(attempt); } catch { /* next */ }
    }
  }
  return undefined;
}

/**
 * Read a coach reply. JSON (in a fence or not, trailing commas forgiven) gives
 * structured advice and a recipe; anything else readable comes back as text.
 * Throws CoachReplyError when there's nothing to show.
 */
export function parseCoachReply(reply: string, opts: { method: MethodId; unit: 'C' | 'F'; base?: Brew }): CoachAdvice {
  const trimmed = reply.trim();
  if (!trimmed) throw new CoachReplyError('Paste the AI’s reply first.');
  const json = findJson(trimmed);
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    if (trimmed.length < 20) throw new CoachReplyError('That reply is too short to be advice. Paste the whole reply.');
    return { suggestions: [], text: trimmed.slice(0, 6000) };
  }
  const raw = json as Record<string, unknown>;
  const suggestions = (Array.isArray(raw.suggestions) ? raw.suggestions : [])
    .map((s) => (typeof s === 'string' ? { change: s.trim().slice(0, 400) } : s && typeof s === 'object' ? { change: str((s as Record<string, unknown>).change, 400), why: str((s as Record<string, unknown>).why) || undefined } : null))
    .filter((s): s is { change: string; why?: string } => !!s && !!s.change)
    .slice(0, 6);
  const summary = str(raw.summary, 800) || undefined;
  const info = methodInfo(opts.method);
  let next: Partial<BrewDraft> | undefined;
  let nextNotes: string | undefined;
  const r = raw.nextRecipe && typeof raw.nextRecipe === 'object' ? (raw.nextRecipe as Record<string, unknown>) : undefined;
  if (r) {
    const draft: Partial<BrewDraft> = opts.base ? recipeOf(opts.base) : { method: opts.method };
    draft.method = opts.method;
    const dose = num(r.dose);
    const water = num(r.water ?? r.yield);
    if (dose && dose > 0 && dose <= 2000) draft.dose = Math.round(dose * 10) / 10;
    if (water && water > 0 && water <= 20_000) draft.water = Math.round(water);
    const grind = str(r.grind ?? r.grindSetting, 30);
    if (grind) draft.grindSetting = grind;
    const temp = num(r.temp ?? r.waterTemp);
    if (temp !== undefined && info.fields.includes('temp')) {
      const c = opts.unit === 'F' ? Math.round((((temp - 32) * 5) / 9) * 2) / 2 : temp;
      if (c >= 0 && c <= 100) draft.waterTemp = c;
    }
    const time = typeof r.time === 'number' ? (info.timeInHours ? r.time * 3600 : r.time) : parseDuration(str(r.time ?? r.brewTime, 20), info.timeInHours);
    if (time && time > 0) draft.brewTime = Math.round(time);
    if (info.fields.includes('bloom')) {
      const bw = num(r.bloomWater);
      const bt = num(r.bloomTime);
      if (bw && bw > 0) draft.bloomWater = Math.round(bw);
      if (bt && bt > 0) draft.bloomTime = Math.round(bt);
    }
    const pours = num(r.pours);
    if (pours && info.fields.includes('pours')) draft.pours = Math.min(20, Math.max(1, Math.round(pours)));
    if (draft.dose && draft.water) next = draft;
    nextNotes = str(r.notes, 600) || undefined;
  }
  if (!summary && !suggestions.length && !next) throw new CoachReplyError('That reply has no advice in it. Paste the whole reply, or ask again.');
  return { summary, suggestions, next, nextNotes };
}
