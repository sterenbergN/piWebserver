import type { Metadata } from 'next';
import { homeScreenMetadata } from '@/lib/home-apps';

export const metadata: Metadata = {
  ...homeScreenMetadata('coffee'),
  title: 'Coffee',
  description: 'A pourover, espresso and everything-else brew log, with statistics and suggestions for the next cup.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
