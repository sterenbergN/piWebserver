import type { Metadata, Viewport } from 'next';
import WallScreen from '@/components/wall/WallScreen';

// Opened by a tablet with no account: the key after the # is checked by /api/wall/screen.
export const metadata: Metadata = {
  manifest: '/wall/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Wall', statusBarStyle: 'black-translucent' },
  referrer: 'no-referrer',
};
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <WallScreen />;
}
