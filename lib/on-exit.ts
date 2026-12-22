import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Last-moment saves for data kept in memory between writes (the stats history, the visit log).
//
// Next.js has its own SIGTERM/SIGINT handlers: they finish open requests, which can take a while
// with a party stream open, and then end the process. So a save here can't wait for anything, and
// must not end the process itself. It's synchronous, runs at once on the signal, and again as the
// process ends in case something came in between (each save has to be safe to run twice).

type Registry = { saves: Map<string, () => void>; listening: boolean };
const store = globalThis as { _saveOnExit?: Registry };
const registry = (store._saveOnExit ??= { saves: new Map(), listening: false });

export function runExitSaves() {
  for (const [name, save] of registry.saves) {
    try { save(); } catch (error) { console.error(`Saving ${name} on the way out failed`, error); }
  }
}

/** Runs `save` when the server stops. Registering the same name again replaces it (dev reloads). */
export function saveOnExit(name: string, save: () => void) {
  registry.saves.set(name, save);
  if (registry.listening) return;
  registry.listening = true;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    const onSignal = () => {
      runExitSaves();
      // Listening for a signal cancels its usual effect. With nobody else to end the process, do it here.
      if (process.listenerCount(signal) > 1) return;
      process.removeListener(signal, onSignal);
      process.kill(process.pid, signal);
    };
    process.on(signal, onSignal);
  }
  process.on('exit', runExitSaves);
}

/** writeJsonAtomic for the way out, where there's no waiting for a promise. */
export function writeJsonSync(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}
