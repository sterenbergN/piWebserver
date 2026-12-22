import fs from 'fs/promises';
import path from 'path';
import { readJson, updateJson, withLock } from '@/lib/json-store';
import { deviceIdOf, readPushAddress, type PushAddress } from './address';
import { changeSettings, PUSH_KINDS, readSettings, type PushKind, type ReminderSettings } from './kinds';
import { updateSecretJson } from './secret-file';

// Two files per account:
//   .data/reminders/<id>.json    which kinds, when, quiet hours, time zone. Backed up and exported.
//   .data/push/users/<id>.json   its devices' push addresses and what's been sent. Anyone holding
//                                these with the site's push keys could message the phones, so the
//                                whole .data/push folder stays out of backups and exports.

export const PUSH_FOLDER = '.data/push/';
export const MAX_DEVICES = 10;
const MAX_DROPS = 30;
const DROP_KEPT_MS = 36 * 3_600_000;

export type Device = PushAddress & { id: string; name: string; addedAt: string; /** Last time the site was opened on it. */ seenAt: string };
export type PriceDrop = { title: string; from: number; to: number; currency: string; at: string };
export type PushState = {
  devices: Device[];
  /** The day each kind last went out (or was looked at and had nothing to say), so a restart can't repeat it. */
  sent: Partial<Record<PushKind, string>>;
  /** Replies up to here have been announced. */
  repliesUpTo: string;
  /** Price drops waiting for the time they're sent at. */
  drops: PriceDrop[];
};

const isId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const checked = (userId: string) => { if (!isId(userId)) throw new Error('Invalid account'); return userId; };
const usersDir = () => path.join(process.cwd(), '.data', 'push', 'users');
const stateFile = (userId: string) => path.join(usersDir(), `${checked(userId)}.json`);
export const settingsFile = (userId: string) => path.join(process.cwd(), '.data', 'reminders', `${checked(userId)}.json`);

// ── Settings ─────────────────────────────────────────────────────────────────

export const loadSettings = async (userId: string) => readSettings(await readJson<unknown>(settingsFile(userId), null));

/** Change some settings, or the time zone their device reports. */
export function saveSettings(userId: string, change: unknown, timeZone?: unknown): Promise<ReminderSettings> {
  return updateJson<Partial<ReminderSettings>, ReminderSettings>(settingsFile(userId), {}, (stored) => {
    const current = readSettings(stored);
    const next = changeSettings(current, change);
    // Another account's or a bad zone never gets here: it's read again, and kept only if it's real.
    next.timeZone = readSettings({ timeZone }).timeZone ?? current.timeZone;
    Object.assign(stored, next);
    return next;
  });
}

// ── Devices ──────────────────────────────────────────────────────────────────

const emptyState = (): PushState => ({ devices: [], sent: {}, repliesUpTo: '', drops: [] });
const iso = (value: unknown) => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : '');

function readState(value: unknown): PushState {
  const raw = value && typeof value === 'object' ? (value as Partial<PushState>) : {};
  const sent = raw.sent && typeof raw.sent === 'object' ? raw.sent : {};
  return {
    devices: (Array.isArray(raw.devices) ? raw.devices : []).flatMap((d): Device[] => {
      const address = readPushAddress(d);
      return address ? [{ ...address, id: deviceIdOf(address.endpoint), name: cleanName(d.name), addedAt: iso(d.addedAt), seenAt: iso(d.seenAt) }] : [];
    }).slice(0, MAX_DEVICES),
    sent: Object.fromEntries(PUSH_KINDS.flatMap((k) => (typeof sent[k] === 'string' ? [[k, sent[k]]] : []))),
    repliesUpTo: iso(raw.repliesUpTo),
    drops: (Array.isArray(raw.drops) ? raw.drops : []).filter((d) => d && typeof d.title === 'string' && Number.isFinite(d.from) && Number.isFinite(d.to) && iso(d.at)),
  };
}

const cleanName = (value: unknown) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40) : '') || 'A device';

export const loadState = async (userId: string) => readState(await readJson<unknown>(stateFile(userId), null));

