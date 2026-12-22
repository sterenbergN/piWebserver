import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { pushKeys } from '@/lib/push/keys';
import { sendToAccount } from '@/lib/push/send';
import { testMessage } from '@/lib/push/messages';
import { addDevice, loadSettings, loadState, PushInputError, removeDevice, saveSettings, seeDevice, type Device } from '@/lib/push/store';
import { rememberThisDevice, thisDeviceId } from '@/lib/push/this-device';
import { createLimiter } from '@/lib/security/rate-limit';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';

// The signed-in account's notifications: which kinds, when, and on which devices. The
// devices' push addresses are never sent back, only a fingerprint a browser can match
// against its own.

export const dynamic = 'force-dynamic';
const PRIVATE = { 'Cache-Control': 'no-store, private' };
const tests = createLimiter({ max: 6, windowMs: 60_000 });

const listed = ({ id, name, addedAt, seenAt }: Device) => ({ id, name, addedAt, seenAt });

async function view(userId: string) {
  const [settings, state] = await Promise.all([loadSettings(userId), loadState(userId)]);
  return { settings, devices: state.devices.map(listed) };
}

export async function GET() {
  try {
    const userId = await requireWorkoutUserId();
    const [{ publicKey }, mine] = await Promise.all([pushKeys(), view(userId)]);
    return NextResponse.json({ success: true, publicKey, ...mine }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Load notifications failed');
  }
}

/**
 * `on` turns this browser on, `seen` says it opened the site (answering whether it's still on),
 * `settings` changes kinds and quiet hours, `test` sends one device a message, `remove` takes one off.
 */
export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const jar = await cookies();
    const id = typeof body.id === 'string' ? body.id : '';
    switch (body.action) {
      case 'on': {
        const device = await addDevice(userId, body.subscription, body.name);
        await saveSettings(userId, null, body.timeZone);
        rememberThisDevice(jar, device.id);
        break;
      }
      case 'seen': {
        const device = await seeDevice(userId, body.subscription, thisDeviceId(jar));
        if (device) {
          rememberThisDevice(jar, device.id);
          // Travelling moves the reminders with them.
          if ((await loadSettings(userId)).timeZone !== body.timeZone) await saveSettings(userId, null, body.timeZone);
        }
        return NextResponse.json({ success: true, on: !!device }, { headers: PRIVATE });
      }
      case 'settings':
        await saveSettings(userId, body.change, body.timeZone);
        break;
      case 'test': {
        if (!(await loadState(userId)).devices.some((d) => d.id === id)) throw new ApiError(404, 'That device isn’t on the list any more.');
        const wait = tests.retryAfter(userId);
        if (wait) throw new ApiError(429, `That’s a lot of tests. Try again in ${wait} seconds.`);
        tests.hit(userId);
        const { sent, gone } = await sendToAccount(userId, testMessage(), { ttl: 60, deviceId: id });
        const problem = gone ? 'That device has stopped taking notifications, so it’s been taken off. Turn it on again there.' : sent ? '' : 'The message couldn’t be sent just now. Try again in a minute.';
        return NextResponse.json({ success: !problem, message: problem, ...(await view(userId)) }, { headers: PRIVATE });
      }
      case 'remove':
        await removeDevice(userId, id);
        break;
      default:
        throw new ApiError(400, 'Unknown change');
    }
    return NextResponse.json({ success: true, ...(await view(userId)) }, { headers: PRIVATE });
  } catch (error) {
    if (error instanceof PushInputError) return handleApiError(new ApiError(400, error.message));
    return handleApiError(error, 'Save notifications failed');
  }
}
