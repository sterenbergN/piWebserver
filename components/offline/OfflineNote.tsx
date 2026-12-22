'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { readTheNews, start, useOfflineStatus } from './outbox';
import './offline.css';

/**
 * The quiet line on pages that work with no signal: what's waiting on this device, and
 * anything that needs the person. Empty, and taking no room, when everything is through.
 */
export default function OfflineNote({ hideAsking }: { /** The journal asks about its open day itself. */ hideAsking?: string }) {
  const s = useOfflineStatus();
  useEffect(() => { start(); }, []);
  const waits = `${s.waiting} waiting`;
  const signIn = <button type="button" className="ofl-btn" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>;
  const asking = s.asking.filter((a) => a.date !== hideAsking);

  return (
    <div className="ofl" aria-live="polite">
      {s.full ? (
        <p className="ofl-line is-warn"><span aria-hidden>⚠️</span><span>This device has no room left, so {waits}. Keep this page open until it’s sent.</span></p>
      ) : s.trouble === 'signed-out' && s.waiting > 0 ? (
        <p className="ofl-line"><span aria-hidden>📥</span><span>Saved on this device, {waits}. Sign in to send {s.waiting === 1 ? 'it' : 'them'}.</span>{signIn}</p>
      ) : s.trouble && s.waiting > 0 ? (
        <p className="ofl-line"><span aria-hidden>📥</span><span>Saved on this device, {waits}</span></p>
      ) : s.trouble && s.account ? (
        <p className="ofl-line"><span aria-hidden>📡</span><span>No connection. This is what was here last.</span></p>
      ) : !s.account && s.others > 0 ? (
        <p className="ofl-line"><span aria-hidden>📥</span><span>{s.others === 1 ? 'A change made here is' : `${s.others} changes made here are`} waiting for {s.others === 1 ? 'its' : 'their'} account to sign in again.</span>{signIn}</p>
      ) : null}
      {asking.map((a) => (
        <p key={a.date} className="ofl-line is-warn">
          <span aria-hidden>📓</span>
          <span>{a.why === 'clash' ? 'A journal day was written on two devices.' : 'A journal entry couldn’t be saved.'}</span>
          <Link className="ofl-btn" href={`/journal?date=${a.date}`}>Have a look</Link>
        </p>
      ))}
      {s.news.length > 0 && (
        <div className="ofl-line">
          <span aria-hidden>ℹ️</span>
          <ul>{s.news.map((n) => <li key={n.id}>{n.text}</li>)}</ul>
          <button type="button" className="ofl-btn" onClick={readTheNews}>OK</button>
        </div>
      )}
    </div>
  );
}
