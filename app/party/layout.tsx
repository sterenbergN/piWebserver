import type { Metadata } from 'next';
import { Inter, Nunito } from 'next/font/google';
import './party.css';
import { homeScreenMetadata } from '@/lib/home-apps';

// Self-hosted by next/font (downloaded at build time and served by the site), so the TV and
// phones never fetch fonts from a font CDN during a party. party.css reads these variables.
const display = Nunito({ subsets: ['latin'], weight: ['700', '800', '900'], variable: '--party-font-nunito', display: 'swap' });
const body = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--party-font-inter', display: 'swap' });

export const metadata: Metadata = {
  ...homeScreenMetadata('party'),
  title: 'Party Games',
  description: 'Play Jackbox-style games with your friends.',
};

export default function PartyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`party-root ${display.variable} ${body.variable}`}>
      {children}
    </div>
  );
}
