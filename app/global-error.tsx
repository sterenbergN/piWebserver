'use client';

import { useReportPageError, type PageErrorProps } from '@/components/PageError';

// The last resort: the page frame itself failed, so none of the site's own styles are here.
export default function GlobalError({ error }: PageErrorProps) {
  useReportPageError(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', textAlign: 'center', padding: '1.5rem', boxSizing: 'border-box', fontFamily: 'system-ui, sans-serif', background: '#2b303b', color: '#eceff4' }}>
        <title>Something went wrong</title>
        <div role="alert">
          <div style={{ fontSize: '3.5rem' }} aria-hidden>🛠️</div>
          <h1 style={{ margin: '0.5rem 0' }}>Something went wrong</h1>
          <p style={{ margin: '0 0 1.25rem', color: '#b4becf' }}>The site couldn’t draw this page. Reloading usually fixes it.</p>
          <button type="button" onClick={() => window.location.reload()} style={{ font: 'inherit', fontWeight: 600, padding: '0.75rem 1.5rem', borderRadius: 12, border: 0, background: '#88c0d0', color: '#1f2530', cursor: 'pointer' }}>Reload</button>
        </div>
      </body>
    </html>
  );
}
