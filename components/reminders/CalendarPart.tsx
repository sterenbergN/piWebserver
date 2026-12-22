'use client';

import { useCallback, useEffect, useState } from 'react';
import type { useSitePopup } from '@/components/SitePopup';
import { CALENDAR_PARTS, PART_LABEL, type CalendarChoices, type CalendarPart as Part } from '@/lib/calendar/choices';
import { deviceZone } from '@/lib/push/client';

type Feed = { address: string | null; include: CalendarChoices };
type Confirm = ReturnType<typeof useSitePopup>['confirm'];

/** A private address their own calendar app can follow. */
export default function CalendarPart({ confirm }: { confirm: Confirm }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const ask = useCallback(async (change?: object) => {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/calendar', change ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) } : { cache: 'no-store' });
      const body = await res.json();
      if (!body.success) throw new Error(body.message);
      setFeed({ address: body.address, include: body.include });
      return true;
    } catch (e) {
      setError((e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError) && e.message) || 'That didn’t work. Check your connection and try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void ask(); }, 0);
    return () => clearTimeout(first);
  }, [ask]);

  const make = async () => { setNote(''); await ask({ action: 'new', timeZone: deviceZone() }); };
  const replace = async () => {
    if (!(await confirm({ title: 'Replace the address?', message: 'The old address stops working at once. Calendars that use it stop updating until you add the new one.', confirmLabel: 'Replace', danger: true }))) return;
    if (await ask({ action: 'new', timeZone: deviceZone() })) setNote('This is your new address. Add it to your calendars again.');
  };
  const stop = async () => {
    if (!(await confirm({ title: 'Turn off the calendar?', message: 'The address stops working. Calendars that use it stop updating, and you can remove it from them.', confirmLabel: 'Turn off', danger: true }))) return;
    if (await ask({ action: 'off' })) setNote('Your calendar address is off.');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(feed!.address!); setNote('Copied.'); } catch { setNote('Select the address and copy it.'); }
  };
  const include = async (part: Part, on: boolean) => {
    const before = feed!;
    setFeed({ ...before, include: { ...before.include, [part]: on } });
    if (!(await ask({ action: 'include', include: { [part]: on } }))) setFeed(before);
  };

  return (
    <section aria-labelledby="rmd-calendar">
      <h2 id="rmd-calendar">Calendar</h2>
      <div className="rmd-card">
        {!feed && !error && <p role="status">Loading…</p>}
        {!feed && error && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void ask()}>Try again</button>}
        {feed && !feed.address && (
          <>
            <p>See your chores, meals and exams beside everything else in Apple, Google or Outlook Calendar. You get a private address to add there, and it keeps itself up to date.</p>
            <p className="rmd-warn">Anyone who has the address can see what’s in it, without signing in. Share it only with people who may.</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void make()}>Make my calendar address</button>
          </>
        )}
        {feed?.address && (
          <>
            <label className="rmd-address">Your private address<input type="text" readOnly value={feed.address} onFocus={(e) => e.currentTarget.select()} /></label>
            <p className="rmd-warn">Anyone who has this address can see what’s in it, without signing in. If it gets out, replace it.</p>
            <div className="rmd-buttons">
              <a className="btn btn-primary" href={feed.address.replace(/^https?:/, 'webcal:')}>Add to iPhone or Mac</a>
              <button type="button" className="btn btn-secondary" onClick={() => void copy()}>Copy the address</button>
            </div>
            <details>
              <summary>Google Calendar</summary>
              <ol className="rmd-steps">
                <li>Copy the address above.</li>
                <li>On a computer, open Google Calendar. (Its phone app can’t add one, but shows it afterwards.)</li>
                <li>Beside <strong>Other calendars</strong>, click <strong>+</strong>, then <strong>From URL</strong>.</li>
                <li>Paste the address and click <strong>Add calendar</strong>.</li>
              </ol>
              <p>Google decides when it looks for changes, so they can take most of a day to show.</p>
            </details>
            <h3>What’s in it</h3>
            <ul className="rmd-list">
              {CALENDAR_PARTS.map((part) => (
                <li key={part}>
                  <label className="rmd-kind">
                    <input type="checkbox" role="switch" className="switch" checked={feed.include[part]} disabled={busy} onChange={(e) => void include(part, e.target.checked)} />
                    <span className="rmd-name"><strong><span aria-hidden>{PART_LABEL[part].icon}</span> {PART_LABEL[part].label}</strong><small>{PART_LABEL[part].note}</small></span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="rmd-buttons">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void replace()}>Replace the address</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void stop()}>Turn off</button>
            </div>
          </>
        )}
        <div aria-live="polite">
          {note && <p className="rmd-ok">{note}</p>}
          {error && <p className="rmd-error">{error}</p>}
        </div>
      </div>
    </section>
  );
}
