import { NextResponse } from 'next/server';
import path from 'path';
import { sendFile } from '@/lib/send-file';
import { resolvePathInside } from '@/lib/security/paths';
import { isAdminAuthenticated } from '@/lib/security/server-auth';

export async function GET(request: Request) {
  try {
    if (!(await isAdminAuthenticated())) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const filename = searchParams.get('name');

    if (!filename || !filename.endsWith('.zip')) {
      return new NextResponse('Invalid file request', { status: 400 });
    }

    const safeFilename = path.basename(filename);
    const absolutePath = resolvePathInside(path.join(process.cwd(), 'public', 'temp', 'downloads'), safeFilename);
    if (!absolutePath) {
      return new NextResponse('Invalid file request', { status: 400 });
    }

    // Streamed: an album can be far bigger than the Pi's memory.
    const sent = await sendFile(request, absolutePath, {
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      'Content-Type': 'application/zip',
      'Cache-Control': 'no-cache, private',
    });
    return sent ?? new NextResponse('File not found or expired', { status: 404 });

  } catch (error) {
    console.error('File Download Error:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
