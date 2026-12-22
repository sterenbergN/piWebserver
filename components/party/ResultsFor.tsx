'use client';

// On the join form, for someone signed in: whose results these will be, and the choice to stay out
// of the hall of fame. The server ties the seat to the account from the session; this only asks not to.

import { useEffect, useState } from 'react';

const KEY = 'partyAsGuest';

/** This device asked to play as a guest. */
export function playsAsGuest() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export default function ResultsFor() {
  const [username, setUsername] = useState('');
  const [guest, setGuest] = useState(false);
  useEffect(() => {
    setGuest(playsAsGuest());
    fetch('/api/workout/auth', { cache: 'no-store' }).then((r) => r.json())
      .then((d) => { if (d.authenticated && typeof d.user?.username === 'string') setUsername(d.user.username); })
      .catch(() => {});
  }, []);
  if (!username) return null;
  const choose = (on: boolean) => {
    setGuest(on);
    try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  };
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minHeight: 44, margin: '0.25rem 0 0.5rem', fontSize: '0.85rem', color: 'var(--party-text-muted)', cursor: 'pointer' }}>
      <input type="checkbox" checked={guest} onChange={(e) => choose(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />
      <span><strong style={{ color: 'var(--party-text)' }}>Play as a guest</strong><br />{guest ? 'Your name stays out of the hall of fame.' : `Off: results count for ${username} in the hall of fame.`}</span>
    </label>
  );
}
