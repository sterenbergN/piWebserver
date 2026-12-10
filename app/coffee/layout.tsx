import type { Metadata } from 'next';

// Coffee lives in Recipes now (/recipes?view=coffee); this page only forwards old links there.
export const metadata: Metadata = {
  title: 'Coffee',
  description: 'A pourover, espresso and everything-else brew log, with statistics and suggestions for the next cup.',
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
