import type { Metadata } from 'next';

// Reached from Today and the menu; no home-screen app of its own.
export const metadata: Metadata = {
  title: 'Everything open',
  description: 'Every to-do list on the site, soonest first.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
