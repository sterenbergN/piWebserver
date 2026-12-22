import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { resolvePathInside } from '@/lib/security/paths';
import { etagOf, lastModifiedOf, notModified, sendFile } from '@/lib/send-file';
import { backfillOnce, chooseFormat, contentTypeFor, getThumbnail, isRaster, roundWidth } from '@/lib/media/thumbnails';

// Private or temporary areas under public/ that must not be served here
// (the proxy blocks their direct URLs; this route must not reopen them).
const BLOCKED_PREFIXES = ['uploads/workouts/', 'temp/'];

const EXTRA_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function mediaContentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  return EXTRA_MIME[ext] || contentTypeFor(file);
}

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path: pathArray } = await context.params;
    const { searchParams } = new URL(request.url);
    const width = searchParams.get('w');
    const publicRoot = path.join(process.cwd(), 'public');
    const absolutePath = resolvePathInside(publicRoot, pathArray.join('/'));
    if (!absolutePath) return new NextResponse('Forbidden', { status: 403 });
    const relative = path.relative(publicRoot, absolutePath).split(path.sep).join('/');
    if (BLOCKED_PREFIXES.some((prefix) => `${relative}/`.startsWith(prefix))) {
      return new NextResponse('Not found', { status: 404 });
    }

    // Resized copy (raster images only).
    if (width && !isNaN(Number(width)) && isRaster(absolutePath)) {
      const requested = parseInt(width);
      if (requested < 64 || requested > 2400) {
        return new NextResponse('Invalid thumbnail size', { status: 400 });
      }
      const original = await fs.stat(absolutePath);
      // Photos uploaded before thumbnails were made at upload time get theirs
      // prepared quietly in the background (once per server start).
      backfillOnce();
      const format = chooseFormat(request.headers.get('accept'), absolutePath);
      const headers = {
        'Content-Type': format === 'webp' ? 'image/webp' : contentTypeFor(absolutePath),
        'Cache-Control': 'public, max-age=31536000, immutable',
        // The same URL is WebP or JPEG/PNG depending on what the browser accepts.
        Vary: 'Accept',
      };
      const etag = etagOf(original, `${roundWidth(requested)}-${format}`);
      const lastModified = lastModifiedOf(original);
      const same = notModified(request, etag, lastModified, headers);
      if (same) return same;
      const buffer = await getThumbnail(absolutePath, relative, roundWidth(requested), format);
      return new NextResponse(new Uint8Array(buffer), { headers: { ...headers, ETag: etag, 'Last-Modified': lastModified } });
    }

    const ext = path.extname(absolutePath).toLowerCase();
    const baseHeaders: Record<string, string> = {
      'Content-Type': mediaContentType(absolutePath),
      'Cache-Control': 'public, max-age=86400',
    };
    if (ext === '.svg') {
      baseHeaders['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
      baseHeaders['X-Content-Type-Options'] = 'nosniff';
    }

    return await sendFile(request, absolutePath, baseHeaders) ?? new NextResponse('Not found', { status: 404 });
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }
}
