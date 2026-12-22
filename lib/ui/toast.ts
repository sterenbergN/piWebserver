// The one message at the bottom of the screen: what it says and how long it stays.
// components/ui/toast.tsx draws it.

export type Toast = {
  id: number;
  message: string;
  /** One thing to do about it, e.g. Undo. Doing it closes the message. */
  action?: { label: string; run: () => void };
};

/**
 * How long a message stays, in ms: time to read it, and longer when there's a button to reach.
 * The clock stops while it's hovered or focused.
 */
export function toastTime(message: string, hasAction: boolean): number {
  const read = Math.min(10_000, Math.max(4000, message.length * 70));
  return hasAction ? Math.max(8000, read + 3000) : read;
}

export function createToastStore() {
  let current: Toast | null = null;
  let last = 0;
  const listeners = new Set<() => void>();
  const set = (next: Toast | null) => { current = next; for (const fn of listeners) fn(); };
  return {
    get: () => current,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    /** Show a message, in place of any that's up. Returns its id. */
    show: (message: string, options: { action?: Toast['action'] } = {}) => { set({ id: ++last, message, action: options.action }); return last; },
    /** Close the message, or only the one with this id, so a late caller can't close someone else's. */
    hide: (id?: number) => { if (current && (id === undefined || current.id === id)) set(null); },
  };
}
