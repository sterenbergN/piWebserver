'use client';

// The party's hall of fame: who's leading the season, all-time and per game, two people head to
// head, records, awards and the latest results. The sums are lib/party/hall.ts; people arrive as
// names only.

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import Tabs, { TabPanel } from '@/components/ui/Tabs';
import { ordinal } from '@/lib/party/awards';
import { GAME_INFO } from '@/lib/party/catalog';
import { POINTS_RULE, nameList, type HallTable, type HallView } from '@/lib/party/hall';
import type { GameType } from '@/lib/party/types';

const MEDALS = ['🥇', '🥈', '🥉'];
const TABS = [
  { id: 'standings', label: 'Standings' }, { id: 'games', label: 'By game' }, { id: 'pairs', label: 'Head to head' },
  { id: 'records', label: 'Records' }, { id: 'awards', label: 'Awards' }, { id: 'recent', label: 'Results' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const gameName = (id: GameType) => (GAME_INFO[id] ? `${GAME_INFO[id].emoji} ${GAME_INFO[id].name}` : 'A game');
const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="hall">
      <h1>🏛️ Hall of fame</h1>
      <div className="hall-top"><Link href="/party" className="hall-back">← Party games</Link></div>
      {children}
    </div>
  );
}

export function HallSignedOut() {
  return (
    <Frame>
      <div className="hall-card" style={{ textAlign: 'center' }}>
        <p className="hall-empty">Season standings, records and awards from game nights here. Sign in to see them, and to have your own games count.</p>
        <button type="button" className="party-btn party-btn-primary party-btn-inline" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
      </div>
    </Frame>
  );
}

export default function HallOfFame({ view }: { view: HallView }) {
  const [tab, setTab] = useState<Tab>('standings');
  return (
    <Frame>
      <Tabs id="hall" label="Hall of fame" tabs={TABS} value={tab} onChange={setTab} className="hall-tabs" />
      <TabPanel id="hall" tab={tab} className="hall-panel">
        {view.allTime.games === 0 ? <p className="hall-empty hall-card">No games yet. Finish a party game with someone signed in on their phone, and it shows up here.</p>
          : tab === 'standings' ? <Standings view={view} />
            : tab === 'games' ? <ByGame view={view} />
              : tab === 'pairs' ? <HeadToHeads view={view} />
                : tab === 'records' ? <Records view={view} />
                  : tab === 'awards' ? <Awards view={view} />
                    : <Recent view={view} />}
      </TabPanel>
    </Frame>
  );
}

function Name({ view, who }: { view: HallView; who: number }) {
  const person = view.people[who];
  return <>{person.name}{person.you && <span className="hall-you">you</span>}</>;
}

