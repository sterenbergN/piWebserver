import { lazyModule } from '../lazy-module';

export type ChartParts = typeof import('./recharts');

/** The chart library, loaded once, when the first chart is shown. */
export const charts = lazyModule<ChartParts>(() => import('./recharts'));

/** For pages used with no signal: fetches the library a little later, so the service worker has it. */
export function keepChartsForOffline(delayMs = 8000) {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return () => {};
  const timer = setTimeout(() => void charts.load(), delayMs);
  return () => clearTimeout(timer);
}
