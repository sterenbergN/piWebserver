'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import WorkLogDay from '@/components/worklog/WorkLogDay';
import { isDateKey, localToday } from '@/lib/habits/dates';

/** The work log, a day at a time (?date=YYYY-MM-DD, today when it's left off). */
export default function WorkLogPage() {
  // Not known on the server: the day comes from the address or this device's clock, after the first render.
  const [date, setDate] = useState('');

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('date');
    setDate(isDateKey(asked) ? asked : localToday());
    const onPop = () => {
      const again = new URLSearchParams(window.location.search).get('date');
      setDate(isDateKey(again) ? again : localToday());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((next: string) => {
    setDate(next);
    window.history.pushState(null, '', next === localToday() ? '/worklog' : `/worklog?date=${next}`);
  }, []);

  return (
    <div className="wl-page animate-fade-in">
      <header className="wl-page-head">
        <h1><span aria-hidden>🗂️</span> Work log</h1>
        <p>Write the day’s to-dos first thing, tick them off or strike them through, and note what you do as you go, by hand in Notes. It’s read as text here, with the time of each entry.</p>
      </header>
      {date && <WorkLogDay date={date} onDate={go} />}
      <p className="wl-quiet" style={{ textAlign: 'center' }}>The pages are in the Work log notebook in <Link href="/notes">Notes</Link>.</p>
    </div>
  );
}
