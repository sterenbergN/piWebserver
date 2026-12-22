// The workout page's side of "rest's up" (lib/push/rest.ts on the server): says when a
// rest ends, when the page goes off screen or comes back, and when the rest is over.

let wanted = true; // until the server says this account doesn't want these
let seq = 0;
let page = '';

function tell(update: { inMs?: number; visible?: boolean }) {
  page ||= Math.random().toString(36).slice(2, 12);
  // Later requests carry a higher number, so one that arrives late can't undo a newer one.
  seq = Math.max(seq + 1, Date.now());
  fetch('/api/push/rest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page, seq, ...update }),
    keepalive: true, // still sent while the phone is putting the page away
  }).then((r) => (r.ok ? r.json() : null)).then((body) => { if (body?.on === false) wanted = false; }, () => { /* the page's own beep still works */ });
}

/** Watch one rest, ending at `due`. The returned function calls it off (changed, skipped, finished). */
export function watchRest(due: number): (() => void) | undefined {
  if (!wanted || due <= Date.now()) return undefined;
  const say = () => { if (wanted && due > Date.now()) tell({ inMs: due - Date.now(), visible: document.visibilityState === 'visible' }); };
  say();
  document.addEventListener('visibilitychange', say);
  return () => {
    document.removeEventListener('visibilitychange', say);
    if (wanted && due > Date.now()) tell({});
  };
}

/** The choice may have changed (the Reminders page saved it): ask the server again next rest. */
export const askAboutRestsAgain = () => { wanted = true; };
