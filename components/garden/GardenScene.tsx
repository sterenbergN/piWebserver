'use client';

import type { CSSProperties, ReactNode } from 'react';
import { Plant } from '@/components/habits/Garden';
import { areaWords, GARDEN_ABOUT, seasonOf, skyAt, type GardenArea, type GardenPlant } from '@/lib/garden/garden';
import type { DateKey } from '@/lib/habits/dates';
import { AreaDrawing } from './shapes';
import '@/app/habits/habits.css';
import './garden.css';

export type Picked = { plant: GardenPlant } | { area: GardenArea };
const FLAKES = Array.from({ length: 9 }, (_, i) => i);

/**
 * The garden itself: sky, ground and everything growing on it, in the light of `minutes` past
 * midnight on `day`. With `onPick` every part is a button; without it (the wall screen) it's a
 * picture. `still` leaves out anything that moves. What does move stops by itself after a
 * minute, so an old iPad left on the page isn't kept busy.
 */
export default function GardenScene({ label, plants, areas, day, minutes, onPick, still }: {
  /** Whose garden it is, for screen readers. */
  label: string;
  plants: GardenPlant[];
  areas: GardenArea[];
  day: DateKey;
  minutes: number;
  onPick?: (picked: Picked) => void;
  still?: boolean;
}) {
  const season = seasonOf(day);
  const spot = (key: string, className: string, name: string, says: string, picked: Picked, drawing: ReactNode, style?: CSSProperties) => (
    <li key={key} className={className} style={style}>
      {onPick
        ? <button type="button" className="gd-spot" aria-haspopup="dialog" aria-label={`${name}. ${says}`} onClick={() => onPick(picked)}>{drawing}<span className="gd-name">{name}</span></button>
        : <div className="gd-spot">{drawing}<span className="gd-name">{name}</span></div>}
    </li>
  );
  return (
    <section className={`gd-scene${still ? ' is-still' : ''}`} data-season={season} data-sky={skyAt(minutes, season)} aria-label={label}>
      <div className="gd-sky" aria-hidden>
        <span className="gd-orb" />
        <svg className="gd-hills" viewBox="0 0 400 70" preserveAspectRatio="none"><path className="is-far" d="M0 46 Q60 8 130 36 T270 28 T400 40 V70 H0 Z" /><path className="is-near" d="M0 50 Q90 20 190 42 Q260 57.4 400 40 V70 H0 Z" /></svg>
        {!still && (season === 'winter' || season === 'spring' || season === 'autumn') && FLAKES.map((i) => <i key={i} className="gd-flake" style={{ left: `${(i * 37 + 6) % 100}%`, animationDelay: `${(i * 1.7) % 11}s` }} />)}
      </div>
      <ul className="gd-ground">
        {plants.map((p) => spot(`plant-${p.id}`, 'gd-item is-plant', p.name, `${p.stageName}, ${p.mood === 'wilting' ? 'needs water' : p.mood === 'okay' ? 'doing okay' : 'thriving'}`, { plant: p },
          <Plant stage={p.stage} mood={p.mood} watered={p.watered && !still} label="" />, { '--hb-color': `var(--habit-${p.color})` } as CSSProperties))}
        {areas.map((a) => spot(a.kind, `gd-item${a.resting ? ' is-resting' : ''}`, GARDEN_ABOUT[a.kind].name, areaWords(a).is, { area: a }, <AreaDrawing kind={a.kind} stage={a.stage} season={season} />))}
      </ul>
    </section>
  );
}
