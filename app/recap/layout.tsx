import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recap',
  description: 'Your week and your year on the site, on a few cards.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
