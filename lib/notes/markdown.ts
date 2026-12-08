// Markdown text boxes in Notes: typed notes that show formatted on the paper. The box keeps the
// Markdown as typed (that's what the editor shows); these turn it into lines laid out for the
// screen and for an exported PDF, measured by whoever draws them, so both break the same way.
// One source line is one block: enough for notes (headings, lists, tasks, quotes, code), and a
// stray character can never swallow the rest of the box.

export type MdStyle = { bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: boolean };
export type MdSpan = MdStyle & { text: string };
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type MdBlock =
  | { kind: 'heading'; level: HeadingLevel; spans: MdSpan[] }
  | { kind: 'para'; spans: MdSpan[] }
  | { kind: 'item'; marker: string; indent: number; task?: { done: boolean }; spans: MdSpan[] }
  | { kind: 'quote'; spans: MdSpan[] }
  | { kind: 'code'; text: string }
  | { kind: 'rule' };

const INLINE = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1|(~~)(?=\S)(.+?)(?<=\S)~~|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\*)|(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])/;

// A backslash before punctuation shows that character as typed (\# is #, \* is *), as in
// CommonMark. Escaped characters are held as private-use stand-ins while the line is read, so
// no rule can see them, then let go: as the character alone, or with its backslash inside code.
const ESCAPED = /\\([!-/:-@[-`{-~])/g;
const HELD = 0xe000;
const hold = (line: string) => line.replace(ESCAPED, (_, char: string) => String.fromCharCode(HELD + char.charCodeAt(0)));
const release = (text: string, keepSlash: boolean) =>
  text.replace(/[\ue000-\ue07f]/g, (held) => (keepSlash ? '\\' : '') + String.fromCharCode(held.charCodeAt(0) - HELD));

/** Bold, italic, struck-out, `code` and [links](…) in one line. Anything unmatched stays as typed. */
export function parseInline(line: string, outer: MdStyle = {}): MdSpan[] {
  return spansOf(hold(line), outer).map((span) => ({ ...span, text: release(span.text, !!span.code) }));
}

function spansOf(line: string, outer: MdStyle): MdSpan[] {
  const spans: MdSpan[] = [];
  let rest = line;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { spans.push({ ...outer, text: rest }); break; }
    if (m.index) spans.push({ ...outer, text: rest.slice(0, m.index) });
    if (m[1]) spans.push(...spansOf(m[2], { ...outer, bold: true }));
    else if (m[3]) spans.push(...spansOf(m[4], { ...outer, strike: true }));
    else if (m[5] !== undefined) spans.push({ ...outer, code: true, text: m[5] });
    else if (m[6]) spans.push(...spansOf(m[6], { ...outer, link: true }));
    else spans.push(...spansOf(m[8] ?? m[9], { ...outer, italic: true }));
    rest = rest.slice(m.index + m[0].length);
  }
  return spans.filter((span) => span.text);
}

export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) { blocks.push({ kind: 'code', text: line }); continue; }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      blocks.push({ kind: 'heading', level: m[1].length as HeadingLevel, spans: parseInline(m[2]) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: 'rule' });
    } else if ((m = /^(\s*)([-*+]|\d{1,3}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line))) {
      const indent = Math.min(4, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
      const task = m[3] !== undefined ? { done: m[3] !== ' ' } : undefined;
      const marker = /\d/.test(m[2]) ? m[2].replace(')', '.') : '•';
      blocks.push({ kind: 'item', marker, indent, ...(task ? { task } : {}), spans: parseInline(m[4], task?.done ? { strike: true } : {}) });
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      blocks.push({ kind: 'quote', spans: parseInline(m[1]) });
    } else {
      blocks.push({ kind: 'para', spans: parseInline(line) });
    }
  }
  return blocks;
}

// ── Layout ────────────────────────────────────────────────────────────────────

/** How a run of text is set: the box's own font, or monospace for code. */
export type RunFont = { size: number; bold: boolean; italic: boolean; mono: boolean };
export type MdRun = { x: number; text: string; font: RunFont; strike?: boolean; link?: boolean; code?: boolean };
export type MdDeco =
  | { kind: 'marker'; x: number; text: string; font: RunFont }
  | { kind: 'task'; x: number; size: number; done: boolean }
  | { kind: 'quote'; x: number }
  | { kind: 'code' }
  | { kind: 'rule' };
/** One line on the paper: where it starts below the box's top, its height, and the size its baseline is set for. */
export type MdLine = { top: number; height: number; size: number; runs: MdRun[]; deco?: MdDeco };
export type MdLayout = { lines: MdLine[]; height: number; width: number };

export type Measure = (text: string, font: RunFont) => number;

/** Each level a step smaller; #### is the text's own size, and ##### and ###### go a little under it, still bold. */
const HEADING_SCALE = { 1: 1.6, 2: 1.3, 3: 1.12, 4: 1, 5: 0.92, 6: 0.85 } as const;

export function layoutMarkdown(
  text: string,
  base: { w: number; size: number; bold?: boolean; italic?: boolean },
  measure: Measure,
  lineHeight: number,
): MdLayout {
  const lines: MdLine[] = [];
  let top = 0;
  let width = 0;
  const fontOf = (size: number, style: MdStyle, heading = false): RunFont => ({
    size,
    bold: Boolean(base.bold || style.bold || heading),
    italic: Boolean(base.italic || style.italic),
    mono: Boolean(style.code),
  });

  // Words laid left to right from `left`, onto as many lines as they need.
  const flow = (spans: MdSpan[], size: number, left: number, opts: { heading?: boolean; first?: MdDeco; every?: MdDeco; gapAfter?: number } = {}) => {
    const height = size * lineHeight;
    let runs: MdRun[] = [];
    let x = left;
    let deco = opts.first ?? opts.every;
    const close = () => {
      const end = runs.reduce((most, run) => Math.max(most, run.x + measure(run.text.trimEnd(), run.font)), left);
      width = Math.max(width, end);
      lines.push({ top, height, size, runs: tidy(runs), ...(deco ? { deco } : {}) });
      top += height;
      runs = [];
      x = left;
      deco = opts.every;
    };
    for (const span of spans) {
      const font = fontOf(size, span, opts.heading);
      const style = { ...(span.strike ? { strike: true } : {}), ...(span.link ? { link: true } : {}), ...(span.code ? { code: true } : {}) };
      for (let word of span.text.split(/(?<=\s)/)) {
        if (x > left && x + measure(word.trimEnd(), font) > base.w) {
          close();
          word = word.trimStart();
          if (!word) continue;
        }
        // One word wider than the line breaks wherever it has to.
        while (measure(word.trimEnd(), font) > base.w - left && word.length > 1) {
          let fit = word.length - 1;
          while (fit > 1 && measure(word.slice(0, fit), font) > base.w - x) fit -= 1;
          runs.push({ x, text: word.slice(0, fit), font, ...style });
          close();
          word = word.slice(fit);
        }
        runs.push({ x, text: word, font, ...style });
        x += measure(word, font);
      }
    }
    close();
    top += opts.gapAfter ?? 0;
  };

  for (const block of parseMarkdown(text)) {
    const size = base.size;
    if (block.kind === 'heading') {
      flow(block.spans, Math.round(size * HEADING_SCALE[block.level] * 10) / 10, 0, { heading: true, gapAfter: size * 0.2 });
    } else if (block.kind === 'item') {
      const indent = block.indent * size * 1.2;
      const font = fontOf(size, {});
      if (block.task) {
        const box = size * 0.72;
        flow(block.spans, size, indent + box + size * 0.45, { first: { kind: 'task', x: indent + size * 0.1, size: box, done: block.task.done } });
      } else {
        const markerW = Math.max(measure(block.marker, font), size * 0.5);
        flow(block.spans, size, indent + markerW + size * 0.45, { first: { kind: 'marker', x: indent + (block.marker === '•' ? size * 0.15 : 0), text: block.marker, font } });
      }
    } else if (block.kind === 'quote') {
      flow(block.spans, size, size * 0.9, { every: { kind: 'quote', x: size * 0.2 } });
    } else if (block.kind === 'code') {
      flow(block.text ? [{ text: block.text, code: true }] : [], size * 0.92, size * 0.4, { every: { kind: 'code' } });
    } else if (block.kind === 'rule') {
      lines.push({ top, height: size * lineHeight, size, runs: [], deco: { kind: 'rule' } });
      top += size * lineHeight;
    } else {
      flow(block.spans, size, 0);
    }
  }
  if (!lines.length) lines.push({ top: 0, height: base.size * lineHeight, size: base.size, runs: [] });
  return { lines, height: top, width: Math.min(base.w, Math.max(1, width)) };
}

/** Next-door words in the same style drawn as one piece, and no empty pieces. */
function tidy(runs: MdRun[]): MdRun[] {
  const out: MdRun[] = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    const same = last && last.font.size === run.font.size && last.font.bold === run.font.bold && last.font.italic === run.font.italic
      && last.font.mono === run.font.mono && !!last.strike === !!run.strike && !!last.link === !!run.link && !!last.code === !!run.code;
    if (same) last.text += run.text;
    else if (run.text) out.push({ ...run });
  }
  return out.filter((run) => run.text.trim() || run.code);
}
