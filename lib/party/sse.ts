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

/**
 * Server-sent-events stream that re-sends a view of the room on every update.
 * Guards every write so a closed connection (phone locked, tab closed) can't
 * throw from a heartbeat or a late update.
 */
export function roomEventStream(
  request: Request,
  roomCode: string,
  render: () => Promise<{ payload: unknown; close?: boolean }>,
  hooks: { onOpen?: () => void | Promise<void>; onClose?: () => void | Promise<void> } = {},
) {
  let cleanup = () => {};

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
      const heartbeat = setInterval(() => send(':\n\n'), 15000);
      cleanup = () => {
        clearInterval(heartbeat);
        partyEmitter.off(`update-${roomCode}`, onUpdate);
      };

      partyEmitter.on(`update-${roomCode}`, onUpdate);
      request.signal.addEventListener('abort', () => {
        closed = true;
        cleanup();
        Promise.resolve(hooks.onClose?.()).catch(() => {});
      });

      await push();
      if (!closed) await hooks.onOpen?.();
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
