import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { isNightlyDue, isRestorablePath, normalizeSettings, defaultSettings } from './backup';

test('isRestorablePath only allows data folders without path tricks', () => {
  assert.ok(isRestorablePath('.data/workouts/history.json'));
  assert.ok(isRestorablePath('public/content/profile.json'));
  assert.ok(isRestorablePath('public/uploads/blog/post.md'));
  assert.ok(!isRestorablePath('public/uploads/../../package.json'));
  assert.ok(!isRestorablePath('/etc/passwd'));
  assert.ok(!isRestorablePath('app/page.tsx'));
  assert.ok(!isRestorablePath('.data/backup-settings.json'));
});

test('nightly backup runs once a day after the configured hour', () => {
  const s = { ...defaultSettings(), hour: 3 };
  assert.equal(isNightlyDue(s, new Date(2026, 8, 26, 2)), false);
  assert.equal(isNightlyDue(s, new Date(2026, 8, 26, 4)), true);
  assert.equal(isNightlyDue({ ...s, lastAutoBackup: new Date(2026, 8, 26, 3, 5).toISOString() }, new Date(2026, 8, 26, 23)), false);
  assert.equal(isNightlyDue({ ...s, enabled: false }, new Date(2026, 8, 26, 4)), false);
});

test('normalizeSettings clamps values and requires an absolute folder', () => {
  const s = normalizeSettings({ keep: 0, hour: 30, dir: '/mnt/usb/backups' }, defaultSettings());
  assert.equal(s.keep, 1);
  assert.equal(s.hour, 23);
  assert.throws(() => normalizeSettings({ dir: 'relative/path' }, defaultSettings()));
});

test('create, list and restore a backup round trip', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await fs.mkdir('.data/workouts', { recursive: true });
    await fs.mkdir('.data/party', { recursive: true });
    await fs.mkdir('public/uploads/gallery', { recursive: true });
    await fs.writeFile('.data/workouts/history.json', '{"v":1}');
    await fs.writeFile('.data/party/ROOM.json', '{}');
    // The AI connection's key never goes into a backup.
    await fs.mkdir('.data/ai', { recursive: true });
    await fs.writeFile('.data/ai/settings.json', '{"apiKey":"sk-secret"}');
    // Nor do the phones' push addresses, the push keys or anyone's private calendar address.
    const secrets = ['.data/push/keys.json', '.data/push/users/u1.json', '.data/calendar/u1.json', '.data/wall/h1.json'];
    for (const file of secrets) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, '{}'); }
    await fs.writeFile('public/uploads/gallery/albums.json', '[]');
    await fs.writeFile('public/uploads/gallery/photo.jpg', 'jpeg');
    const { createBackup, listBackups, restoreBackup, collectBackupFiles } = await import('./backup');

    const files = await collectBackupFiles(false);
    assert.deepEqual(files.sort(), ['.data/workouts/history.json', 'public/uploads/gallery/albums.json']);
    assert.ok((await collectBackupFiles(true)).includes('public/uploads/gallery/photo.jpg'));

    const made = await createBackup('manual');
    await fs.writeFile('.data/workouts/history.json', '{"v":2}');
    const { restored, safetyBackup } = await restoreBackup(made.name);
    assert.equal(restored, 2);
    assert.equal(await fs.readFile('.data/workouts/history.json', 'utf-8'), '{"v":1}');
    const names = (await listBackups()).map((b) => b.name);
    assert.ok(names.includes(made.name) && names.includes(safetyBackup));
    await assert.rejects(() => restoreBackup('../../etc/passwd'));
    const { isRestorablePath } = await import('./backup');
    assert.equal(isRestorablePath('.data/ai/settings.json'), false, 'a backup can’t put an AI key in place');
    for (const file of secrets) assert.equal(isRestorablePath(file), false, file);
    assert.equal(isRestorablePath('.data/reminders/u1.json'), true);
  } finally {
    process.chdir(cwd);
  }
});

