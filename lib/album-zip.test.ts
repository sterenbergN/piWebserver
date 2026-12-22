import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { albumPhotos, pickAlbum, zipNameFor, zipPhotos, type Album } from './album-zip';

const albums: Album[] = [
  { id: 'a', name: 'Summer ’26', images: [{ src: '/one/photo.jpg' }, { src: '/two/photo.jpg' }], albums: [{ id: 'b', name: 'Lake', images: [{ src: '/one/photo.jpg' }] }] },
  { id: 'c', name: 'Empty' },
];

test('an album is every photo in it and in the albums inside it', () => {
  assert.deepEqual(albumPhotos(pickAlbum(albums, 'a')!), ['/one/photo.jpg', '/two/photo.jpg', '/one/photo.jpg']);
  assert.deepEqual(albumPhotos(pickAlbum(albums, 'b')!), ['/one/photo.jpg']);
  assert.equal(albumPhotos(pickAlbum(albums, 'all')!).length, 3);
  assert.deepEqual(albumPhotos(pickAlbum(albums, 'c')!), []);
  assert.equal(pickAlbum(albums, 'nope'), null);
  assert.equal(zipNameFor(pickAlbum(albums, 'a')!), 'Summer__26');
  assert.equal(zipNameFor(pickAlbum(albums, 'all')!), 'All_Photos');
});

test('photos with the same name, and the same photo twice, all come out whole', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-zip-'));
  try {
    const bytes: Record<string, Buffer> = { '/one/photo.jpg': Buffer.alloc(2_500_000, 'one'), '/two/photo.jpg': Buffer.from('two'), '/notes.txt': Buffer.from('hello '.repeat(500)) };
    for (const [src, data] of Object.entries(bytes)) {
      fs.mkdirSync(path.join(dir, path.dirname(src)), { recursive: true });
      fs.writeFileSync(path.join(dir, src), data);
    }
    const srcs = ['/one/photo.jpg', '/two/photo.jpg', '/gone.jpg', '/one/photo.jpg', '../outside.jpg', '/notes.txt'];
    const target = path.join(dir, 'album.zip');
    const progress: number[] = [];
    const added = await zipPhotos(srcs, target, (src) => (src.startsWith('..') ? null : path.join(dir, src)), (done) => {
      progress.push(done);
      assert.ok(!fs.existsSync(target), 'nothing to download until it’s whole');
    });
    assert.equal(added, 4);
    assert.deepEqual(progress, [1, 2, 3, 4, 5, 6]);

    // Read with another zip library, and with its own checksums.
    const zip = new AdmZip(target);
    assert.deepEqual(zip.getEntries().map((e) => e.entryName), ['photo_0.jpg', 'photo_1.jpg', 'photo_3.jpg', 'notes_5.txt']);
    assert.ok(zip.test());
    assert.ok(zip.readFile('photo_0.jpg')!.equals(bytes['/one/photo.jpg']));
    assert.ok(zip.readFile('photo_1.jpg')!.equals(bytes['/two/photo.jpg']));
    assert.ok(zip.readFile('photo_3.jpg')!.equals(bytes['/one/photo.jpg']));
    assert.ok(zip.readFile('notes_5.txt')!.equals(bytes['/notes.txt']));
    assert.ok(!fs.existsSync(`${target}.part`));

    await assert.rejects(zipPhotos(srcs, path.join(dir, 'broken.zip'), () => { throw new Error('no'); }));
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('broken')), [], 'a zip that failed leaves nothing behind');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
