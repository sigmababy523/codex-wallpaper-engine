// node tools/verify-upload-meta.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renameUploadMeta } from '../server/upload-meta.mjs';

const root = mkdtempSync(join(tmpdir(), 'cwpe-rename-'));
try {
  const dir = join(root, 'uploads');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'up-a1.png'), 'png');
  writeFileSync(join(dir, 'up-b2.jpg'), 'jpg');
  writeFileSync(join(dir, 'up-c3.mp4'), 'mp4');
  writeFileSync(join(dir, '.meta.json'), JSON.stringify({
    'up-a1': { title: '旧名字', sha256: 'abc', contentrating: 'PG13', extra: [1, 2] },
    'up-b2': 'legacy-title',
  }));

  await renameUploadMeta(dir, 'up-a1', '  新  名字\n测试  ');
  let meta = JSON.parse(readFileSync(join(dir, '.meta.json'), 'utf8'));
  assert.deepEqual(meta['up-a1'], { title: '新 名字 测试', sha256: 'abc', contentrating: 'PG13', extra: [1, 2] });
  await renameUploadMeta(dir, 'up-b2', '第二张');
  meta = JSON.parse(readFileSync(join(dir, '.meta.json'), 'utf8'));
  assert.deepEqual(meta['up-b2'], { title: '第二张', sha256: null });
  await renameUploadMeta(dir, 'up-c3', '新增元数据');
  meta = JSON.parse(readFileSync(join(dir, '.meta.json'), 'utf8'));
  assert.deepEqual(meta['up-c3'], { title: '新增元数据' });

  await assert.rejects(renameUploadMeta(dir, 'up-a1', '   '), /名称不能为空/);
  await assert.rejects(renameUploadMeta(dir, '../x', 'x'), /只能重命名/);
  await assert.rejects(renameUploadMeta(dir, 'up-dir-proj', 'x'), /只能重命名/);
  await assert.rejects(renameUploadMeta(dir, 'up-missing', 'x'), /找不到/);
  await renameUploadMeta(dir, 'up-a1', '字'.repeat(81));
  meta = JSON.parse(readFileSync(join(dir, '.meta.json'), 'utf8'));
  assert.equal(Array.from(meta['up-a1'].title).length, 80, 'title must be clamped to 80 chars');

  await Promise.all([
    renameUploadMeta(dir, 'up-a1', '并发 A'),
    renameUploadMeta(dir, 'up-b2', '并发 B'),
  ]);
  meta = JSON.parse(readFileSync(join(dir, '.meta.json'), 'utf8'));
  assert.equal(meta['up-a1'].title, '并发 A');
  assert.equal(meta['up-b2'].title, '并发 B');
  assert.equal(meta['up-a1'].sha256, 'abc');

  writeFileSync(join(dir, '.meta.json'), '{broken');
  await assert.rejects(renameUploadMeta(dir, 'up-a1', '不应写入'), /元数据文件损坏/);
  assert.equal(readFileSync(join(dir, '.meta.json'), 'utf8'), '{broken');

  const clean = join(root, 'clean');
  mkdirSync(clean, { recursive: true });
  writeFileSync(join(clean, 'up-ok.png'), 'x');
  await renameUploadMeta(clean, 'up-ok', '无 meta 改名');
  assert.ok(existsSync(join(clean, '.meta.json')));
  console.log('upload rename metadata checks passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
