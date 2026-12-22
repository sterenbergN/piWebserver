import GardenScene from '@/components/garden/GardenScene';
import { localMoment } from '@/lib/agenda/zone';
import type { DateKey } from '@/lib/habits/dates';
import { STALE_MS, type WallData } from '@/lib/wall/wall';
import './wall.css';

const LINES = 6;
const day = (key: DateKey, options: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });

function More({ of, unit }: { of: number; unit: string }) {
  return of > LINES ? <li className="wl-more">and {of - LINES} more {unit}</li> : null;
}

/** Everything on the wall, for the moment `now`. Nothing on it can be tapped. */
export default function WallBoard({ data, now }: { data: WallData; now: number }) {
  const { timeZone } = data;
  const here = localMoment(now, timeZone);
  const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone });
  // Cut off past midnight, what's here is another day's: say which.
  const old = data.day !== here.day;
  const on = day(data.day, { weekday: 'long' });
  const stale = now - data.at > STALE_MS;
  const left = data.chores.filter((c) => !c.done).length;
  const facts = [
    data.groceries === null ? '' : data.groceries === 0 ? '🛒 Nothing to buy' : `🛒 ${data.groceries} to buy`,
    data.pi.temp === null ? '' : `🌡️ Pi ${data.pi.temp}°C`,
    data.pi.load === null ? '' : `⚙️ Load ${data.pi.load}%`,
  ].filter(Boolean);

  return (
    <div className={`wl-board${data.garden.length ? '' : ' has-no-garden'}`}>
      <header className="wl-clock">
        <time className="wl-time">{time(now)}</time>
        <p>{day(here.day, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </header>

      <section className="wl-dinner" aria-labelledby="wl-dinner">
        <h2 id="wl-dinner">🍽️ {old ? `Dinner on ${on}` : 'Dinner tonight'}</h2>
        {data.dinner.slice(0, 2).map((d, i) => (
          <p key={i} className="wl-meal"><strong>{d.title}</strong><span>{d.cooked ? 'Cooked ✓' : d.who ? `${d.who} is cooking` : ''}</span></p>
        ))}
        {!data.dinner.length && <p className="wl-none">{data.missing.includes('meals') ? 'The meal plan couldn’t be read just now.' : 'Nothing planned.'}</p>}
      </section>

      <section className="wl-list is-chores" aria-labelledby="wl-chores">
        <h2 id="wl-chores">🧹 {old ? `Chores on ${on}` : 'Chores today'}{data.chores.length > 0 && <small>{left ? `${left} to do` : 'All done'}</small>}</h2>
        <ul>
          {data.chores.slice(0, LINES).map((c, i) => (
            <li key={i} className={c.done ? 'is-done' : ''}>
              <span className="wl-mark" aria-hidden>{c.done ? '✓' : ''}</span>
              <span className="wl-what">{c.title}{c.done && <span className="sr-only"> (done)</span>}</span>
              <span className="wl-who">{[c.late ? (c.late === 1 ? '1 day late' : `${c.late} days late`) : '', c.who ?? ''].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
          <More of={data.chores.length} unit="today" />
        </ul>
        {!data.chores.length && <p className="wl-none">{data.missing.includes('chores') ? 'The chores couldn’t be read just now.' : 'Nothing due. Enjoy it.'}</p>}
      </section>

      <section className="wl-list is-coming" aria-labelledby="wl-coming">
        <h2 id="wl-coming">🗓️ Coming up</h2>
        <ul>
          {data.coming.slice(0, LINES).map((c, i) => (
            <li key={i}>
              <span className="wl-day">{day(c.day, { weekday: 'short' })}</span>
              <span className="wl-what"><span aria-hidden>{c.icon}</span> {c.title}</span>
              <span className="wl-who">{c.who ?? ''}</span>
            </li>
          ))}
          <More of={data.coming.length} unit="this week" />
        </ul>
        {!data.coming.length && <p className="wl-none">Nothing in the next few days.</p>}
      </section>

      {data.garden.length > 0 && <GardenScene label="The household’s garden" plants={[]} areas={data.garden} day={here.day} minutes={here.minutes} still />}

      <footer className="wl-foot">
        {facts.map((f) => <span key={f}>{f}</span>)}
        {stale && <span className="wl-since" role="status">Not connected. This is from {old ? `${on} ` : ''}{time(data.at)}</span>}
      </footer>
    </div>
  );
}
