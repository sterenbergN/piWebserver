import fs from 'fs/promises';
import path from 'path';
import { ZipWriter } from './zip-stream';

// Zips of gallery albums. Photos stream from the drive into the zip one after another, so an
// album of any size fits and other visitors' pages keep loading meanwhile. (The whole zip used to
// be built in memory and written in one blocking go.)

export type Album = { id: string; name: string; images?: { src: string }[]; albums?: Album[] };

/** The album with this id, however deep; 'all' is every photo there is. */
export function pickAlbum(albums: Album[], id: string): Album | null {
  if (id === 'all') return { id: 'all', name: 'All_Photos', images: [], albums };
  for (const album of albums) {
    if (album.id === id) return album;
    const found = pickAlbum(album.albums ?? [], id);
    if (found) return found;
  }
  return null;
}

/** Every photo in an album and the albums inside it. */
export const albumPhotos = (album: Album): string[] => [...(album.images ?? []).map((image) => image.src), ...(album.albums ?? []).flatMap(albumPhotos)];

export const zipNameFor = (album: Album) => album.name.replace(/[^a-zA-Z0-9]/g, '_');

/**
 * Writes the photos to `target`. The number in each name keeps two photos called the same apart.
 * A photo that isn't on the drive any more is left out. The zip only gets its name once it's
 * whole, so the list of downloads never offers half of one.
 */
export async function zipPhotos(srcs: string[], target: string, resolve: (src: string) => string | null, onProgress?: (done: number) => void | Promise<void>): Promise<number> {
  const partial = `${target}.part`;
  const zip = await ZipWriter.create(partial);
  let added = 0;
  try {
    for (const [i, src] of srcs.entries()) {
      const file = resolve(src);
      if (file) {
        const ext = path.extname(file);
        if (await zip.addFile(`${path.basename(file, ext)}_${i}${ext}`, file) !== null) added++;
      }
      await onProgress?.(i + 1);
    }
    await zip.close();
    await fs.rename(partial, target);
    return added;
  } catch (error) {
    await zip.abort();
    await fs.unlink(partial).catch(() => {});
    throw error;
  }
}
