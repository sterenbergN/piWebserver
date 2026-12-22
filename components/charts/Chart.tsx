'use client';

import type { ReactElement } from 'react';
import { useLazyModule } from '../lazy-module';
import { charts, type ChartParts } from './load';

/**
 * A recharts chart whose library loads when the chart is first shown. It fills its box and takes
 * the same room while loading, so nothing jumps. The chart is drawn by a function that is handed
 * the recharts parts it needs:
 *
 *   <Chart height={180}>{({ BarChart, Bar }) => <BarChart data={weeks}><Bar dataKey="n" /></BarChart>}</Chart>
 */
export function Chart({ height = '100%', children }: { height?: number | '100%'; children: (parts: ChartParts) => ReactElement }) {
  const parts = useLazyModule(charts);
  if (parts && parts !== 'failed') return <parts.ResponsiveContainer width="100%" height={height}>{children(parts)}</parts.ResponsiveContainer>;
  return (
    <div style={{ width: '100%', minWidth: 0, height, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      {parts === 'failed' && (
        <span role="status" style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          The chart didn’t load.{' '}
          <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 40, padding: '0 0.5rem', background: 'none', border: 0, color: 'var(--accent-light)', font: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>Reload the page</button>
        </span>
      )}
    </div>
  );
}
