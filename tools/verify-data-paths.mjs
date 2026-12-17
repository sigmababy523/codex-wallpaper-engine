import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isInstallUploadDir, mergeUploadDirs, normalizeDir, readRegistryEnv, resolveSharedDataDir, sameDir } from '../server/data-paths.mjs';
import { updateHelperEnv } from '../server/updates.mjs';

const root = mkdtempSync(join(tmpdir(), 'cwpe-data-paths-'));
try {
  const installData = join(root, 'install', 'data');
  const shared = join(root, 'shared');
  const home = join(root, 'home');
  mkdirSync(join(installData, 'uploads'), { recursive: true });
  mkdirSync(join(shared, 'uploads'), { recursive: true });
  mkdirSync(join(home, 'uploads'), { recursive: true });

  assert.equal(normalizeDir(`"${installData}"`), resolve(installData));
  assert.equal(normalizeDir('  '), '');
  if (process.platform === 'win32') assert.equal(sameDir(installData.toUpperCase(), installData), true);
  assert.equal(isInstallUploadDir(join(installData, 'uploads'), installData), true);
  assert.equal(isInstallUploadDir(join(shared, 'uploads'), installData), false);

  assert.equal(resolveSharedDataDir({
    inherited: installData,
    saved: shared,
    registry: home,
    installDataDir: installData,
    platform: 'win32',
  }), resolve(shared));
  assert.equal(resolveSharedDataDir({
    inherited: installData,
    installDataDir: installData,
    platform: 'win32',
  }), '');

  const regOut = readRegistryEnv('DSH_WE_DATA_DIR', {
    platform: 'win32',
    execFile: () => shared,
  });
  assert.equal(regOut, shared);
  assert.equal(readRegistryEnv('DSH_WE_DATA_DIR', { platform: 'win32', execFile: () => '' }), '');

  const src = join(root, 'broken', 'uploads');
  const dst = join(root, 'good', 'uploads');
  mkdirSync(src, { recursive: true });
  mkdirSync(dst, { recursive: true });
  writeFileSync(join(src, 'up-a.jpg'), 'new-a');
  writeFileSync(join(src, 'readme.txt'), 'ignore');
  writeFileSync(join(src, '.meta.json'), JSON.stringify({
    'up-a': { title: 'A', sha256: 'aaa' },
    'up-b': { title: 'B' },
  }));
  writeFileSync(join(dst, 'up-a.jpg'), 'old-a');
  writeFileSync(join(dst, 'up-b.png'), 'b');
  writeFileSync(join(dst, '.meta.json'), JSON.stringify({
    'up-b': { title: 'B-old' },
    'up-c': { title: 'C' },
  }));

  assert.deepEqual(mergeUploadDirs(src, dst), { copied: 0, skipped: 1, meta: 1 });
  assert.equal(readFileSync(join(dst, 'up-a.jpg'), 'utf8'), 'old-a');
  assert.deepEqual(JSON.parse(readFileSync(join(dst, '.meta.json'), 'utf8')), {
    'up-b': { title: 'B-old' },
    'up-c': { title: 'C' },
    'up-a': { title: 'A', sha256: 'aaa' },
  });

  writeFileSync(join(src, 'up-d.mp4'), 'd');
  assert.deepEqual(mergeUploadDirs(src, dst), { copied: 1, skipped: 1, meta: 0 });

  const emptySrc = join(root, 'empty', 'uploads');
  const emptyDst = join(root, 'new', 'uploads');
  mkdirSync(emptySrc, { recursive: true });
  assert.deepEqual(mergeUploadDirs(emptySrc, emptyDst), { copied: 0, skipped: 0, meta: 0 });
  assert.equal(existsSync(emptyDst), false);

  assert.equal(updateHelperEnv({ DSH_WE_DATA_DIR: installData, CWPE_SHARED_DATA_DIR: shared }).DSH_WE_DATA_DIR, shared);
  assert.equal(updateHelperEnv({ DSH_WE_DATA_DIR: installData }).DSH_WE_DATA_DIR, undefined);
  assert.equal(updateHelperEnv({
    DSH_WE_DATA_DIR: installData,
    CWPE_SHARED_DATA_DIR: shared,
    CWPE_UPLOAD_DIR: join(shared, 'uploads'),
    DSH_WE_UPLOAD_DIR: join(installData, 'uploads'),
  }).DSH_WE_UPLOAD_DIR, join(shared, 'uploads'));
  assert.equal(updateHelperEnv({ DSH_WE_UPLOAD_DIR: join(installData, 'uploads') }).DSH_WE_UPLOAD_DIR, undefined);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('Shared data path and upload recovery checks passed');
