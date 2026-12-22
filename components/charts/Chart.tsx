'use client';

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { chartParts, loadCharts, onChartsLoaded, type ChartParts } from './load';

/**
 * A recharts chart whose library loads when the chart is first shown. It fills its box and takes
 * the same room while loading, so nothing jumps. The chart is drawn by a function that is handed
 * the recharts parts it needs:
 *
 *   <Chart height={180}>{({ BarChart, Bar }) => <BarChart data={weeks}><Bar dataKey="n" /></BarChart>}</Chart>
 */
export function Chart({ height = '100%', children }: { height?: number | '100%'; children: (parts: ChartParts) => ReactElement }) {
  const parts = useSyncExternalStore(onChartsLoaded, chartParts, () => null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    loadCharts().catch(() => setFailed(true));
  }, []);
  useEffect(() => { loadCharts().catch(() => setFailed(true)); }, []);

  if (parts) return <parts.ResponsiveContainer width="100%" height={height}>{children(parts)}</parts.ResponsiveContainer>;
  return (
    <div style={{ width: '100%', minWidth: 0, height, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      {failed && (
        <span role="status" style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          The chart didn’t load.{' '}
          <button type="button" onClick={load} style={{ minHeight: 40, padding: '0 0.5rem', background: 'none', border: 0, color: 'var(--accent)', font: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>Try again</button>
        </span>
      )}
    </div>
  );
}