test('backups keep every account’s data, and say what photos they leave out', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const kept = [
      '.data/journal/u1.json', '.data/private-posts/u1/posts.json', '.data/private-posts/u1/images/a.webp',
      '.data/habits/u1.json', '.data/chores/h1.json', '.data/daily/attempts/u1.json', '.data/recipes/recipes.json',
      '.data/recipes/kitchen/abc.json', '.data/workouts/photos/p.webp', '.data/loop-lab/u1.json', '.data/golf-saved-games.json',
      'public/uploads/recipes/dish.webp', 'public/uploads/blog/posts.json', 'public/content/profile.json',
    ];
    for (const file of [...kept, 'public/uploads/gallery/photo.jpg', 'public/uploads/library/book.pdf']) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, 'data');
    }
    const { backupCoverage, collectBackupFiles } = await import('./backup');
    assert.deepEqual((await collectBackupFiles(false)).sort(), [...kept].sort());
    const areas = await backupCoverage(false);
    assert.equal(areas.find((a) => a.label === 'Journals')?.files, 1);
    assert.equal(areas.find((a) => a.label === 'Recipes, meal plans & grocery lists')?.files, 3);
    assert.equal(areas.find((a) => a.label === 'Gallery')?.leftOutFiles, 1);
    assert.ok((await backupCoverage(true)).every((a) => a.leftOutFiles === 0));
  } finally {
    process.chdir(cwd);
  }
});

test('checkBackupDrive refuses a missing drive and a same-drive folder when a separate drive is required', async () => {
  const { checkBackupDrive, defaultSettings: d } = await import('./backup');
  const missing = await checkBackupDrive({ ...d(), dir: '/definitely/not/mounted/backups', requireSeparateDrive: false });
  assert.equal(missing.ok, false);
  const sameDrive = await checkBackupDrive({ ...d(), dir: path.join(process.cwd(), 'backups'), requireSeparateDrive: true });
  assert.equal(sameDrive.ok, false);
  const allowed = await checkBackupDrive({ ...d(), dir: path.join(process.cwd(), 'backups'), requireSeparateDrive: false });
  assert.equal(allowed.ok, true);
  assert.ok((allowed.freeBytes ?? 0) > 0);
});

test('restoreBackup never prunes the older backup currently being restored', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-prune-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await fs.mkdir('.data/workouts', { recursive: true });
    const backupsDir = path.join(dir, 'backups');
    const { saveBackupSettings, createBackup, listBackups, restoreBackup, defaultSettings: d } = await import('./backup');
    await saveBackupSettings({ ...d(), dir: backupsDir, keep: 10, requireSeparateDrive: false });

    await fs.writeFile('.data/workouts/history.json', '{"v":"oldest"}');
    const madeOld = await createBackup('old');
    const oldName = 'backup-2020-01-01-000000-old.zip';
    await fs.rename(path.join(backupsDir, madeOld.name), path.join(backupsDir, oldName));

    await fs.writeFile('.data/workouts/history.json', '{"v":"mid"}');
    const madeMid = await createBackup('mid');
    const midName = 'backup-2021-01-01-000000-mid.zip';
    await fs.rename(path.join(backupsDir, madeMid.name), path.join(backupsDir, midName));

    // Lower keep to 1 right before restore so pruning must keep safetyBackup + oldName while removing midName.
    await saveBackupSettings({ ...d(), dir: backupsDir, keep: 1, requireSeparateDrive: false });
    await fs.writeFile('.data/workouts/history.json', '{"v":"current"}');
    const { restored, safetyBackup } = await restoreBackup(oldName);
    assert.equal(restored, 1);
    assert.equal(await fs.readFile('.data/workouts/history.json', 'utf-8'), '{"v":"oldest"}');

    const names = (await listBackups()).map((b) => b.name);
    assert.ok(names.includes(safetyBackup), 'safety backup is kept');
    assert.ok(names.includes(oldName), 'restored older backup is excluded from pruning');
    assert.ok(!names.includes(midName), 'unexcluded older backup beyond keep limit is pruned');
  } finally {
    process.chdir(cwd);
    await fs.rm(dir, { recursive: true, force: true });
  }
});
