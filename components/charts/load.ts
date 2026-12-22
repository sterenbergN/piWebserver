// Loads the chart library once, on demand. A plain import() rather than next/dynamic: a chart
// that can't load (no signal, or a new release went in) then says so in its own space, where
// next/dynamic would throw and take the whole page with it.

export type ChartParts = typeof import('./recharts');

let parts: ChartParts | null = null;
let loading: Promise<ChartParts> | null = null;
const listeners = new Set<() => void>();

export function loadCharts(): Promise<ChartParts> {
  loading ??= import('./recharts').then(
    (loaded) => {
      parts = loaded;
      for (const tell of listeners) tell();
      return loaded;
    },
    (error) => {
      loading = null; // The next chart shown, or "Try again", asks again.
      throw error;
    },
  );
  return loading;
}

export const chartParts = () => parts;
export function onChartsLoaded(tell: () => void) {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}

/** For pages used with no signal: fetches the library a little later, so the service worker has it. */
export function keepChartsForOffline(delayMs = 8000) {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return () => {};
  const timer = setTimeout(() => void loadCharts().catch(() => {}), delayMs);
  return () => clearTimeout(timer);
}
