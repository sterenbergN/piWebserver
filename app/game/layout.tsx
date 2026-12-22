import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './arcade.css';
import { homeScreenMetadata } from '@/lib/home-apps';

const pixel = localFont({ src: '../fonts/press-start-2p-latin.woff2', weight: '400', variable: '--font-pixel', display: 'swap' });

export const metadata: Metadata = { ...homeScreenMetadata('game'), title: 'Arcade', description: 'Arcade games, classic and original: Snake, 2048, Breakout, Blocks, Flap, Setpoint, Chain Reaction and Merge Snake, each with a leaderboard.' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className={pixel.variable}>{children}</div>;
}
