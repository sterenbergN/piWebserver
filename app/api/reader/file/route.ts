import path from 'path';
import { readJson } from '@/lib/json-store';
import { sendFile } from '@/lib/send-file';
import { ApiError, handleApiError, requireWorkoutUserId } from '@/lib/workout/api';
import { isId, publicLibraryFile } from '@/lib/reader/items';
import { bookPath, coverPath, findBook } from '@/lib/reader/store';

// A book's file (or with ?cover=1 its cover), for the device to keep or to read from.
// A book on an account is only ever sent to that account. Always as a download: an
// HTML "book" must never open as a page of this site. The app reads the bytes and
// shows them in its own frame.
//
// Any part of a file can be asked for (a Range request). That's how an audio book
// plays (Safari won't play audio any other way), and how a big PDF opens straight
// away: the Reader asks for the pages it's showing, not the whole file first.
// Audio is sent as audio, since it's streamed straight into the player; it's only
// ever our own .m4a files, made on the server, so that's safe.
//
// ?public=<address> is a book from the public Library, for someone reading without
// an account. It has to be listed there right now, so this can't reach any other file.

const PRIVATE = 'no-store, private';

async function sendBookFile(request: Request, file: string, headers: Record<string, string>) {
  const sent = await sendFile(request, file, { 'X-Content-Type-Options': 'nosniff', ...headers });
  if (!sent) throw new ApiError(404, 'That file isn’t here any more.');
  return sent;
}

const DOWNLOAD = { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' };

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;

    const publicUrl = params.get('public');
    if (publicUrl !== null) {
      const folder = path.join(process.cwd(), 'public', 'uploads', 'library');
      const name = publicLibraryFile(publicUrl);
      const listed = await readJson<{ url?: unknown }[]>(path.join(folder, 'library.json'), []);
      if (!name || !Array.isArray(listed) || !listed.some((doc) => doc?.url === publicUrl)) throw new ApiError(404, 'That isn’t in the Library any more.');
      return await sendBookFile(request, path.join(folder, name), { ...DOWNLOAD, 'Cache-Control': 'public, max-age=3600' });
    }

    const userId = await requireWorkoutUserId();
    const bookId = params.get('book');
    if (!isId(bookId)) throw new ApiError(400, 'Which book?');
    const book = await findBook(userId, bookId);
    if (!book) throw new ApiError(404, 'That book isn’t here any more.');

    if (params.get('cover') !== null) return await sendBookFile(request, coverPath(userId, bookId), { 'Content-Type': 'image/jpeg', 'Content-Disposition': 'attachment', 'Cache-Control': PRIVATE });
    return await sendBookFile(request, bookPath(userId, book), { ...(book.format === 'audio' ? { 'Content-Type': 'audio/mp4' } : DOWNLOAD), 'Cache-Control': PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Reader file failed');
  }
}
