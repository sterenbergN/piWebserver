// Where a device keeps what it last knew and what it hasn't sent yet: localStorage, which
// saves at once, so nothing is lost if the page closes a moment later. When it's full the last-known
// copies give up their room (they can be fetched again); if that isn't enough, the rest is
// held in memory until the page closes, and `spilled` says so.

export type KeyValue = { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void; keys(): string[] };

/** An account's copies: `offline:known:<account>:<name>`. */
export const KNOWN = 'offline:known:';
/** An account's unsent changes, one key each: `offline:out:<account>:<id>`. */
export const OUT = 'offline:out:';
/** What became of changes that couldn't be saved, until it's been read. */
export const NEWS = 'offline:news:';
/** The account this device last knew it was signed in to. */
export const ACCOUNT = 'offline:account';

export type DeviceStore = KeyValue & { /** Unsent changes that only live as long as this page. */ spilled(): boolean };

export function deviceStore(real: KeyValue): DeviceStore {
  const memory = new Map<string, string>();
  const trySet = (key: string, value: string) => {
    try { real.set(key, value); memory.delete(key); return true; } catch { return false; }
  };
  const makeRoom = () => {
    for (const key of real.keys().filter((k) => k.startsWith(KNOWN))) {
      const value = real.get(key);
      if (value !== null && !memory.has(key)) memory.set(key, value);
      real.remove(key);
    }
  };
  return {
    get: (key) => memory.get(key) ?? real.get(key),
    set(key, value) {
      if (trySet(key, value)) return;
      if (key.startsWith(OUT)) { makeRoom(); if (trySet(key, value)) return; }
      real.remove(key); // An older value must not come back once this page has closed.
      memory.set(key, value);
    },
    remove(key) { memory.delete(key); real.remove(key); },
    keys: () => [...new Set([...real.keys(), ...memory.keys()])],
    spilled: () => [...memory.keys()].some((k) => k.startsWith(OUT)),
  };
}

export const browserStorage: KeyValue = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } },
  keys: () => { try { return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => k !== null); } catch { return []; } },
};

export function readJsonKey<T>(store: KeyValue, key: string): T | null {
  try { return JSON.parse(store.get(key) ?? 'null') as T | null; } catch { return null; }
}

/** What the server last said, for showing with no connection. */
export const readKnown = <T>(store: KeyValue, account: string, name: string) => readJsonKey<T>(store, `${KNOWN}${account}:${name}`);
export const writeKnown = (store: KeyValue, account: string, name: string, value: unknown) => store.set(`${KNOWN}${account}:${name}`, JSON.stringify(value));

/** Drop copies: one account's, or everyone's but one's. Unsent changes stay. */
export function forgetKnown(store: KeyValue, which: { only: string } | { allBut: string | null }) {
  for (const key of store.keys()) {
    if (!key.startsWith(KNOWN)) continue;
    const mine = (account: string | null) => account !== null && key.startsWith(`${KNOWN}${account}:`);
    if ('only' in which ? mine(which.only) : !mine(which.allBut)) store.remove(key);
  }
}
