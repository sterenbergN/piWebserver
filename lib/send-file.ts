import { createReadStream } from 'fs';
import fs from 'fs/promises';
import { Readable } from 'stream';

// Sending a file from disk: streamed (never read whole into the Pi's memory), any part of it on
// request, and not sent again to a browser that already has this version.

export type FileVersion = { size: number; mtimeMs: number };

/** Changes when the file does. `variant` tells apart what's made from one file (a photo's sizes). */
export const etagOf = (file: FileVersion, variant = '') => `"${file.size.toString(36)}-${Math.floor(file.mtimeMs).toString(36)}${variant && `-${variant}`}"`;
/** To the second, which is all an HTTP date holds. */
export const lastModifiedOf = (file: FileVersion) => new Date(file.mtimeMs).toUTCString();

const bare = (tag: string) => tag.trim().replace(/^W\//, '');

/** Whether the browser's copy is still this version, going by what it sent with the request. */
export function hasCurrentCopy(headers: Headers, etag: string, lastModified: string): boolean {
  const tags = headers.get('if-none-match');
  if (tags !== null) return tags.trim() === '*' || tags.split(',').some((tag) => bare(tag) === etag); // It decides alone when both are sent.
  const since = Date.parse(headers.get('if-modified-since') ?? '');
  return Number.isFinite(since) && Date.parse(lastModified) <= since;
}

/** The one byte range asked for, as [start, end] inclusive; null for the whole file, 'bad' when it can't be given. */
export function parseByteRange(header: string | null, size: number): [number, number] | null | 'bad' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m || (!m[1] && !m[2]) || size <= 0) return 'bad';
  if (!m[1]) {
    const suffix = Number(m[2]);
    return Number.isSafeInteger(suffix) && suffix > 0 ? [Math.max(0, size - suffix), size - 1] : 'bad';
  }
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end ? [start, end] : 'bad';
}

/**
 * If-Range: "this part, if the file is still the one I have the rest of, else all of it". Without
 * it a download carried on after the file changed would be two versions stuck together.
 */
function rangeApplies(headers: Headers, etag: string, lastModified: string): boolean {
  const ifRange = headers.get('if-range')?.trim();
  return !ifRange || ifRange === etag || Date.parse(ifRange) === Date.parse(lastModified);
}

/** The 304 for a browser whose copy is current, or null. */
export function notModified(request: Request, etag: string, lastModified: string, headers: Record<string, string>): Response | null {
  if (!hasCurrentCopy(request.headers, etag, lastModified)) return null;
  const kept = Object.fromEntries(Object.entries(headers).filter(([name]) => /^(cache-control|vary)$/i.test(name)));
  return new Response(null, { status: 304, headers: { ...kept, ETag: etag, 'Last-Modified': lastModified } });
}

/** A file, the part of it asked for, or 304. Null when there's no such file. */
export async function sendFile(request: Request, file: string, headers: Record<string, string>): Promise<Response | null> {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat?.isFile()) return null;
  const etag = etagOf(stat);
  const lastModified = lastModifiedOf(stat);
  const same = notModified(request, etag, lastModified, headers);
  if (same) return same;

  const range = rangeApplies(request.headers, etag, lastModified) ? parseByteRange(request.headers.get('range'), stat.size) : null;
  if (range === 'bad') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
  const [start, end] = range ?? [0, stat.size - 1];
  const body = stat.size ? (Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>) : null;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...headers,
      'Content-Length': String(stat.size ? end - start + 1 : 0),
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Last-Modified': lastModified,
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${stat.size}` } : {}),
    },
  });
}