function Table({ view, table, empty }: { view: HallView; table: HallTable; empty: string }) {
  if (!table.length) return <p className="hall-empty">{empty}</p>;
  return (
    <table className="hall-table">
      <thead><tr><th scope="col" className="is-place"><span className="sr-only">Place</span></th><th scope="col" className="is-name">Player</th><th scope="col">Points</th><th scope="col">Wins</th><th scope="col">Games</th></tr></thead>
      <tbody>
        {table.map((row) => (
          <tr key={row.who} className={view.people[row.who].you ? 'is-you' : undefined}>
            <td className="is-place">{MEDALS[row.place - 1] ?? ordinal(row.place)}</td>
            <td className="is-name"><Name view={view} who={row.who} /></td>
            <td>{row.points.toLocaleString('en-US')}</td><td>{row.wins}</td><td>{row.games}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Standings({ view }: { view: HallView }) {
  const [picked, setPicked] = useState(view.seasons[0].key);
  const season = view.seasons.find((s) => s.key === picked);
  const { games, table } = season ?? view.allTime;
  return (
    <>
      <div className="hall-picks" role="group" aria-label="Season">
        {[...view.seasons.map((s) => ({ key: s.key, label: s.current ? 'This season' : s.label })), { key: 'all', label: 'All time' }].map((s) => (
          <button key={s.key} type="button" aria-pressed={picked === s.key} onClick={() => setPicked(s.key)}>{s.label}</button>
        ))}
      </div>
      <section className="hall-card">
        <h2>{season ? season.label : 'All time'}</h2>
        <p className="hall-note" style={{ marginBottom: '0.8rem' }}>{plural(games, 'game')}{season?.current ? '. A season is three months.' : ''}</p>
        <Table view={view} table={table} empty={season?.current ? 'Nobody has played this season yet. The first game takes the lead.' : 'Only guests played.'} />
      </section>
      <p className="hall-note">{POINTS_RULE} Guests count as players you beat, but aren’t listed.</p>
    </>
  );
}

function ByGame({ view }: { view: HallView }) {
  const [picked, setPicked] = useState<string>(view.games[0].game);
  const game = view.games.find((g) => g.game === picked) ?? view.games[0];
  return (
    <>
      <label className="hall-note">Game
        <select value={game.game} onChange={(e) => setPicked(e.target.value)}>
          {view.games.map((g) => <option key={g.game} value={g.game}>{gameName(g.game)} ({g.plays})</option>)}
        </select>
      </label>
      <section className="hall-card">
        <h2>{gameName(game.game)}</h2>
        <p className="hall-note" style={{ marginBottom: '0.8rem' }}>Played {game.plays === 1 ? 'once' : `${game.plays} times`}, all seasons.</p>
        <Table view={view} table={game.table} empty="Only guests have played this one." />
      </section>
    </>
  );
}

function HeadToHeads({ view }: { view: HallView }) {
  // You against whoever you've played most, or the pair that's played most.
  const start = [...view.pairs].sort((x, y) => Number(!!(view.people[y.a].you || view.people[y.b].you)) - Number(!!(view.people[x.a].you || view.people[x.b].you)) || y.games - x.games)[0];
  const [a, setA] = useState(start ? (view.people[start.b].you ? start.b : start.a) : 0);
  const [b, setB] = useState(start ? (view.people[start.b].you ? start.a : start.b) : 0);
  if (!start) return <p className="hall-empty hall-card">Nobody with an account has played anybody else with one yet.</p>;
  const pair = view.pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  // The pair is kept one way round; show it the way it was asked for.
  const wins = (r: { aWins: number; bWins: number }, who: number) => (pair!.a === who ? r.aWins : r.bWins);
  const pick = (value: number, set: (n: number) => void, label: string) => (
    <label>{label}
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        {view.people.map((p, i) => <option key={i} value={i}>{p.name}{p.you ? ' (you)' : ''}</option>)}
      </select>
    </label>
  );
  return (
    <section className="hall-card">
      <div className="hall-versus">
        {pick(a, setA, 'One player')}<span aria-hidden>vs</span>{pick(b, setB, 'The other')}
        {pair && a !== b && <><div><strong>{wins(pair, a)}</strong></div><span className="hall-note">{plural(pair.games, 'game')}</span><div><strong>{wins(pair, b)}</strong></div></>}
      </div>
      {a === b ? <p className="hall-empty">Pick two different people.</p> : !pair ? <p className="hall-empty">They haven’t played each other yet.</p> : (
        <>
          <p className="hall-note" style={{ margin: '0.8rem 0' }}>How often each finished above the other.{pair.ties > 0 && ` They tied ${pair.ties === 1 ? 'once' : `${pair.ties} times`}.`}</p>
          <ul className="hall-list">
            {[...pair.byGame].sort((x, y) => (y.aWins + y.bWins + y.ties) - (x.aWins + x.bWins + x.ties)).map((g) => (
              <li key={g.game}><span>{gameName(g.game)}{g.ties > 0 && <small>{plural(g.ties, 'tie')}</small>}</span><b>{wins(g, a)} – {wins(g, b)}</b></li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Records({ view }: { view: HallView }) {
  const { run, night, margins } = view.records;
  const name = (who: number) => view.people[who].name;
  return (
    <>
      <section className="hall-card">
        <ul className="hall-list">
          {run && <li><span>🔥 Longest winning run<small>{name(run.who)}, up to {run.when}</small></span><b>{plural(run.value, 'win')}</b></li>}
          {night && <li><span>🌙 Most games in a night<small>{nameList(night.who.map(name))}, {night.when}</small></span><b>{plural(night.value, 'game')}</b></li>}
          {!run && !night && <li><span>No records yet.</span></li>}
        </ul>
      </section>
      {margins.length > 0 && (
        <section className="hall-card">
          <h2>Biggest wins</h2>
          <p className="hall-note" style={{ marginBottom: '0.8rem' }}>Points ahead of whoever came second.</p>
          <ul className="hall-list">
            {margins.map((m) => <li key={m.game}><span>{gameName(m.game)}<small>{name(m.who)}, {m.when}</small></span><b>+{m.value.toLocaleString('en-US')}</b></li>)}
          </ul>
        </section>
      )}
      <p className="hall-note">A record stays with whoever set it first until someone beats it.</p>
    </>
  );
}

function Awards({ view }: { view: HallView }) {
  if (!view.awards.length) return <p className="hall-empty hall-card">No awards yet. Games hand them out at the end.</p>;
  return view.awards.map(({ who, list }) => (
    <section key={who} className="hall-card">
      <h2><Name view={view} who={who} /></h2>
      <div className="hall-chips">
        {list.map((a) => <span key={`${a.game}:${a.title}`} title={GAME_INFO[a.game]?.name}>{a.emoji} {a.title}{a.count > 1 && ` ×${a.count}`}</span>)}
      </div>
    </section>
  ));
}

function Recent({ view }: { view: HallView }) {
  return view.recent.map((r) => (
    <section key={r.id} className="hall-card hall-result">
      <h2>{gameName(r.game)}</h2>
      <p className="hall-note">{r.when}{r.mode && ` · ${r.mode}`}</p>
      {r.teams && <p className="hall-note">{r.teams.map((t) => `${t.name}${t.won ? ' won' : ''}: ${t.players.join(', ')}`).join(' · ')}</p>}
      <ol>
        {r.players.map((p, i) => (
          <li key={i}><span>{MEDALS[p.place - 1] ?? ordinal(p.place)}</span><span>{p.name}{p.you && <span className="hall-you">you</span>}{p.guest && p.name !== 'A guest' && <small> guest</small>}</span><span>{p.points.toLocaleString('en-US')}</span></li>
        ))}
      </ol>
      {r.awards.length > 0 && <div className="hall-chips">{r.awards.map((a) => <span key={a.title}>{a.emoji} {a.title}: {a.names.join(' & ')}</span>)}</div>}
    </section>
  ));
}
