'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { applyCoffeeAction, CoffeeInputError, configureMethods, emptyCoffee, normalizeCoffee, type CoffeeAction, type CoffeeData } from '@/lib/coffee/model';

// The account's coffee log for the page. A change shows at once and is saved in
// order; if a save fails the log is reloaded from the account and the error shown.

export type CoffeeState = {
  status: 'loading' | 'ready' | 'signed-out' | 'error';
  data: CoffeeData;
  error: string;
};

export const newCoffeeId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function useCoffee() {
  const [state, setState] = useState<CoffeeState>({ status: 'loading', data: emptyCoffee(), error: '' });
  const dataRef = useRef(state.data);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/coffee', { cache: 'no-store' });
      if (res.status === 401) { setState({ status: 'signed-out', data: emptyCoffee(), error: '' }); return; }
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) throw new Error(body?.message || 'Couldn’t load your coffee log.');
      const data = normalizeCoffee(body.data);
      dataRef.current = data;
      setState({ status: 'ready', data, error: '' });
    } catch (error) {
      setState((s) => ({ ...s, status: s.status === 'ready' ? 'ready' : 'error', error: (error as Error).message || 'Couldn’t load your coffee log.' }));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  /** Apply a change here at once, then save it. Resolves true once saved. */
  const dispatch = useCallback((action: CoffeeAction): Promise<boolean> => {
    const local = structuredClone(dataRef.current);
    try {
      applyCoffeeAction(local, action);
    } catch (error) {
      setState((s) => ({ ...s, error: error instanceof CoffeeInputError ? error.message : 'That didn’t work.' }));
      return Promise.resolve(false);
    }
    dataRef.current = local;
    setState((s) => ({ ...s, data: local, error: '' }));
    pending.current++;
    const send = () => fetch('/api/coffee', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, tzOffset: new Date().getTimezoneOffset() }) })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.success) throw new Error(body?.message || 'That didn’t save. Try again.');
        // Changes still on their way are already shown; the last reply has them all.
        if (pending.current === 1) {
          const data = normalizeCoffee(body.data);
          dataRef.current = data;
          setState((s) => ({ ...s, data }));
        }
        return true;
      })
      .catch((error: Error) => {
        setState((s) => ({ ...s, error: error.message || 'That didn’t save. Try again.' }));
        void load();
        return false;
      })
      .finally(() => { pending.current--; });
    const run = queue.current.then(send, send);
    queue.current = run;
    return run;
  }, [load]);

  const clearError = useCallback(() => setState((s) => ({ ...s, error: '' })), []);

  // methodInfo() and the pickers read the person's own methods from here. Only in the browser:
  // the server's copy of the module is shared by everyone.
  if (typeof window !== 'undefined') configureMethods(state.data.methods);

  return { ...state, dispatch, reload: load, clearError };
}

export type CoffeeApi = ReturnType<typeof useCoffee>;
