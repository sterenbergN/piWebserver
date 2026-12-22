'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useVisiblePoll } from '@/components/useVisiblePoll';
import { useWakeLock } from '@/components/useWakeLock';
import { localMoment } from '@/lib/agenda/zone';
import { isDimmed, shiftAt, shouldReload, type WallData } from '@/lib/wall/wall';
import WallBoard from './WallBoard';

const EVERY_MS = 60_000;
/** The last thing shown, so a tablet that restarts with no Wi-Fi still has something up. */
const KEPT = 'wall:last';
/** Touching it at night brings the light up for this long. */
const AWAKE_MS = 45_000;

type Kept = { key: string; data: WallData };
const readKept = (): Kept | null => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null');
    return kept && typeof kept.key === 'string' ? kept : null;
  } catch { return null; }
};
const keep = (kept: Kept | null) => { try { if (kept) localStorage.setItem(KEPT, JSON.stringify(kept)); else localStorage.removeItem(KEPT); } catch { /* it just won't survive a restart */ } };

/** The always-on page for a spare tablet or TV. Its key is after the # in the link. */
export default function WallScreen() {
  const [data, setData] = useState<WallData | null>(null);
  const [state, setState] = useState<'loading' | 'on' | 'off' | 'unreachable'>('loading');
  const [now, setNow] = useState(0);
  const [awake, setAwake] = useState(false);
  const key = useRef('');
  /** The release this page came from. */
  const opened = useRef<string | null>(null);
  /** How far the tablet's clock is from the Pi's; old tablets drift. */
  const skew = useRef(0);
  useWakeLock(true);

  const load = useCallback(async () => {
    const asked = key.current;
    if (!asked) { setState('off'); return; }
    try {
      const res = await fetch('/api/wall/screen', { headers: { 'x-wall-key': asked }, cache: 'no-store', signal: AbortSignal.timeout?.(20_000) });
      const body = await res.json();
      if (key.current !== asked) return;
      if (res.status === 404 && body.off) {
        // Turned off or replaced: nothing of the household's stays on this screen.
        keep(null); key.current = ''; setData(null); setState('off');
        return;
      }
      if (!body.success) throw new Error('Not now');
      const fresh: WallData = body.data;
      const off = fresh.at - Date.now();
      skew.current = Math.abs(off) > 30_000 ? off : 0;
      opened.current ??= fresh.build;
      keep({ key: asked, data: fresh });
      // Only right after an answer, so it never reloads into a server that's away.
      if (shouldReload(opened.current, fresh.build, localMoment(fresh.at, fresh.timeZone).minutes)) { window.location.reload(); return; }
      setData(fresh); setState('on'); setNow(Date.now() + skew.current);
    } catch {
      setState((s) => (s === 'loading' ? 'unreachable' : s));
    }
  }, []);

  // Before the first load below: the key from the link, or the one this tablet last had.
  useEffect(() => {
    const read = () => {
      const kept = readKept();
      key.current = window.location.hash.slice(1) || kept?.key || '';
      return kept && kept.key === key.current ? kept.data : null;
    };
    const kept = read();
    const first = setTimeout(() => { if (kept) { setData((d) => d ?? kept); setNow((n) => n || Date.now()); } }, 0);
    const changed = () => { read(); setData(null); setState('loading'); void load(); };
    window.addEventListener('hashchange', changed);
    return () => { clearTimeout(first); window.removeEventListener('hashchange', changed); };
  }, [load]);
  useVisiblePoll(() => { if (state !== 'off') void load(); }, EVERY_MS);

  // On the minute, so the clock changes when clocks do.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const at = Date.now() + skew.current;
      timer = setTimeout(() => { setNow(Date.now() + skew.current); next(); }, 60_000 - (at % 60_000) + 20);
    };
    next();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => { clearTimeout(timer); setAwake(true); timer = setTimeout(() => setAwake(false), AWAKE_MS); };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); };
  }, []);

  if (!data || !now) {
    return (
      <div className="wallscreen">
        <div className="wb-message" role="status">
          {state === 'off' ? <><h1>This link is off</h1><p>It was turned off or replaced. On your own phone or computer, open <strong>Wall screen</strong> on the site, and use the link there.</p></>
            : state === 'unreachable' ? <><h1>Can’t reach the site</h1><p>It keeps trying, once a minute.</p></>
              : <p>Loading…</p>}
        </div>
      </div>
    );
  }
  const { x, y } = shiftAt(now);
  const dim = isDimmed(localMoment(now, data.timeZone).minutes) && !awake;
  return (
    <div className={`wallscreen${dim ? ' is-dim' : ''}`}>
      <div className="wb-shift" style={{ transform: `translate(${x}px, ${y}px)` }}><WallBoard data={data} now={now} /></div>
    </div>
  );
}
