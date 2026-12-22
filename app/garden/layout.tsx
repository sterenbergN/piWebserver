import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Garden',
  description: 'One garden, grown from everything you keep up here.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
