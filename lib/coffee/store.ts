// Server side of the coffee log: one JSON file per account in .data/coffee, and
// the account's brew photos beside it (private: served only to their owner).

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { readJson, updateJson } from '@/lib/json-store';
import { applyCoffeeAction, emptyCoffee, isCoffeeId, normalizeCoffee, type CoffeeAction, type CoffeeData } from './model';

export const MAX_COFFEE_PHOTO_BYTES = 15 * 1024 * 1024;

const ROOT = () => path.join(process.cwd(), '.data', 'coffee');

function safeId(id: string) {
  if (!isCoffeeId(id)) throw new Error('Invalid id');
  return id;
}

function safeUser(userId: string) {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  return userId;
}

export const coffeeFile = (userId: string) => path.join(ROOT(), `${safeUser(userId)}.json`);
const photoDir = (userId: string) => path.join(ROOT(), 'photos', safeUser(userId));

export async function loadCoffee(userId: string): Promise<CoffeeData> {
  return normalizeCoffee(await readJson(coffeeFile(userId), emptyCoffee()));
}

/** Apply a change under the file lock; deletes any photo it leaves unused. */
export async function editCoffee(userId: string, action: CoffeeAction): Promise<CoffeeData> {
  let orphaned: string[] = [];
  const data = await updateJson<CoffeeData, CoffeeData>(coffeeFile(userId), emptyCoffee(), (stored) => {
    const next = normalizeCoffee(stored);
    orphaned = applyCoffeeAction(next, action).orphanedPhotos;
    Object.assign(stored, next);
    return next;
  });
  await Promise.all(orphaned.map((id) => removeCoffeePhoto(userId, id)));
  return data;
}

/** Store an uploaded photo: upright, at most 1600 px, WebP, no EXIF (so no GPS). Returns its id. */
export async function saveCoffeePhoto(userId: string, input: Buffer): Promise<string> {
  const webp = await sharp(input, { failOn: 'none', limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
  await fs.mkdir(photoDir(userId), { recursive: true });
  await fs.writeFile(path.join(photoDir(userId), `${id}.webp`), webp);
  return id;
}

export async function readCoffeePhoto(userId: string, id: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(path.join(photoDir(userId), `${safeId(id)}.webp`));
  } catch {
    return null;
  }
}

export async function removeCoffeePhoto(userId: string, id: string) {
  if (!isCoffeeId(id)) return;
  await fs.unlink(path.join(photoDir(userId), `${id}.webp`)).catch(() => {});
}

/** Delete photos no brew uses. Ones under an hour old are kept: their brew may not be saved yet. */
export async function sweepCoffeePhotos(userId: string, data: CoffeeData, now = Date.now()) {
  const used = new Set(data.brews.map((b) => b.photo).filter(Boolean));
  let names: string[] = [];
  try {
    names = await fs.readdir(photoDir(userId));
  } catch {
    return;
  }
  for (const name of names) {
    const id = name.replace(/\.webp$/, '');
    if (used.has(id) || !name.endsWith('.webp')) continue;
    const file = path.join(photoDir(userId), name);
    try {
      if (now - (await fs.stat(file)).mtimeMs > 3_600_000) await fs.unlink(file);
    } catch {
      // Already gone.
    }
  }
}
