import type { Metadata } from 'next';
import { Inter, Nunito } from 'next/font/google';
import './party.css';
import './games-css/bracket.css';
import './games-css/meter.css';
import './games-css/trivia.css';
import './games-css/emoji.css';
import './games-css/spy.css';
import './games-css/derby.css';
import './games-css/clue.css';
import './games-css/herd.css';
import { homeScreenMetadata } from '@/lib/home-apps';

// Self-hosted by next/font (downloaded at build time and served by the site), so the TV and
// phones never fetch fonts from a font CDN during a party. party.css reads these variables.
const display = Nunito({ subsets: ['latin'], weight: ['700', '800', '900'], variable: '--party-font-nunito', display: 'swap' });
const body = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--party-font-inter', display: 'swap' });

export const metadata: Metadata = {
  ...homeScreenMetadata('party'),
  title: 'Party Games',
  description: 'Party games for the TV, played on your phones.',
};

export default function PartyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`party-root ${display.variable} ${body.variable}`}>
      {children}
    </div>
  );
}
