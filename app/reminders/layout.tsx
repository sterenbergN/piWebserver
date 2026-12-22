import type { Metadata } from 'next';

// No home-screen app of its own: on an iPhone, notifications come from the app this page
// is added as, and that should be the whole site, so a tap can open any part of it.
export const metadata: Metadata = {
  title: 'Reminders',
  description: 'Notifications on your phone, and your days in your calendar.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
