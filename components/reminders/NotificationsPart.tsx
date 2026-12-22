'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readClock } from '@/lib/agenda/zone';
import { deviceZone, isApple, letGo, lookAtDevice, post, turnOn, type DeviceStatus } from '@/lib/push/client';
import { isQuiet, KIND_INFO, PUSH_KINDS, type PushKind, type ReminderSettings } from '@/lib/push/kinds';
import { askAboutRestsAgain } from '@/lib/push/rest-client';
import type { useSitePopup } from '@/components/SitePopup';

export type DeviceRow = { id: string; name: string; addedAt: string; seenAt: string };
type Confirm = ReturnType<typeof useSitePopup>['confirm'];

const SAVE_AFTER_MS = 500;
const shortDate = (iso: string) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export default function NotificationsPart({ publicKey, settings: saved, devices: listed, confirm }: { publicKey: string; settings: ReminderSettings; devices: DeviceRow[]; confirm: Confirm }) {
  const [devices, setDevices] = useState(listed);
  const [settings, setSettings] = useState(saved);
  const [here, setHere] = useState<{ status: DeviceStatus; id: string | null } | null>(null);
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const look = useCallback(async () => { setApple(isApple()); setHere(await lookAtDevice()); }, []);
  useEffect(() => {
    const first = setTimeout(() => { void look(); }, 0);
    // Back from the phone's settings, perhaps with notifications allowed.
    const back = () => { if (document.visibilityState === 'visible') void look(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(first); document.removeEventListener('visibilitychange', back); };
  }, [look]);

  // ── Settings: shown at once, saved a moment after the last change ──
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; next: ReminderSettings } | null>(null);
  const save = useCallback(async () => {
    if (!waiting.current) return;
    const { timer, next } = waiting.current;
    clearTimeout(timer);
    waiting.current = null;
    try {
      const { body } = await post({ action: 'settings', change: { kinds: next.kinds, quiet: next.quiet }, timeZone: deviceZone() });
      if (!body.success) throw new Error(body.message);
      askAboutRestsAgain();
      setError('');
      if (!waiting.current) setSettings(body.settings);
    } catch (e) {
      setError((e instanceof Error && e.message) || 'That change wasn’t saved. Try again.');
    }
  }, []);
  useEffect(() => () => { void save(); }, [save]); // leaving straight after a change still saves it
  const change = (next: ReminderSettings) => {
    setSettings(next);
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = { next, timer: setTimeout(() => { void save(); }, SAVE_AFTER_MS) };
  };
  const setKind = (kind: PushKind, part: { on?: boolean; at?: string }) => change({ ...settings, kinds: { ...settings.kinds, [kind]: { ...settings.kinds[kind], ...part } } });
  const setQuiet = (part: Partial<ReminderSettings['quiet']>) => change({ ...settings, quiet: { ...settings.quiet, ...part } });

  // ── Devices ──
  const act = async (name: string, run: () => Promise<string | void>) => {
    setBusy(name); setNote(''); setError('');
    try {
      setNote((await run()) || '');
    } catch (e) {
      setError((e instanceof Error && e.message) || 'That didn’t work. Try again.');
    } finally {
      setBusy('');
    }
  };
  const refresh = async () => {
    const res = await fetch('/api/push', { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (body.success) setDevices(body.devices);
  };

  const on = () => act('on', async () => {
    const { status, message } = await turnOn(publicKey);
    if (message) throw new Error(message);
    if (status !== 'on') { setHere({ status, id: null }); return; }
    await refresh();
    await look();
    return 'Notifications are on for this device. Send yourself a test to see one.';
  });
  const test = (device: DeviceRow) => act(`test ${device.id}`, async () => {
    const { body } = await post({ action: 'test', id: device.id });
    if (body.devices) setDevices(body.devices);
    if (!body.success) throw new Error(body.message);
    return `Sent to ${device.name}.`;
  });
  const remove = async (device: DeviceRow) => {
    const mine = device.id === here?.id;
    if (!mine && !(await confirm({ title: `Remove ${device.name}?`, message: 'It stops getting notifications. You can turn them on again from that device.', confirmLabel: 'Remove', danger: true }))) return;
    await act(`remove ${device.id}`, async () => {
      const { body } = await post({ action: 'remove', id: device.id });
      if (!body.success) throw new Error(body.message);
      setDevices(body.devices);
      if (mine) { await letGo(); await look(); }
      return mine ? 'Notifications are off for this device.' : `${device.name} is off.`;
    });
  };

  const listedHere = !!here?.id && devices.some((d) => d.id === here.id);
  const isOn = here?.status === 'on' && listedHere;

  return (
    <section aria-labelledby="rmd-notifications">
      <h2 id="rmd-notifications">Notifications</h2>

      <div className="rmd-card">
        <h3>This device</h3>
        {!here && <p role="status">Checking…</p>}
        {here && isOn && <p>✅ Notifications are on here.</p>}
        {(here?.status === 'off' || (here?.status === 'on' && !listedHere)) && (
          <>
            <p>Your {apple ? 'phone or tablet' : 'device'} will ask whether to allow them.</p>
            <button type="button" className="btn btn-primary" disabled={!!busy} onClick={on}>{busy === 'on' ? 'Turning on…' : 'Turn on for this device'}</button>
          </>
        )}
        {here?.status === 'needs-home-screen' && (
          <>
            <p>On an iPhone or iPad, notifications only work once the site is on your home screen:</p>
            <ol className="rmd-steps">
              <li>On this page, tap <strong>Share</strong> in Safari (the square with an arrow).</li>
              <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
              <li>Open the site from its new icon and sign in.</li>
              <li>Come back to Reminders there, and turn them on.</li>
            </ol>
          </>
        )}
        {here?.status === 'denied' && (
          <>
            <p>Notifications were turned down on this device, so the site isn’t allowed to ask again. To allow them:</p>
            <ol className="rmd-steps">
              {apple ? (
                <><li>Open your phone’s <strong>Settings</strong>, then <strong>Notifications</strong>.</li><li>Find this site by the name of its icon, and switch on <strong>Allow Notifications</strong>.</li></>
              ) : (
                <><li>Tap or click the icon at the left of the web address.</li><li>Under <strong>Notifications</strong> (it may be in <strong>Permissions</strong>), choose <strong>Allow</strong>.</li></>
              )}
              <li>Come back to this page.</li>
            </ol>
          </>
        )}
        {here?.status === 'unsupported' && <p>{apple ? 'Notifications need iOS 16.4 or newer. Update in Settings › General › Software Update. If you opened this from the icon of one part of the site, such as Workout, open this page in Safari and add it to your home screen instead.' : 'This browser can’t get notifications from websites. Try Chrome, Edge, Firefox or Safari.'}</p>}
        {here?.status === 'no-worker' && <p>The site isn’t fully set up in this browser yet. Reload the page and try again. (A copy of the site run for development can’t send notifications.)</p>}
        <div aria-live="polite">
          {note && <p className="rmd-ok">{note}</p>}
          {error && <p className="rmd-error">{error}</p>}
        </div>
      </div>

      {devices.length > 0 && (
        <div className="rmd-card">
          <h3>Your devices</h3>
          <ul className="rmd-list">
            {devices.map((d) => (
              <li key={d.id}>
                <div className="rmd-name">
                  <strong>{d.name}{d.id === here?.id ? ' (this one)' : ''}</strong>
                  <small>Last used {shortDate(d.seenAt)}</small>
                </div>
                <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => void test(d)} aria-label={`Send a test to ${d.name}`}>{busy === `test ${d.id}` ? 'Sending…' : 'Test'}</button>
                <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => void remove(d)} aria-label={d.id === here?.id ? 'Turn off notifications on this device' : `Remove ${d.name}`}>{d.id === here?.id ? 'Turn off' : 'Remove'}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rmd-card">
        <h3>What to tell you</h3>
        <p>{devices.length ? 'On all your devices. ' : 'These start once a device is turned on. '}At most one of each a day, and nothing when there’s nothing to do.</p>
        <ul className="rmd-list">
          {PUSH_KINDS.map((kind) => {
            const info = KIND_INFO[kind];
            const { on: wanted, at } = settings.kinds[kind];
            const minutes = readClock(at);
            return (
              <li key={kind}>
                <label className="rmd-kind">
                  <input type="checkbox" role="switch" className="switch" checked={wanted} onChange={(e) => setKind(kind, { on: e.target.checked })} />
                  <span className="rmd-name"><strong><span aria-hidden>{info.icon}</span> {info.label}</strong><small>{info.note}</small></span>
                </label>
                {at !== undefined && wanted && <input type="time" className="rmd-time" value={at} aria-label={`${info.label}: time`} onChange={(e) => { if (e.target.value) setKind(kind, { at: e.target.value }); }} />}
                {wanted && minutes !== null && isQuiet(minutes, settings.quiet) && <p className="rmd-warn">That’s in your quiet hours, so it won’t be sent.</p>}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="rmd-card">
        <h3>Quiet hours</h3>
        <ul className="rmd-list">
          <li>
            <label className="rmd-kind">
              <input type="checkbox" role="switch" className="switch" checked={settings.quiet.on} onChange={(e) => setQuiet({ on: e.target.checked })} />
              <span className="rmd-name"><strong><span aria-hidden>🌙</span> Keep quiet at night</strong><small>Replies wait until morning. The rest timer still comes.</small></span>
            </label>
            {settings.quiet.on && (
              <div className="rmd-between">
                <input type="time" className="rmd-time" value={settings.quiet.from} aria-label="Quiet from" onChange={(e) => { if (e.target.value) setQuiet({ from: e.target.value }); }} />
                <span>to</span>
                <input type="time" className="rmd-time" value={settings.quiet.to} aria-label="Quiet until" onChange={(e) => { if (e.target.value) setQuiet({ to: e.target.value }); }} />
              </div>
            )}
          </li>
        </ul>
        {settings.timeZone && <p className="rmd-note">Times are for {settings.timeZone.replaceAll('_', ' ')}. They follow your device when you travel.</p>}
      </div>
    </section>
  );
}
