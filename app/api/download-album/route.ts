import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { createReadStream } from 'fs';
import { Readable } from 'stream';
import { albumPhotos, pickAlbum, zipNameFor, zipPhotos, type Album } from '@/lib/album-zip';
import { sendFile } from '@/lib/send-file';
import { resolvePublicPath } from '@/lib/security/paths';
import { isAdminAuthenticated } from '@/lib/security/server-auth';

const baseDir = path.join(process.cwd(), 'public', 'uploads');
const tempDir = path.join(process.cwd(), 'public', 'temp', 'downloads');

export async function GET(request: Request) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const photoSrc = searchParams.get('photo');

    if (photoSrc) {
      const absolutePath = resolvePublicPath(photoSrc);
      if (!absolutePath || !absolutePath.startsWith(baseDir + path.sep)) {
        return NextResponse.json({ success: false, message: 'Invalid photo path' }, { status: 400 });
      }
      const filename = path.basename(absolutePath);

      const sent = await sendFile(request, absolutePath, {
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-cache, private',
      });
      return sent ?? NextResponse.json({ success: false, message: 'That photo isn’t here any more' }, { status: 404 });
    }

    if (!id) return NextResponse.json({ success: false }, { status: 400 });

    const albumsFile = path.join(baseDir, 'gallery', 'albums.json');
    let albums: Album[] = [];
    try {
      albums = JSON.parse(await fs.readFile(albumsFile, 'utf-8'));
    } catch {
      return NextResponse.json({ success: false, message: 'No albums found' }, { status: 404 });
    }

    const target = pickAlbum(albums, id);

    if (!target) {
      return NextResponse.json({ success: false, message: 'Album not found' }, { status: 404 });
    }

    // Built on the drive, sent from there, and deleted once it's sent (or the visitor leaves).
    await fs.mkdir(tempDir, { recursive: true });
    const zipFile = path.join(tempDir, `direct_${crypto.randomUUID()}.tmp`);
    await zipPhotos(albumPhotos(target), zipFile, resolvePublicPath);
    const { size } = await fs.stat(zipFile);
    const stream = createReadStream(zipFile);
    stream.on('close', () => { fs.unlink(zipFile).catch(() => {}); });

    return new NextResponse(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
        headers: {
            'Content-Disposition': `attachment; filename="album_${zipNameFor(target)}.zip"`,
            'Content-Type': 'application/zip',
            'Content-Length': size.toString()
        }
    });

  } catch (error) {
    console.error('Download Error:', error);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
