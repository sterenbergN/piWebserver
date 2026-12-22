import type { Metadata } from 'next';
import localFont from 'next/font/local';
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

// From app/fonts and served by the site, so the TV and phones never fetch fonts from a font CDN
// during a party. party.css reads these variables; the plain text is the site's own Inter.
const display = localFont({ src: '../fonts/nunito-latin.woff2', weight: '200 1000', variable: '--party-font-nunito', display: 'swap', adjustFontFallback: false, declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' }] });
const displayExt = localFont({ src: '../fonts/nunito-latin-ext.woff2', weight: '200 1000', variable: '--party-font-nunito-ext', display: 'swap', preload: false, adjustFontFallback: false, declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' }] });

export const metadata: Metadata = {
  ...homeScreenMetadata('party'),
  title: 'Party Games',
  description: 'Party games for the TV, played on your phones.',
};

export default function PartyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`party-root ${display.variable} ${displayExt.variable}`}>
      {children}
    </div>
  );
}
