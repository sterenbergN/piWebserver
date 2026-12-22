import { partyEmitter } from './emitter';

const encoder = new TextEncoder();

/**
 * A stream that holds only the newest frame, for live telemetry. Frames are handed over only when
 * the connection asks for more, so while it's backed up (a Wi-Fi drop, a slow tunnel) each new frame
 * replaces the waiting one instead of queueing behind it. When the connection recovers the client gets
 * the present moment, not a fast-forwarded replay of every tick it missed.
 */
export function latestFrameStream(onCancel: () => void) {
  let pending: string | null = null;
  let wake: (() => void) | null = null;
  let done = false;
  const rouse = () => { const w = wake; wake = null; w?.(); };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (pending === null && !done) await new Promise<void>((resolve) => { wake = resolve; });
      if (done) return;
      const text = pending!;
      pending = null;
      controller.enqueue(encoder.encode(text));
    },
    cancel() {
      done = true;
      rouse();
      onCancel();
    },
  }, { highWaterMark: 0 });
  return {
    stream,
    /** Replaces whatever is still waiting to go out. */
    send(text: string) {
      if (done) return;
      pending = text;
      rouse();
    },
    /** A comment line to keep proxies from closing an idle stream; never replaces a waiting frame. */
    keepAlive() {
      if (!done && pending === null) { pending = ':\n\n'; rouse(); }
    },
    stop() {
      done = true;
      rouse();
    },
  };
}

/** How often a room stream says it's alive. Pages reconnect after PING_MS × 2 + 5 s of silence. */
export const PING_MS = 15_000;

/**
 * Server-sent-events stream that re-sends a view of the room on every update.
 * Guards every write so a closed connection (phone locked, tab closed) can't
 * throw from a heartbeat or a late update.
 *
 * Every PING_MS it sends a named `ping` event. (A comment line would keep proxies
 * happy, but page code never sees comments, so a dead connection would look exactly
 * like a quiet room; pages watch for pings to know their stream is still alive.)
 *
 * `events` adds named events outside the room file: the emitter channel
 * `<name>-<roomCode>` sends `event: <name>` with whatever the function returns (the
 * TV's reactions, which are kept in memory, not saved with the room). `live` is the same for
 * things that change several times a second (Mind Meter's needle): while the connection is
 * backed up they aren't queued, and it gets the newest one when it recovers.
 */
export function roomEventStream(
  request: Request,
  roomCode: string,
  render: () => Promise<{ payload: unknown; close?: boolean }>,
  hooks: {
    onOpen?: () => void | Promise<void>;
    onClose?: () => void | Promise<void>;
    events?: Record<string, () => unknown>;
    live?: Record<string, () => unknown>;
    /** For tests: how often to ping. */
    pingMs?: number;
  } = {},
) {
  let cleanup = () => {};
  /** Live events waiting for the connection to take more, by name. */
  const waiting = new Map<string, () => void>();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      };
      const push = async () => {
        const { payload, close } = await render();
        send(`data: ${JSON.stringify(payload)}\n\n`);
        if (close) {
          closed = true;
          cleanup();
          try { controller.close(); } catch { /* already closed */ }
        }
      };

      const onUpdate = () => { push().catch(() => {}); };
      const extra = Object.entries(hooks.events || {}).map(([name, payload]) => {
        const handler = () => {
          try {
            const data = payload();
            // Nothing for this page: send nothing.
            if (data !== undefined) send(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
          } catch { /* skip one */ }
        };
        return { channel: `${name}-${roomCode}`, handler };
      });
      for (const [name, payload] of Object.entries(hooks.live || {})) {
        const now = () => { try { send(`event: ${name}\ndata: ${JSON.stringify(payload())}\n\n`); } catch { /* skip one */ } };
        extra.push({ channel: `${name}-${roomCode}`, handler: () => { if ((controller.desiredSize ?? 0) > 0) now(); else waiting.set(name, now); } });
      }
      const heartbeat = setInterval(() => send(`event: ping\ndata: ${Date.now()}\n\n`), hooks.pingMs ?? PING_MS);
      cleanup = () => {
        clearInterval(heartbeat);
        partyEmitter.off(`update-${roomCode}`, onUpdate);
        for (const e of extra) partyEmitter.off(e.channel, e.handler);
      };

      partyEmitter.on(`update-${roomCode}`, onUpdate);
      for (const e of extra) partyEmitter.on(e.channel, e.handler);
      request.signal.addEventListener('abort', () => {
        closed = true;
        cleanup();
        Promise.resolve(hooks.onClose?.()).catch(() => {});
      });

      await push();
      if (!closed) await hooks.onOpen?.();
    },
    // The connection has room again.
    pull() {
      const ready = [...waiting.values()];
      waiting.clear();
      ready.forEach((sendNow) => sendNow());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
