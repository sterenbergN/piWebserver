import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Wall screen',
  description: 'The household’s day, always on, for a spare tablet or TV.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
