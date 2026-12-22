'use client';

import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { useSitePopup } from '@/components/SitePopup';
import { useToast } from '@/components/ui/toast';

type State = 'loading' | 'signed-out' | 'error' | { link: string | null };
const linkFor = (key: string | null) => key && `${window.location.origin}/wall/screen#${key}`;

/** Where someone in the household turns the wall screen on, and gets its link. */
export default function WallSetup() {
  const { confirm, popup } = useSitePopup();
  const toast = useToast();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');

  const ask = useCallback(async (action?: 'new' | 'off') => {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/wall', action ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      } : { cache: 'no-store' });
      if (res.status === 401) { setState('signed-out'); return false; }
      const body = await res.json();
      if (!body.success) throw new Error();
      const link = linkFor(body.key);
      setQr(link ? await QRCode.toDataURL(link, { margin: 1, width: 400 }).catch(() => '') : '');
      setState({ link });
      return true;
    } catch {
      setError('That didn’t work. Check your connection and try again.');
      setState((s) => (s === 'loading' ? 'error' : s));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void ask(); }, 0);
    return () => clearTimeout(first);
  }, [ask]);

  const replace = async () => {
    if (!(await confirm({ title: 'Replace the link?', message: 'The old link stops working at once. Open the new one on your tablet or TV.', confirmLabel: 'Replace', danger: true }))) return;
    if (await ask('new')) toast.show('This is the new link. The old one is off.');
  };
  const stop = async () => {
    if (!(await confirm({ title: 'Turn off the wall screen?', message: 'The link stops working, and any screen using it goes blank within a minute or so.', confirmLabel: 'Turn off', danger: true }))) return;
    if (await ask('off')) toast.show('The wall screen is off.');
  };
  const copy = async (link: string) => {
    try { await navigator.clipboard.writeText(link); toast.show('Copied the link.'); } catch { toast.show('Select the link and copy it.'); }
  };
  const link = typeof state === 'object' ? state.link : null;

  return (
    <div className="wset">
      {popup}
      <h1>Wall screen</h1>
      <p className="wset-lead">Put a spare tablet or TV on the wall and let it show the household’s day: the time, dinner and who’s cooking, today’s chores, what’s coming, what’s left to buy, the garden and how the Pi is doing.</p>

      {state === 'loading' && <p className="wset-note" role="status">Loading…</p>}
      {state === 'signed-out' && (
        <div className="wset-card">
          <p>Sign in to turn it on for your household.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in</button>
        </div>
      )}
      {error && <p className="wset-error" role="alert">{error}</p>}
      {state === 'error' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void ask()}>Try again</button>}

      {typeof state === 'object' && !link && (
        <div className="wset-card">
          <p>You get a private link to open on the tablet. It needs no account and can only show, not change, what’s on it. Anyone in your household can turn it off.</p>
          <p>It never shows anything that’s only yours: no exams, wishlists, habits, notes or journal.</p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void ask('new')}>Turn on the wall screen</button>
        </div>
      )}
      {link && (
        <>
          <section className="wset-card" aria-labelledby="wset-link">
            <h2 id="wset-link">Your link</h2>
            {qr && <img className="wset-qr" src={qr} alt="QR code for the link, to scan with the tablet’s camera" />}
            <label className="wset-link">Open this on the tablet or TV<input type="text" readOnly value={link} onFocus={(e) => e.currentTarget.select()} /></label>
            <p>Anyone who has the link can see the screen, without signing in. If it gets out, replace it. It also turns off when someone leaves the household.</p>
            <div className="wset-buttons">
              <button type="button" className="btn btn-primary" onClick={() => void copy(link)}>Copy the link</button>
              <a className="btn btn-secondary" href={link} target="_blank" rel="noreferrer">See it here</a>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void replace()}>Replace the link</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void stop()}>Turn off</button>
            </div>
          </section>
          <section className="wset-card" aria-labelledby="wset-tips">
            <h2 id="wset-tips">Setting up the tablet</h2>
            <ul>
              <li>Scan the code with its camera, then add the page to its home screen and open it from there: it fills the whole screen.</li>
              <li>Tap the page once so it can keep the screen on. If it still goes dark, set the tablet to never lock itself (on an iPad: Settings › Display &amp; Brightness › Auto-Lock › Never) and keep it plugged in.</li>
              <li>It dims from 10 at night to 6:30, and a tap brings the light up for a moment. Without Wi-Fi it keeps the last thing it had, and says from when.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
