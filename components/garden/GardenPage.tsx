'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Sheet from '@/components/ui/Sheet';
import Tabs, { TabPanel } from '@/components/ui/Tabs';
import { areaWords, GARDEN_ABOUT, SEASON_WORDS, seasonOf, type GardenArea, type GardenPlant, type GardenView } from '@/lib/garden/garden';
import { PLANT_STAGES } from '@/lib/habits/stats';
import GardenScene, { type Picked } from './GardenScene';

type Loaded = { today: string; minutes: number; garden: GardenView };
type State = 'loading' | 'signed-out' | 'error' | Loaded;
const TABS = [{ id: 'mine', label: '🌱 Mine' }, { id: 'home', label: '🏡 Household' }] as const;
const names = new Intl.ListFormat('en');

const sum = (areas: GardenArea[]) => areas.reduce((n, a) => n + a.total, 0);

function Bar({ from, to, at }: { from: number; to: number | null; at: number }) {
  const part = to === null ? 1 : (at - from) / (to - from);
  return <div className="gd-bar" aria-hidden><span style={{ width: `${Math.round(Math.min(1, Math.max(0, part)) * 100)}%` }} /></div>;
}

function PlantSheet({ plant, onClose }: { plant: GardenPlant; onClose: () => void }) {
  const next = PLANT_STAGES[plant.stage + 1];
  return (
    <Sheet title={`${plant.emoji} ${plant.name}`} subtitle={`${plant.stageName}, one of your habits`} onClose={onClose} footer={<Link className="btn btn-primary" href="/habits">Open Habits</Link>}>
      <p>Grown from {plant.total.toLocaleString('en-US')} check-in{plant.total === 1 ? '' : 's'}.{plant.mood === 'wilting' ? ' It’s thirsty: it perks up as soon as you’re back at it.' : ''}</p>
      <Bar from={PLANT_STAGES[plant.stage].at} to={next?.at ?? null} at={plant.total} />
      <p>{next ? `Check it off. ${plant.toNext} more and it’s a ${next.name.toLowerCase()}.` : 'It’s as big as it gets.'}</p>
    </Sheet>
  );
}

function AreaSheet({ area, shared, onClose }: { area: GardenArea; shared: boolean; onClose: () => void }) {
  const about = GARDEN_ABOUT[area.kind];
  const words = areaWords(area);
  return (
    <Sheet title={`${about.icon} ${about.name}`} subtitle={shared ? 'Everyone in the household together' : undefined} onClose={onClose} footer={<Link className="btn btn-primary" href={about.href}>{about.open}</Link>}>
      <p>{words.is}</p>
      <Bar from={area.stageAt} to={area.nextAt} at={area.total} />
      <p>{words.grows}</p>
    </Sheet>
  );
}

/** One garden for everything on the site that's worth keeping up. */
export default function GardenPage() {
  const [state, setState] = useState<State>('loading');
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('mine');
  const [picked, setPicked] = useState<Picked | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/garden?zone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`, { cache: 'no-store' });
      if (res.status === 401) { setState('signed-out'); return; }
      const body = await res.json();
      if (!body.success) throw new Error(body.message);
      setState(body);
    } catch {
      setState((old) => (typeof old === 'object' ? old : 'error'));
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    const again = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', again);
    return () => { clearTimeout(first); document.removeEventListener('visibilitychange', again); };
  }, [load]);

  const ready = typeof state === 'object' ? state : null;
  const home = ready?.garden.household ?? null;
  const shared = tab === 'home' && !!home;
  const areas = shared ? home.areas : ready?.garden.areas ?? [];
  const plants = shared ? [] : ready?.garden.plants ?? [];
  const nothing = !!ready && !shared && !plants.length && !sum(areas);

  const scene = ready && (
    <>
      <GardenScene label={shared ? 'The household’s garden' : 'Your garden'} plants={plants} areas={areas} day={ready.today} minutes={ready.minutes} onPick={setPicked} />
      <p className="gd-note">
        {SEASON_WORDS[seasonOf(ready.today)]} {shared ? `${home.members} of you grow this one. It only counts how much of each thing there’s been, never who did it or what it was.` : 'Tap anything to see what it’s grown from.'}
      </p>
    </>
  );

  return (
    <div className="gd">
      <h1>Garden</h1>
      <p className="gd-lead">Everything you keep up on the site grows here. It never shrinks: what you leave alone just rests.</p>

      {state === 'loading' && <div className="gd-scene is-empty" role="status"><span className="sr-only">Loading your garden…</span></div>}
      {state === 'signed-out' && (
        <div className="gd-card">
          <p>Sign in to see your garden. It grows from your habits, chores, workouts, reading and the rest.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
        </div>
      )}
      {state === 'error' && (
        <div className="gd-card" role="alert">
          <p>The garden didn’t load. Check your connection and try again.</p>
          <button type="button" className="btn btn-secondary" onClick={() => { setState('loading'); void load(); }}>Try again</button>
        </div>
      )}

      {ready && (
        <>
          {nothing && <p className="gd-card">Nothing planted yet. Check off a habit, do a chore, read a few pages: whatever you start with comes up here.</p>}
          {home ? (
            <>
              <Tabs id="garden" label="Whose garden" tabs={TABS} value={tab} onChange={setTab} />
              <TabPanel id="garden" tab={tab} className="gd-panel">{scene}</TabPanel>
            </>
          ) : scene}
          {ready.garden.failed.length > 0 && <p className="gd-note" role="status">Couldn’t read everything just now, so this is missing: {names.format(ready.garden.failed.map((k) => GARDEN_ABOUT[k].name.toLowerCase()))}.</p>}
        </>
      )}

      {picked && ('plant' in picked ? <PlantSheet plant={picked.plant} onClose={() => setPicked(null)} /> : <AreaSheet area={picked.area} shared={shared} onClose={() => setPicked(null)} />)}
    </div>
  );
}
