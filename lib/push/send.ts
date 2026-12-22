import { isPushEndpoint, type PushAddress } from './address';
import { pushKeys, pushSubject } from './keys';
import { loadState, updateState } from './store';

export type PushMessage = {
  title: string;
  body: string;
  /** A page on this site to open when it's tapped. */
  url: string;
  /** A newer message with the same tag takes the older one's place. */
  tag: string;
  /** How many things are open today, for the number on the app's icon. Left out: leave the number alone. */
  badge?: number;
};
export type SendOptions = { /** How long the push service keeps trying a phone that's off, in seconds. */ ttl: number; urgent?: boolean };
/** Sends one message to one device and answers with the push service's status. Tests swap in their own. */
export type PushSender = (to: PushAddress, message: PushMessage, options: SendOptions) => Promise<number>;

const TIMEOUT_MS = 10_000;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** What goes over the wire. Push services take about 4 KB, so long names are cut. */
export const payloadOf = (m: PushMessage) => JSON.stringify({ ...m, title: clip(m.title, 100), body: clip(m.body, 300) });

export const sendWebPush: PushSender = async (to, message, { ttl, urgent }) => {
  // Checked when it was saved; checked again here, right before the server calls it.
  if (!isPushEndpoint(to.endpoint)) throw new Error('Not a push address');
  const { generateRequestDetails } = await import('web-push');
  const details = generateRequestDetails(to, payloadOf(message), {
    vapidDetails: { subject: pushSubject(), ...(await pushKeys()) },
    TTL: ttl,
    urgency: urgent ? 'high' : 'normal',
  });
  // web-push only encrypts and signs. Sending it here means a limit on the whole exchange, and no redirects.
  const headers = Object.fromEntries(Object.entries(details.headers).filter(([name]) => name !== 'Content-Length').map(([name, value]) => [name, String(value)]));
  const response = await fetch(details.endpoint, { method: 'POST', headers, body: new Uint8Array(details.body), redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  await response.body?.cancel().catch(() => {});
  return response.status;
};

export type SendResult = { sent: number; gone: number; failed: number };

/** Send to all of an account's devices, or just one. A device the push service no longer knows is forgotten. */
export async function sendToAccount(userId: string, message: PushMessage, options: SendOptions & { deviceId?: string }, send: PushSender = sendWebPush): Promise<SendResult> {
  const { deviceId, ...how } = options;
  const devices = (await loadState(userId)).devices.filter((d) => !deviceId || d.id === deviceId);
  const result: SendResult = { sent: 0, gone: 0, failed: 0 };
  const gone = new Set<string>();
  await Promise.all(devices.map(async (device) => {
    try {
      const status = await send({ endpoint: device.endpoint, keys: device.keys }, message, how);
      if (status === 404 || status === 410) { gone.add(device.id); result.gone++; }
      else if (status >= 200 && status < 300) result.sent++;
      else {
        result.failed++;
        // The service and the status only: the rest of the address is the device's secret.
        console.error(`Notifications: ${new URL(device.endpoint).hostname} answered ${status}`);
      }
    } catch (error) {
      result.failed++;
      console.error(`Notifications: couldn't reach ${new URL(device.endpoint).hostname}: ${error instanceof Error ? error.name : 'error'}`);
    }
  }));
  if (gone.size) await updateState(userId, (state) => { state.devices = state.devices.filter((d) => !gone.has(d.id)); });
  return result;
}
