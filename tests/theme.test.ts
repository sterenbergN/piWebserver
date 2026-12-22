import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { THEME_SCRIPT } from '../lib/theme';

class El {
  attrs = new Map<string, string>();
  constructor(attrs: Record<string, string> = {}) { for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
}

/** Run the head script as a browser would, with a device theme and a saved choice. */
function page({ saved = null as string | null, device = 'dark', blocked = false } = {}) {
  const html = new El();
  const head = {};
  const metas: El[] = [];
  const watchers: { target: unknown; run: () => void }[] = [];
  const query = { matches: device === 'light', change: () => {}, addEventListener(_: string, fn: () => void) { this.change = fn; } };
  const matchMedia = () => query;
  vm.runInNewContext(THEME_SCRIPT, {
    document: { documentElement: html, head, querySelectorAll: () => metas },
    window: { matchMedia },
    matchMedia,
    localStorage: { getItem: () => { if (blocked) throw new Error('blocked'); return saved; } },
    MutationObserver: class { constructor(private run: () => void) {} observe(target: unknown) { watchers.push({ target, run: this.run }); } },
  });
  return {
    shown: () => html.getAttribute('data-theme'),
    device: (theme: string) => { query.matches = theme === 'light'; query.change(); },
    choose: (theme: string) => { html.setAttribute('data-theme', theme); for (const w of watchers) if (w.target === html) w.run(); },
    arrive: (...next: El[]) => { metas.splice(0, metas.length, ...next); for (const w of watchers) if (w.target === head) w.run(); },
    /** The bar colours in force. */
    bar: () => metas.filter((m) => m.getAttribute('media') !== 'not all').map((m) => m.getAttribute('content')),
  };
}
const pair = () => [new El({ content: 'dark-bar', media: '(prefers-color-scheme: dark)' }), new El({ content: 'light-bar', media: '(prefers-color-scheme: light)' })];

test('with nothing saved the page follows the device, and keeps following it', () => {
  const p = page({ device: 'light' });
  assert.equal(p.shown(), 'light');
  p.device('dark');
  assert.equal(p.shown(), 'dark');
  assert.equal(page({ device: 'dark' }).shown(), 'dark');
  assert.equal(page({ device: 'light', blocked: true }).shown(), 'light', 'storage turned off');
  assert.equal(page({ device: 'light', saved: 'blue' }).shown(), 'light', 'a value that means nothing');
});

test('a saved choice wins, and the device changing doesn’t undo it', () => {
  const p = page({ device: 'light', saved: 'dark' });
  assert.equal(p.shown(), 'dark');
  p.device('dark');
  p.device('light');
  assert.equal(p.shown(), 'dark');
});

test('the browser’s bar takes the colour of the theme shown, not the device’s', () => {
  const p = page({ device: 'light', saved: 'dark' });
  p.arrive(...pair());
  assert.deepEqual(p.bar(), ['dark-bar']);
  p.choose('light');
  assert.deepEqual(p.bar(), ['light-bar']);
  // The next page brings its own.
  p.arrive(...pair());
  assert.deepEqual(p.bar(), ['light-bar']);
  // One colour for both, as on party screens and in the reader.
  p.arrive(new El({ content: 'always' }));
  assert.deepEqual(p.bar(), ['always']);
});
