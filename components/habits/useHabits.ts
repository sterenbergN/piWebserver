'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays, localDayOf, localToday, type DateKey } from '@/lib/habits/dates';
import { applyHabitAction, EDIT_WINDOW_DAYS, emptyHabitsData, HabitInputError, isActive, normalizeHabitsData, type HabitAction, type HabitLink, type HabitsData } from '@/lib/habits/habits';
import { readDeviceAttempts } from '@/components/daily/useDaily';
import { firstAnswer } from '@/components/today/first-load';
import { useCatchUpDue } from './catchUp';
import { add, answersSo, changesHere, keep, known, load as loadPage, onLane, onRetry, PATIENCE_MS } from '@/components/offline/outbox';
import { habitsView } from '@/lib/offline/views';

/** `account`: saved to the signed-in account. `device`: signed out, saved in this browser. */
export type HabitsMode = 'loading' | 'account' | 'device' | 'error';

const DEVICE_KEY = 'habits:device';

function readDevice(today: DateKey): HabitsData {
  try {
    return normalizeHabitsData(JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null'), today);
  } catch {
    return emptyHabitsData();
  }
}

function writeDevice(data: HabitsData | null) {
  try {
    if (data) localStorage.setItem(DEVICE_KEY, JSON.stringify(data));
    else localStorage.removeItem(DEVICE_KEY);
  } catch { /* storage full or blocked: changes last until the page closes */ }
}

function randomId() {
  try { return crypto.randomUUID().slice(0, 13); } catch { return Math.random().toString(36).slice(2, 12); }
}

/** The account's habits from the server. null: it couldn't be reached. */
async function fetchHabits(day: DateKey): Promise<HabitsData | 'signed-out' | null> {
  const answer = await loadPage(`/api/habits?today=${day}`, () => firstAnswer('habits'));
  return answer && answer !== 'signed-out' ? normalizeHabitsData(answer.ok.data, day) : answer;
}

/**
 * Habit data with instant updates, with or without a connection. What's shown is what the
 * server last said with this device's unsent changes on top (the same reducer the server
 * runs); a change joins the queue in components/offline/outbox.ts and goes out from there.
 */
export function useHabits() {
  const [mode, setMode] = useState<HabitsMode>('loading');
  const [data, setData] = useState<HabitsData>(emptyHabitsData);
  const [today, setToday] = useState<DateKey>(() => localToday());
  const [error, setError] = useState('');
  /** Habits kept on this device from before signing in, offered for import. */
  const [deviceData, setDeviceData] = useState<HabitsData | null>(null);
  const dataRef = useRef(data);
  const modeRef = useRef(mode);

  const commit = (next: HabitsData) => { dataRef.current = next; setData(next); };
  const enter = (next: HabitsMode) => { modeRef.current = next; setMode(next); };

  /** Show the account's habits as this device has them. False if it has none. */
  const showKept = useCallback(() => {
    const kept = known<HabitsData>('habits');
    if (!kept) return false;
    commit(habitsView(kept, changesHere()));
    enter('account');
    return true;
  }, []);

  const load = useCallback(async () => {
    const day = localToday();
    setToday(day);
    const before = answersSo('habits');
    // A slow answer: show what's here meanwhile.
    const slow = setTimeout(() => { if (modeRef.current === 'loading') showKept(); }, PATIENCE_MS);
    const got = await fetchHabits(day);
    clearTimeout(slow);
    const local = readDevice(day);
    if (got === 'signed-out' || (!got && !showKept() && local.habits.length)) {
      enter('device');
      commit(local);
    } else if (got) {
      // A change that went through while this was loading brought newer data back.
      if (answersSo('habits') === before) keep('habits', got);
      showKept();
      setDeviceData(local.habits.length ? local : null);
    } else if (modeRef.current === 'loading') {
      enter('error');
    }
  }, [showKept]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => onLane('habits', () => { if (modeRef.current === 'account') showKept(); }), [showKept]);
  useEffect(() => onRetry(() => { void load(); }), [load]);

  // Past midnight with the page still open, move on to the new day.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setToday(localToday()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const dispatch = useCallback((action: HabitAction): boolean => {
    if (action.type === 'save' && !action.habit.id) action = { ...action, newId: action.newId ?? randomId() };
    const before = dataRef.current;
    let next: HabitsData;
    try {
      next = applyHabitAction(structuredClone(before), action, today, randomId);
    } catch (e) {
      setError(e instanceof HabitInputError ? e.message : 'That didn’t work.');
      return false;
    }
    setError('');
    commit(next);

    if (modeRef.current !== 'account') {
      writeDevice(next);
      return true;
    }
    const { type } = action;
    const about = type === 'log' ? action.habitId : type === 'save' ? action.habit.id : type === 'archive' || type === 'delete' || type === 'move' ? action.id : undefined;
    add({
      lane: 'habits',
      day: today,
      label: type === 'save' ? action.habit.name : before.habits.find((h) => h.id === about)?.name,
      // Tapping a count up five times is one change, not five.
      ...(type === 'log' ? { key: `log:${action.habitId}:${action.date}` } : {}),
      body: { action },
    });
    return true;
  }, [today]);

  // Linked habits tick themselves off. The server does it as each thing is saved
  // (tickLinkedHabits); this catches up the past week for a link made since, or a tick that was missed.
  const linksKey = data.habits.filter((h) => isActive(h) && h.link).map((h) => `${h.id}:${h.link}`).join(',');
  const catchUp = useCatchUpDue(mode === 'account', today, linksKey);
  useEffect(() => {
    if (mode !== 'device' && !catchUp) return;
    const links = new Set(dataRef.current.habits.filter((h) => isActive(h) && h.link).map((h) => h.link as HabitLink));
    if (!links.size) return;
    let cancelled = false;
    const from = addDays(today, -EDIT_WINDOW_DAYS);
    const sync = (link: HabitLink, days: (DateKey | null)[]) => {
      if (cancelled) return;
      const linked = dataRef.current.habits.filter((h) => isActive(h) && h.link === link);
      const missing = [...new Set(days)].filter((d): d is DateKey => !!d && d >= from && d <= today && linked.some((h) => !dataRef.current.log[d]?.[h.id]));
      if (missing.length) dispatch({ type: 'link-done', link, dates: missing });
    };
    const onTime = (attempts: { date: DateKey; answeredOn: DateKey; meta?: { core?: boolean } }[]) =>
      attempts.filter((a) => a.meta?.core && a.answeredOn === a.date).map((a) => a.date);

    // Signed-out workouts and journal entries only live in accounts.
    if (links.has('workout') && mode === 'account') {
      fetch('/api/workout/history', { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.history)) sync('workout', body.history.map((w: any) => (typeof w?.timestamp === 'string' ? localDayOf(w.timestamp) : null))); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('daily-question')) {
      if (mode === 'account') {
        fetch(`/api/daily/progress?today=${today}`, { cache: 'no-store' }).then((r) => r.json())
          .then((body) => { if (Array.isArray(body.history)) sync('daily-question', onTime(body.history)); })
          .catch(() => { /* try again next visit */ });
      } else {
        sync('daily-question', onTime(readDeviceAttempts()));
      }
    }
    if (links.has('journal') && mode === 'account') {
      fetch('/api/journal', { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.entries)) sync('journal', body.entries.map((e: any) => (typeof e?.date === 'string' ? e.date : null))); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('study') && mode === 'account') {
      fetch(`/api/study?today=${today}`, { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.studyDays)) sync('study', body.studyDays); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('skills') && mode === 'account') {
      fetch(`/api/skills?today=${today}`, { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.reviewDays)) sync('skills', body.reviewDays); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('golf') && mode === 'account') {
      fetch('/api/golf/rounds', { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.summaries)) sync('golf', body.summaries.map((s: any) => (s?.finishedAt && (s.playerIds ?? s.userIds)?.includes(body.userId) && typeof s.date === 'string' ? localDayOf(s.date) : null))); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('reading') && mode === 'account') {
      fetch('/api/reader?days=1', { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.days)) sync('reading', body.days); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('food') && mode === 'account') {
      fetch(`/api/food/week?end=${today}&days=14`, { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.days)) sync('food', body.days.map((d: any) => (d?.logged ? d.date : null))); })
        .catch(() => { /* try again next visit */ });
    }
    if (links.has('coffee') && mode === 'account') {
      fetch('/api/coffee', { cache: 'no-store' }).then((r) => r.json())
        .then((body) => { if (Array.isArray(body.data?.brews)) sync('coffee', body.data.brews.map((b: any) => (typeof b?.at === 'string' ? localDayOf(b.at) : null))); })
        .catch(() => { /* try again next visit */ });
    }
    return () => { cancelled = true; };
  }, [mode, today, linksKey, dispatch, catchUp]);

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

  return { mode, data, today, error, clearError: () => setError(''), dispatch, deviceData, importDevice, dismissDevice, reload: load };
}
