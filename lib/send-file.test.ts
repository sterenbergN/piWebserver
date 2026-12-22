import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GET as media } from '../app/api/media/[...path]/route';
import { etagOf, parseByteRange, sendFile } from './send-file';

const ask = (headers: Record<string, string> = {}) => new Request('http://site/file', { headers });

async function withFile(run: (file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-file-'));
  const file = path.join(dir, 'a.bin');
  fs.writeFileSync(file, '0123456789');
  fs.utimesSync(file, new Date('2026-12-01T10:00:00.400Z'), new Date('2026-12-01T10:00:00.400Z'));
  try { await run(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('a browser that has this version gets 304 and no body', () => withFile(async (file) => {
  const first = (await sendFile(ask(), file, { 'Cache-Control': 'public, max-age=60', 'Content-Type': 'text/plain' }))!;
  assert.equal(first.status, 200);
  assert.equal(await first.text(), '0123456789');
  const etag = first.headers.get('etag')!;
  const modified = first.headers.get('last-modified')!;
  assert.equal(modified, 'Tue, 01 Dec 2026 10:00:00 GMT');

  for (const headers of [{ 'If-None-Match': etag }, { 'If-None-Match': `"x", W/${etag}` }, { 'If-None-Match': '*' }, { 'If-Modified-Since': modified }, { 'If-None-Match': etag, Range: 'bytes=0-1' }] as Record<string, string>[]) {
    const again = (await sendFile(ask(headers), file, { 'Cache-Control': 'public, max-age=60', 'Content-Type': 'text/plain' }))!;
    assert.equal(again.status, 304, JSON.stringify(headers));
    assert.equal(again.body, null);
    assert.equal(again.headers.get('etag'), etag);
    assert.equal(again.headers.get('cache-control'), 'public, max-age=60');
  }
  // The tag decides when both are sent, and an older date isn't this version.
  assert.equal((await sendFile(ask({ 'If-None-Match': '"other"', 'If-Modified-Since': modified }), file, {}))!.status, 200);
  assert.equal((await sendFile(ask({ 'If-Modified-Since': 'Mon, 30 Nov 2026 10:00:00 GMT' }), file, {}))!.status, 200);

  fs.writeFileSync(file, 'changed!!!');
  assert.equal((await sendFile(ask({ 'If-None-Match': etag }), file, {}))!.status, 200, 'same size, newer file');
}));

test('any part can be asked for, and only while the file is the same one', () => withFile(async (file) => {
  const part = async (headers: Record<string, string>) => {
    const res = (await sendFile(ask(headers), file, {}))!;
    return [res.status, await res.text(), res.headers.get('content-range'), res.headers.get('content-length')];
  };
  assert.deepEqual(await part({ Range: 'bytes=2-4' }), [206, '234', 'bytes 2-4/10', '3']);
  assert.deepEqual(await part({ Range: 'bytes=7-' }), [206, '789', 'bytes 7-9/10', '3']);
  assert.deepEqual(await part({ Range: 'bytes=-2' }), [206, '89', 'bytes 8-9/10', '2']);
  assert.deepEqual(await part({ Range: 'bytes=20-' }), [416, '', 'bytes */10', null]);

  const etag = etagOf(fs.statSync(file));
  assert.equal((await part({ Range: 'bytes=2-4', 'If-Range': etag }))[0], 206);
  assert.equal((await part({ Range: 'bytes=2-4', 'If-Range': 'Tue, 01 Dec 2026 10:00:00 GMT' }))[0], 206);
  for (const other of ['"old"', `W/${etag}`, 'Mon, 30 Nov 2026 10:00:00 GMT']) {
    assert.deepEqual((await part({ Range: 'bytes=2-4', 'If-Range': other })).slice(0, 2), [200, '0123456789'], other);
  }
}));

test('odd ranges, empty files and missing files', () => withFile(async (file) => {
  assert.equal(parseByteRange(null, 10), null);
  for (const header of ['bytes=', 'bytes=-', 'bytes=-0', 'bytes=5-2', 'bytes=0-1,4-5', 'pages=1-2', 'bytes=99999999999999999999-']) assert.equal(parseByteRange(header, 10), 'bad', header);
  assert.deepEqual(parseByteRange('bytes=-50', 10), [0, 9]);
  fs.writeFileSync(file, '');
  const empty = (await sendFile(ask(), file, {}))!;
  assert.deepEqual([empty.status, empty.headers.get('content-length'), await empty.text()], [200, '0', '']);
  assert.equal(await sendFile(ask(), `${file}.gone`, {}), null);
  assert.equal(await sendFile(ask(), path.dirname(file), {}), null);
}));

test('the media route: whole, part, unchanged, blocked', async () => {
  const get = (file: string, headers: Record<string, string> = {}) => media(new Request(`http://site/api/media/${file}`, { headers }), { params: Promise.resolve({ path: file.split('/') }) });
  const whole = await get('vercel.svg');
  assert.equal(whole.status, 200);
  assert.match(whole.headers.get('content-security-policy') ?? '', /sandbox/);
  const size = Number(whole.headers.get('content-length'));
  assert.equal((await whole.text()).length, size);
  assert.equal((await get('vercel.svg', { 'If-None-Match': whole.headers.get('etag')! })).status, 304);
  assert.equal((await get('vercel.svg', { Range: 'bytes=0-9' })).status, 206);
  assert.equal((await get('temp/downloads/a.zip')).status, 404);
  assert.equal((await get('nothing.svg')).status, 404);
});