/** Read, change and save. Return `false` from the change to leave the file as it was. */
export function updateState<R>(userId: string, change: (state: PushState) => R): Promise<R> {
  return updateSecretJson<Partial<PushState>, R>(stateFile(userId), {}, (stored) => {
    const next = readState(stored);
    const result = change(next);
    Object.assign(stored, next);
    return result;
  });
}

/** Accounts with a device file. */
export async function accountsWithDevices(): Promise<string[]> {
  const names = await fs.readdir(usersDir()).catch(() => [] as string[]);
  return names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).filter(isId);
}

export class PushInputError extends Error {}

/** Turn a device on for an account. It leaves any other account it was on: one phone, one person's notifications. */
export async function addDevice(userId: string, subscription: unknown, name: unknown, now = new Date()): Promise<Device> {
  const address = readPushAddress(subscription);
  if (!address) throw new PushInputError('This browser’s notifications don’t come from a service the site knows.');
  const id = deviceIdOf(address.endpoint);
  await removeDeviceEverywhere(id, userId);
  return updateState(userId, (state) => {
    const existing = state.devices.find((d) => d.id === id);
    if (!existing && state.devices.length >= MAX_DEVICES) throw new PushInputError(`That’s ${MAX_DEVICES} devices already. Remove one you don’t use first.`);
    const at = now.toISOString();
    const device: Device = { ...address, id, name: cleanName(name), addedAt: existing?.addedAt || at, seenAt: at };
    // Answers from before anyone asked to hear about them aren't news now.
    if (!state.devices.length) state.repliesUpTo = at;
    state.devices = [...state.devices.filter((d) => d.id !== id), device];
    return device;
  });
}

/**
 * A device opened the site. `cookieId` is the device this browser was when it was turned
 * on: if its address has changed since (browsers renew them), the new one takes its place.
 * Null when the account doesn't have this device any more, so the browser should let go too.
 */
export async function seeDevice(userId: string, subscription: unknown, cookieId: string | undefined, now = new Date()): Promise<Device | null> {
  const address = readPushAddress(subscription);
  if (!address) return null;
  const id = deviceIdOf(address.endpoint);
  if (!(await loadState(userId)).devices.some((d) => d.id === id || d.id === cookieId)) return null;
  return (await updateState<Device | false>(userId, (state) => {
    const device = state.devices.find((d) => d.id === id) ?? state.devices.find((d) => d.id === cookieId);
    if (!device) return false;
    Object.assign(device, address, { id, seenAt: now.toISOString() });
    return device;
  })) || null;
}

export async function removeDevice(userId: string, id: string): Promise<boolean> {
  if (!(await loadState(userId)).devices.some((d) => d.id === id)) return false;
  return updateState(userId, (state) => {
    const before = state.devices.length;
    state.devices = state.devices.filter((d) => d.id !== id);
    return state.devices.length < before;
  });
}

/** Take a device off every account (but `except`): it was signed out, or someone else has signed in on it. */
export async function removeDeviceEverywhere(id: string, except?: string) {
  for (const userId of await accountsWithDevices()) {
    if (userId === except) continue;
    // One account's damaged file doesn't keep another's phone buzzing.
    await removeDevice(userId, id).catch((error) => console.error('Notifications: couldn’t take a device off an account:', error instanceof Error ? error.message : 'unknown error'));
  }
}

/** An account was deleted: its devices and settings go. */
export async function deletePushAccount(userId: string) {
  for (const file of [stateFile(userId), settingsFile(userId)]) await withLock(file, () => fs.rm(file, { force: true }));
}

/** The daily price check found these cheaper: kept until the time they're sent, if they asked for that. */
export async function notePriceDrops(userId: string, drops: Omit<PriceDrop, 'at'>[], now = new Date()) {
  if (!drops.length || !(await loadSettings(userId)).kinds.prices.on || !(await loadState(userId)).devices.length) return;
  await updateState(userId, (state) => {
    const oldest = now.getTime() - DROP_KEPT_MS;
    const fresh = state.drops.filter((d) => Date.parse(d.at) > oldest && !drops.some((n) => n.title === d.title));
    state.drops = [...fresh, ...drops.map((d) => ({ ...d, title: d.title.slice(0, 120), at: now.toISOString() }))].slice(-MAX_DROPS);
  });
}
