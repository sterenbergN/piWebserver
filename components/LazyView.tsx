'use client';

import type { ComponentType, ReactNode } from 'react';
import { lazyModule, useLazyModule } from './lazy-module';

/**
 * A part of a page whose code loads when it's first shown (the open tool, the coffee tab):
 *
 *   const MoviePicker = lazyView(() => import('./MoviePicker'), (m) => m.default);
 *
 * If the code can't load, a note says so in its place and the rest of the page keeps working.
 */
export function lazyView<M extends object, P extends object>(load: () => Promise<M>, pick: (loaded: M) => ComponentType<P>, loading: ReactNode = null) {
  const part = lazyModule(load);
  return function LazyView(props: P) {
    const loaded = useLazyModule(part);
    if (loaded === 'failed') {
      return (
        <p role="status" style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--muted)' }}>
          This part didn’t load. The connection may have dropped, or the site was just updated.{' '}
          <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 40, padding: '0 0.5rem', background: 'none', border: 0, color: 'var(--accent-light)', font: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>Reload the page</button>
        </p>
      );
    }
    if (!loaded) return <>{loading}</>;
    const View = pick(loaded);
    return <View {...props} />;
  };
}
