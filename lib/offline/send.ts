import type { Change, Verdict } from './outbox';

// How each kind of change is sent, and what the answer means.

export type Answer = { status: number; body: Record<string, unknown> | null } | null;

export function requestFor(change: Change, account: string, today: string): { url: string; method: string; body: string } {
  const { op, ...rest } = change.body;
  const body = JSON.stringify({ ...rest, today, madeOn: change.day, change: change.id, account });
  if (change.lane === 'journal') return { url: '/api/journal', method: op === 'write' ? 'PUT' : 'PATCH', body };
  return { url: `/api/${change.lane}`, method: 'POST', body };
}

/** An answer only counts if it's the site's own JSON: a café's sign-in page or the tunnel's error page can say 200 or 404 too. */
export function readAnswer(answer: Answer): Verdict {
  if (!answer) return { kind: 'again', why: 'offline' };
  const { status, body } = answer;
  if (status === 401) return { kind: 'signed-out' };
  if (status >= 500 || status === 408 || status === 429) return { kind: 'again', why: 'server' };
  if (!body || typeof body.success !== 'boolean') return { kind: 'again', why: 'offline' };
  if (body.success) return { kind: 'sent', answer: body };
  if (status === 409 && body.clash) return { kind: 'clash', clash: body.clash };
  return { kind: 'refused', message: typeof body.message === 'string' ? body.message : 'It couldn’t be saved.' };
}
