import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { editCoffee, readCoffeePhoto, saveCoffeePhoto, sweepCoffeePhotos } from './store';

const root = process.cwd();
let dir = '';
test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coffee-store-'));
  process.chdir(dir);
});
test.after(async () => {
  process.chdir(root);
  await fs.rm(dir, { recursive: true, force: true });
});

// hXyx_l2Q: a photo of the beans, kept for their roast, stopped loading. The clean-up after every
// save only knew about brew photos, so it deleted each bean photo once it was an hour old.
test('the photo clean-up keeps the photos of beans as well as brews, and drops the rest after an hour', async () => {
  const user = 'tester';
  const picture = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#6b4227' } }).jpeg().toBuffer();
  const [bean, brew, unused] = [await saveCoffeePhoto(user, picture), await saveCoffeePhoto(user, picture), await saveCoffeePhoto(user, picture)];
  await editCoffee(user, { type: 'save-bean', bean: { id: 'b', name: 'Guji', roaster: '', photo: bean } });
  const data = await editCoffee(user, { type: 'save-brew', brew: { id: '1', at: '2026-12-20T08:00:00Z', method: 'v60', dose: 15, water: 250, tasteNotes: [], photo: brew } });

  await sweepCoffeePhotos(user, data);
  assert.ok(await readCoffeePhoto(user, unused), 'a new one may still be waiting for its Save');
  await sweepCoffeePhotos(user, data, Date.now() + 2 * 3_600_000);
  assert.ok(await readCoffeePhoto(user, brew), 'the brew’s');
  assert.ok(await readCoffeePhoto(user, bean), 'the beans’');
  assert.equal(await readCoffeePhoto(user, unused), null);
});
