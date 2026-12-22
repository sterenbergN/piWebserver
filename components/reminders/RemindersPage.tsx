'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSitePopup } from '@/components/SitePopup';
import type { ReminderSettings } from '@/lib/push/kinds';
import CalendarPart from './CalendarPart';
import NotificationsPart, { type DeviceRow } from './NotificationsPart';
import './reminders.css';

type Loaded = { publicKey: string; settings: ReminderSettings; devices: DeviceRow[] };

/** The site reaching out: notifications on their phones, and their days in their calendar. */
export default function RemindersPage() {
  const { confirm, popup } = useSitePopup();
  const [state, setState] = useState<'loading' | 'signed-out' | 'error' | Loaded>('loading');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/push', { cache: 'no-store' });
      if (res.status === 401) { setState('signed-out'); return; }
      const body = await res.json();
      if (!body.success) throw new Error();
      setState({ publicKey: body.publicKey, settings: body.settings, devices: body.devices });
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(first);
  }, [load]);

  return (
    <div className="rmd">
      <h1>Reminders</h1>
      <p className="rmd-lead">The site can tell you when something’s due, and put your days in the calendar you already use.</p>
      {state === 'loading' && <p className="rmd-note" role="status">Loading…</p>}
      {state === 'error' && (
        <div className="rmd-card rmd-center">
          <p>Your reminders couldn’t be loaded.</p>
          <button type="button" className="btn btn-secondary" onClick={() => { setState('loading'); void load(); }}>Try again</button>
        </div>
      )}
      {state === 'signed-out' && (
        <div className="rmd-card rmd-center">
          <p>Sign in to set up your reminders.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
        </div>
      )}
      {typeof state === 'object' && (
        <>
          <NotificationsPart {...state} confirm={confirm} />
          <CalendarPart confirm={confirm} />
        </>
      )}
      {popup}
    </div>
  );
}
