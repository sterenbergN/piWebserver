'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { localToday, type DateKey } from '@/lib/habits/dates';
import { firstAnswer } from '@/components/today/first-load';
import { add, answersSo, changesHere, flush, keep, known, load as loadPage, onLane, onRetry, PATIENCE_MS } from '@/components/offline/outbox';
import { choresView, type KnownChores } from '@/lib/offline/views';
import { CHORES_CHANGED } from '@/lib/recipes/events';
import { applyChoreAction, ChoreInputError, emptyChoresData, normalizeChoresData, seenNow, type ChoreAction, type ChoresData } from '@/lib/chores/chores';

/** `account`: the signed-in household's list. `device`: signed out, saved in this browser. */
export type ChoresMode = 'loading' | 'account' | 'device' | 'error';
export type Member = { id: string; name: string };
export type HouseholdInfo = { me: string; invite: string | null; members: Member[] };

export const CHORES_DEVICE_KEY = 'chores:device';
/** How often an open page checks for what the rest of the household did. */
const REFRESH_MS = 60_000;

export function readDeviceChores(today: DateKey): ChoresData {
  try {
    return normalizeChoresData(JSON.parse(localStorage.getItem(CHORES_DEVICE_KEY) || 'null'), today);
  } catch {
    return emptyChoresData();
  }
}

function writeDevice(data: ChoresData | null) {
  try {
    if (data) localStorage.setItem(CHORES_DEVICE_KEY, JSON.stringify(data));
    else localStorage.removeItem(CHORES_DEVICE_KEY);
  } catch { /* storage full or blocked: changes last until the page closes */ }
}

function randomId() {
  try { return crypto.randomUUID().slice(0, 13); } catch { return Math.random().toString(36).slice(2, 12); }
}

type Kept = KnownChores<HouseholdInfo | null>;

/** The household's chores from the server. null: it couldn't be reached. */
async function fetchChores(day: DateKey): Promise<Kept | 'signed-out' | null> {
  const answer = await loadPage(`/api/chores?today=${day}`, () => firstAnswer('chores'));
  return answer && answer !== 'signed-out' ? { data: normalizeChoresData(answer.ok.data, day), household: answer.ok.household as HouseholdInfo } : answer;
}

/**
 * The household's chores with instant updates, with or without a connection, the same way
 * useHabits works. The list also refreshes when the page comes back into view and every
 * minute while it's open, so others' changes show up.
 */
export function useChores() {
  const [mode, setMode] = useState<ChoresMode>('loading');
  const [data, setData] = useState<ChoresData>(emptyChoresData);
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  const [today, setToday] = useState<DateKey>(() => localToday());
  const [error, setError] = useState('');
  /** Chores kept on this device from before signing in, offered for import. */
  const [deviceData, setDeviceData] = useState<ChoresData | null>(null);
  const dataRef = useRef(data);
  const modeRef = useRef(mode);

  const commit = (next: ChoresData) => { dataRef.current = next; setData(next); };
  const enter = (next: ChoresMode) => { modeRef.current = next; setMode(next); };

  /** Show the household's chores as this device has them. False if it has none. */
  const showKept = useCallback(() => {
    const kept = known<Kept>('chores');
    if (!kept) return false;
    commit(choresView(kept.data, changesHere()));
    setHousehold(kept.household);
    enter('account');
    return true;
  }, []);

  const load = useCallback(async () => {
    const day = localToday();
    setToday(day);
    const before = answersSo('chores');
    // A slow answer: show what's here meanwhile.
    const slow = setTimeout(() => { if (modeRef.current === 'loading') showKept(); }, PATIENCE_MS);
    const got = await fetchChores(day);
    clearTimeout(slow);
    const local = readDeviceChores(day);
    if (got === 'signed-out' || (!got && !showKept() && local.chores.length)) {
      enter('device');
      commit(local);
    } else if (got) {
      // A change that went through while this was loading brought newer chores back.
      const newer = answersSo('chores') === before ? null : known<Kept>('chores');
      keep('chores', newer ? { ...got, data: newer.data } : got);
      showKept();
      setDeviceData(local.chores.length ? local : null);
    } else if (modeRef.current === 'loading') {
      enter('error');
    }
  }, [showKept]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => onLane('chores', () => { if (modeRef.current === 'account') showKept(); }), [showKept]);
  useEffect(() => onRetry(() => { void load(); }), [load]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible' && modeRef.current === 'account') load(); };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(localToday());
      refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    // A meal ticked on the plan does its chore too.
    window.addEventListener(CHORES_CHANGED, refresh);
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(CHORES_CHANGED, refresh);
      clearInterval(timer);
    };
  }, [load]);

  const dispatch = useCallback((action: ChoreAction): boolean => {
    const before = dataRef.current;
    // Name new things here, so the server's copy matches what's on screen.
    if (action.type === 'save' && !action.chore.id) action = { ...action, newId: action.newId ?? randomId() };
    if ((action.type === 'done' || action.type === 'skip') && !action.entryId) action = { ...action, entryId: randomId() };
    if (action.type === 'done' || action.type === 'skip') action = { ...action, by: household?.me ?? null, seen: seenNow(before, action.id) };
    // Only what they edited is changed: someone may have done it, and moved its date, since.
    if (action.type === 'save' && action.chore.id) {
      const { id } = action.chore;
      action = { ...action, was: action.was ?? before.chores.find((c) => c.id === id) };
    }
    let next: ChoresData;
    try {
      next = applyChoreAction(structuredClone(before), action, today, randomId);
    } catch (e) {
      setError(e instanceof ChoreInputError ? e.message : 'That didn’t work.');
      return false;
    }
    setError('');
    commit(next);

    if (modeRef.current !== 'account') {
      writeDevice(next);
      return true;
    }
    const { type } = action;
    const about = type === 'done' || type === 'skip' || type === 'archive' || type === 'delete' ? action.id : type === 'undo' ? before.log.find((e) => e.id === action.entryId)?.choreId : undefined;
    add({ lane: 'chores', day: today, label: type === 'save' ? action.chore.name : before.chores.find((c) => c.id === about)?.name, body: { action } });
    return true;
  }, [today, household?.me]);

  /** Invite codes, joining and leaving; reloads the list afterwards. */
  const householdOp = useCallback(async (op: 'invite' | 'invite-off' | 'join' | 'leave', code?: string) => {
    // Changes still on this device belong to the household they were made in.
    await flush();
    try {
      const res = await fetch('/api/chores/household', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op, code, today }),
      });
      const body = await res.json().catch(() => ({}));
      if (!body.success) { setError(body.message || 'That didn’t work.'); return false; }
      await load();
      return true;
    } catch {
      setError('Network error. Try again.');
      return false;
    }
  }, [today, load]);

  const importDevice = useCallback(() => {
    if (!deviceData) return;
    if (dispatch({ type: 'import', data: deviceData })) {
      writeDevice(null);
      setDeviceData(null);
    }
  }, [deviceData, dispatch]);

  const dismissDevice = useCallback(() => {
    writeDevice(null);
    setDeviceData(null);
  }, []);

  return { mode, data, household, today, error, clearError: () => setError(''), dispatch, householdOp, deviceData, importDevice, dismissDevice, reload: load };
}
