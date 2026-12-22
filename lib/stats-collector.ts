import { execFile } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { promisify } from 'util';
import { readJson, writeJsonAtomic } from './json-store';
import { saveOnExit, writeJsonSync } from './on-exit';
import { cpuUseBetween, readCpuSample, type CpuSample } from './system-stats';

// The Pi's temperature, memory and CPU use once a minute, for the averages on /stats. The last
// 24 hours stay in memory. The file is only for carrying them over a restart, so it's written
// every ten minutes and on the way out: once a minute was 1,440 rewrites a day of the SD card.

export type StatPoint = { timestamp: string; temp: number | null; ramUsed: number | null; cpuLoad: number | null };
/** What one reading found. Anything that couldn't be read is null, never a made-up number. */
export type StatReading = Omit<StatPoint, 'timestamp'>;

export const MAX_POINTS = 24 * 60;
export const SAVE_EVERY_MS = 10 * 60_000;
const READ_EVERY_MS = 60_000;

/** /sys/class/thermal gives thousandths of a degree ("48312"). */
export function parseThermalZone(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? Math.round(value / 100) / 10 : null;
}

/** `vcgencmd measure_temp` says "temp=48.3'C". */
export function parseVcgencmd(text: string): number | null {
  const m = /temp=([\d.]+)/.exec(text);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** Memory in use in GB, counted like /api/stats and `free`: everything that isn't available. */
export function parseMemUsed(meminfo: string): number | null {
  const kb = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1] ?? NaN);
  const used = kb('MemTotal') - kb('MemAvailable');
  return Number.isFinite(used) && used >= 0 ? Math.round((used / 1024 ** 2) * 100) / 100 : null;
}

export type CollectorParts = {
  read: () => Promise<StatReading>;
  load: () => Promise<unknown>;
  save: (points: StatPoint[]) => Promise<void>;
  now?: () => number;
};

/** The collector without the Pi: takes a reading per `tick`, keeps a day's worth, saves now and then. */
export function createCollector({ read, load, save, now = Date.now }: CollectorParts) {
  let points: StatPoint[] = [];
  let unsaved = false;
  let lastSave = now();
  const loaded = load().then((saved) => {
    if (Array.isArray(saved)) points = [...saved.filter((p) => typeof p?.timestamp === 'string'), ...points].slice(-MAX_POINTS);
  }).catch((error) => { console.error('Loading the stats history failed', error); });

  return {
    loaded,
    history: () => points,
    /** The points, if any of them aren't in the file yet. */
    unsaved: () => (unsaved ? points : null),
    async tick() {
      const reading = await read();
      await loaded;
      points.push({ timestamp: new Date(now()).toISOString(), ...reading });
      if (points.length > MAX_POINTS) points.splice(0, points.length - MAX_POINTS);
      unsaved = true;
      if (now() - lastSave < SAVE_EVERY_MS) return;
      lastSave = now();
      await save(points);
      unsaved = false;
    },
  };
}
export type Collector = ReturnType<typeof createCollector>;

const HISTORY_FILE = path.join(process.cwd(), '.data', 'stats-history.json');
/** It used to live in public/, which served it to anyone and kept dirtying the repo. */
const LEGACY_FILE = path.join(process.cwd(), 'public', 'stats-history.json');

const loadSaved = async () => (await readJson<unknown>(HISTORY_FILE, null)) ?? readJson<unknown>(LEGACY_FILE, []);

/** Reads the Pi straight from /proc and /sys: no shell to start every minute. */
function createReader() {
  // This collector's own CPU baseline, apart from the one /api/stats keeps for its 10-second polls.
  let before: CpuSample | null = null;
  let tryVcgencmd = true;

  const temperature = async () => {
    const zone = await fs.readFile('/sys/class/thermal/thermal_zone0/temp', 'utf8').then(parseThermalZone).catch(() => null);
    if (zone !== null || !tryVcgencmd) return zone;
    const said = await promisify(execFile)('vcgencmd', ['measure_temp'], { timeout: 5000 }).then((r) => r.stdout).catch(() => '');
    if (!said) tryVcgencmd = false; // Not there (the dev PC): don't look again every minute.
    return parseVcgencmd(said);
  };
  const cpu = async () => {
    if (!before) {
      before = await readCpuSample();
      await new Promise((r) => setTimeout(r, 1000));
    }
    const now = await readCpuSample();
    const use = cpuUseBetween(before, now);
    before = now;
    return use ? Math.round(use.percent * 10) / 10 : null;
  };

  return async (): Promise<StatReading> => {
    const [temp, ramUsed, cpuLoad] = await Promise.all([
      temperature(),
      fs.readFile('/proc/meminfo', 'utf8').then(parseMemUsed).catch(() => null),
      cpu().catch(() => null),
    ]);
    return { temp, ramUsed, cpuLoad };
  };
}

// On globalThis: the server's startup code and the API route are bundled apart and would each have
// their own copy of a module variable. It also keeps dev reloads from starting a second one.
const running = globalThis as { _statsCollector?: Collector };

export function startStatsCollector() {
  if (running._statsCollector) return;
  console.log('Starting background stats collector...');
  const collector = createCollector({ read: createReader(), load: loadSaved, save: (points) => writeJsonAtomic(HISTORY_FILE, points) });
  running._statsCollector = collector;
  saveOnExit('the stats history', () => {
    const points = collector.unsaved();
    if (points) writeJsonSync(HISTORY_FILE, points);
  });
  const tick = () => void collector.tick().catch((error) => console.error('Stats collector failed', error));
  tick();
  setInterval(tick, READ_EVERY_MS).unref();
}

/** The last 24 hours, up to the latest reading. From the file when no collector runs in this process. */
export async function statsHistory(): Promise<StatPoint[]> {
  const collector = running._statsCollector;
  if (!collector) return (await loadSaved()) as StatPoint[];
  await collector.loaded;
  return collector.history();
}
