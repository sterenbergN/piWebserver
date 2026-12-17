import type { Metadata } from 'next';
import { homeScreenMetadata } from '@/lib/home-apps';

export const metadata: Metadata = { ...homeScreenMetadata('worklog'), title: 'Work log', description: 'Your day’s to-dos and what you did when, written by hand in Notes and read as text.', robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
