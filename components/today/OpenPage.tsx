'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import OfflineNote from '@/components/offline/OfflineNote';
import { answersSo, changesHere, load as ask, onRetry } from '@/components/offline/outbox';
import { useToast } from '@/components/ui/toast';
import { localToday } from '@/lib/habits/dates';
import { countKinds, groupOf, groupOpen, OPEN_KINDS, withoutUnsent, type OpenItem, type OpenKind } from '@/lib/today-open';
import type { OpenList } from '@/lib/today-open-load';
import { tickOff } from './ticks';
import './open.css';

const dayWords = (day: string, today: string) =>
  groupOf(day, today) === 'today' ? '' : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** Everything open on the site in one list. Each thing still lives on its own page; a tick here is that page's tick. */
export default function OpenPage() {
  const toast = useToast();
  const [status, setStatus] = useState<'loading' | 'ready' | 'signed-out' | 'error'>('loading');
  const [list, setList] = useState<OpenList | null>(null);
  const [kind, setKind] = useState<OpenKind | null>(null);
  /** Ticked here, so a list that comes back meanwhile doesn't show them again. */
  const ticked = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const sent = () => answersSo('chores') + answersSo('habits') + answersSo('journal');
    for (;;) {
      const before = sent();
      const params = new URLSearchParams({ today: localToday(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
      const got = await ask(`/api/today/open?${params}`);
      if (got === 'signed-out') { setStatus('signed-out'); return; }
      // What's already on the page stays.
      if (!got) { setStatus((was) => (was === 'ready' ? was : 'error')); return; }
      // A tick went through while this was on its way, so it may be from before that: ask again.
      if (sent() !== before) continue;
      const { today, failed, items } = got.ok as unknown as OpenList;
      setList({ today, failed, items: withoutUnsent(items, changesHere(), today).filter((i) => !ticked.current.has(i.id)) });
      setStatus('ready');
      return;
    }
  }, []);

  useEffect(() => {
    void load();
    // Back from the page a row opened, where it may have been done.
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    // The connection's back, or a tick was turned down and its row belongs here again.
    const offRetry = onRetry(() => { void load(); });
    return () => { document.removeEventListener('visibilitychange', onVisible); offRetry(); };
  }, [load]);

  const putBack = (item: OpenItem) => {
    ticked.current.delete(item.id);
    setList((now) => (now && !now.items.some((i) => i.id === item.id) ? { ...now, items: [...now.items, item].sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999')) } : now));
  };

  const tick = async (item: OpenItem, button: HTMLButtonElement) => {
    if (!item.tick) return;
    // The row goes; whoever's on the keyboard carries on from the next one.
    const buttons = [...(rows.current?.querySelectorAll<HTMLButtonElement>('.op-tick') ?? [])];
    const at = buttons.indexOf(button);
    (buttons[at + 1] ?? buttons[at - 1] ?? heading.current)?.focus({ preventScroll: true });
    // The queue remembers its own ticks; these are sent straight away.
    if (!['chore', 'habit', 'followUp'].includes(item.tick.type)) ticked.current.add(item.id);
    setList((now) => now && { ...now, items: now.items.filter((i) => i.id !== item.id) });
    try {
      const undo = await tickOff(item.tick, item.title);
      toast.show(`Done: ${item.title}`, { action: { label: 'Undo', run: () => {
        undo().then(() => putBack(item)).catch((e: Error) => { ticked.current.delete(item.id); toast.show(e.message); });
      } } });
    } catch (e) {
      putBack(item);
      toast.show(e instanceof Error ? e.message : 'That didn’t save. Try again.');
    }
  };

  const items = list?.items ?? [];
  const kinds = countKinds(items);
  // The last of a kind ticked off: back to everything.
  const chosen = kind && kinds.some((k) => k.kind === kind) ? kind : null;
  const shown = chosen ? items.filter((i) => i.kind === chosen) : items;

  return (
    <div className="op animate-fade-in">
      <header className="op-head">
        <h1 ref={heading} tabIndex={-1}>Everything open</h1>
        <p>{status === 'ready' ? (items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} across your lists, soonest first. Dates go two months ahead.` : 'Your lists, all in one place.') : 'Every to-do list on the site, soonest first.'}</p>
      </header>
      <OfflineNote />

      {status === 'loading' && <p className="op-note">Loading…</p>}
      {status === 'error' && <div className="op-note" role="alert"><p>Couldn’t load your lists.</p><button type="button" className="btn btn-secondary" onClick={() => { setStatus('loading'); void load(); }}>Try again</button></div>}
      {status === 'signed-out' && (
        <div className="op-note">
          <p>Your chores, meals, study, notes and the rest are kept in your account.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
        </div>
      )}

      {status === 'ready' && list && (
        <>
          {list.failed.length > 0 && (
            <div className="op-failed" role="alert">
              <span>Couldn’t read {list.failed.map((k) => OPEN_KINDS[k].label.toLowerCase()).join(', ')} just now, so there may be more.</span>
              <button type="button" onClick={() => void load()}>Try again</button>
            </div>
          )}
          {kinds.length > 1 && (
            <div className="op-kinds" role="group" aria-label="Show">
              <button type="button" aria-pressed={!chosen} onClick={() => setKind(null)}>Everything <b>{items.length}</b></button>
              {kinds.map((k) => (
                <button key={k.kind} type="button" aria-pressed={chosen === k.kind} onClick={() => setKind(chosen === k.kind ? null : k.kind)}><span aria-hidden>{k.icon}</span> {k.label} <b>{k.count}</b></button>
              ))}
            </div>
          )}
          {!items.length && !list.failed.length && <p className="op-note">Nothing open. Enjoy it.</p>}
          <div ref={rows}>
            {groupOpen(shown, list.today).map(({ group, label, items: here }) => (
              <section key={group} className={`op-group is-${group}`} aria-labelledby={`op-${group}`}>
                <h2 id={`op-${group}`}>{label} <span>{here.length}</span></h2>
                <ul>
                  {here.map((item) => {
                    const note = [item.day && dayWords(item.day, list.today), item.detail].filter(Boolean).join(' · ');
                    return (
                      <li key={item.id}>
                        {item.tick
                          ? <button type="button" className="op-tick" aria-label={`Done: ${item.title}`} onClick={(e) => void tick(item, e.currentTarget)}><span aria-hidden /></button>
                          : <span className="op-kind" aria-hidden>{OPEN_KINDS[item.kind].icon}</span>}
                        <Link href={item.href}>
                          <strong>{item.title}</strong>
                          <small>{item.tick && <span aria-hidden>{OPEN_KINDS[item.kind].icon} </span>}{OPEN_KINDS[item.kind].label}{note && ` · ${note}`}</small>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
      <p className="op-back"><Link href="/today">← Today</Link></p>
    </div>
  );
}
