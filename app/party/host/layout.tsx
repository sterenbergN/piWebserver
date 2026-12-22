import type { Viewport } from 'next';

// These screens hide the site's header and are always dark, so the browser's bar is too.
export const viewport: Viewport = { themeColor: '#1a0a2e' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
