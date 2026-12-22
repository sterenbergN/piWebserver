'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { autoTicketsOn, reportProblem } from './AutoErrorReporter';

export type PageErrorProps = { error: Error & { digest?: string }; unstable_retry: () => void };

/** A page that loaded before an update asks for code the update replaced. Only a fresh load helps. */
export const needsReload = (error: Error) => error.name === 'ChunkLoadError' || /loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed/i.test(error.message);

/** Tells the site about a page that couldn't be drawn. React catches these, so the window's own error listener never hears of them. */
export function useReportPageError(error: PageErrorProps['error']) {
  useEffect(() => {
    // One with a digest failed on the server, which has filed it already (instrumentation.ts).
    if (error.digest || !autoTicketsOn()) return;
    reportProblem(`Page error: ${error.message || error.name}`, { detail: error.stack?.split('\n').slice(0, 4).join('\n') });
  }, [error]);
}

/** Shown in place of a page that hit an error. The header, menu and footer stay. */
export default function PageError({ error, unstable_retry }: PageErrorProps) {
  useReportPageError(error);
  const stale = needsReload(error);
  // Its code can't be fetched after an update, but also with no connection: ask before saying which.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!stale) return;
    let left = false;
    fetch('/api/health', { cache: 'no-store' }).then(() => false, () => true).then((none) => { if (!left) setOffline(none); });
    return () => { left = true; };
  }, [stale]);
  const [title, text] = offline ? ['No connection', 'This page has to be opened once with a connection before it works without one.']
    : stale ? ['The site has been updated', 'This page is from before the update. Reload it to carry on.']
      : ['Something went wrong here', 'This page ran into a problem. Try it again, or go somewhere else for now.'];
  return (
    <div className="page-error" role="alert">
      <div className="page-error-icon" aria-hidden>{offline ? '📡' : '🛠️'}</div>
      <h1>{title}</h1>
      <p>{text}</p>
      <div className="page-error-actions">
        <button type="button" className="btn btn-primary" onClick={() => (stale ? window.location.reload() : unstable_retry())}>{stale && !offline ? 'Reload' : 'Try again'}</button>
        <Link href="/" className="btn btn-secondary">Home</Link>
        <Link href="/today" className="btn btn-secondary">Today</Link>
      </div>
    </div>
  );
}
