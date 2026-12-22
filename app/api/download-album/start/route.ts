import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { albumPhotos, pickAlbum, zipNameFor, zipPhotos, type Album } from '@/lib/album-zip';
import { writeJsonAtomic } from '@/lib/json-store';
import { resolvePublicPath } from '@/lib/security/paths';
import { isAdminAuthenticated } from '@/lib/security/server-auth';

const baseDir = path.join(process.cwd(), 'public', 'uploads');
const tempDir = path.join(process.cwd(), 'public', 'temp', 'downloads');

async function cleanupOldZips() {
  try {
    const files = await fs.readdir(tempDir);
    const now = Date.now();
    const MAX_AGE = 12 * 60 * 60 * 1000; // 12 hours
    for (const file of files) {
      const fullPath = path.join(tempDir, file);
      const stat = await fs.stat(fullPath);
      if (now - stat.mtimeMs > MAX_AGE) {
        await fs.unlink(fullPath).catch(() => {});
      }
    }
  } catch {
    // If directory doesn't exist, ignore
  }
}

export async function POST(request: Request) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await request.json();
    if (!id) return NextResponse.json({ success: false }, { status: 400 });

    // Ensure temp directory exists
    await fs.mkdir(tempDir, { recursive: true });
    
    // Cleanup old files
    await cleanupOldZips();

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

    const srcs = albumPhotos(target);
    const safeName = zipNameFor(target);
    const jobId = crypto.randomUUID();
    const progressFile = path.join(tempDir, `${jobId}.json`);
    const targetZipName = `album_${safeName}_${jobId.substring(0,6)}.zip`;
    const targetZipPath = path.join(tempDir, targetZipName);

    // Initial state
    const progressData: { status: string, progress: number, total: number, startTime: number, url: string | null, error: string | null } = {
      status: 'processing',
      progress: 0,
      total: srcs.length,
      startTime: Date.now(),
      url: null,
      error: null
    };
    
    await writeJsonAtomic(progressFile, progressData);

    // Start background processing
    (async () => {
      try {
        await zipPhotos(srcs, targetZipPath, resolvePublicPath, async (done) => {
          // Update progress every 10 files or on the last file
          if (done % 10 !== 1 && done !== srcs.length) return;
          progressData.progress = done;
          await writeJsonAtomic(progressFile, progressData);
        });

        // Update progress to completed
        progressData.status = 'completed';
        progressData.progress = srcs.length;
        progressData.url = `/api/download-album/file?name=${targetZipName}`;
        await writeJsonAtomic(progressFile, progressData);

      } catch (error: any) {
        progressData.status = 'error';
        progressData.error = error?.message || 'Unknown error occurred during zipping';
        await writeJsonAtomic(progressFile, progressData).catch(()=>{});
      }
    })();

    return NextResponse.json({ success: true, jobId });

  } catch (error) {
    console.error('Download Job Error:', error);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
