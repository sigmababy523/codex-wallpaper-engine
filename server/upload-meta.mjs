/**
 * Rename a single uploaded wallpaper in <uploads>/.meta.json.
 *
 * The wallpaper plugin owns the upload store inside its own process; there is
 * no public rename route. Read-modify-write here keeps every existing field
 * (sha256, contentrating, future fields) and publishes atomically so a rename
 * can never lose dedupe/rating metadata. Renames are serialized inside this
 * process; callers should not run one while an upload/remove is in flight.
 */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ui } from './i18n.mjs';

const ID_RE = /^up-[a-z0-9-]+$/i;
const MEDIA_EXT = ['jpg', 'jpeg', 'png', 'mp4'];
let queue = Promise.resolve();

function normalizeTitle(value) {
  const cleaned = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, 80).join('');
}

function hasMediaFile(dir, id) {
  return MEDIA_EXT.some((ext) => existsSync(join(dir, id + '.' + ext)));
}

async function renameNow(dir, id, rawTitle) {
  const uploadId = String(id || '').trim();
  if (!ID_RE.test(uploadId) || uploadId.startsWith('up-dir-')) {
    throw Object.assign(new Error(ui('只能重命名单个上传的图片或视频', 'Only a single uploaded image or video can be renamed')), { code: 'EINVAL' });
  }
  const title = normalizeTitle(rawTitle);
  if (!title) throw Object.assign(new Error(ui('名称不能为空', 'Name cannot be empty')), { code: 'EINVAL' });

  const metaPath = join(dir, '.meta.json');
  let meta = {};
  if (existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(readFileSync(metaPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      meta = parsed;
    } catch {
      throw Object.assign(new Error(ui('上传元数据文件损坏，未修改名称', 'Upload metadata file is corrupted; the name was not changed')), { code: 'EMETA' });
    }
  }

  const existing = meta[uploadId];
  if (existing === undefined) {
    if (!hasMediaFile(dir, uploadId)) {
      throw Object.assign(new Error(ui('找不到这张上传壁纸', 'This uploaded wallpaper was not found')), { code: 'ENOENT' });
    }
    meta[uploadId] = { title };
  } else if (typeof existing === 'string') {
    meta[uploadId] = { title, sha256: null };
  } else if (existing && typeof existing === 'object') {
    meta[uploadId] = Object.assign({}, existing, { title });
  } else {
    meta[uploadId] = { title };
  }

  const tmp = metaPath + '.cwpe-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(meta), 'utf8');
    renameSync(tmp, metaPath);
  } catch (err) {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
  return { id: uploadId, title };
}

export function renameUploadMeta(dir, id, title) {
  const job = queue.then(() => renameNow(dir, id, title));
  queue = job.catch(() => {});
  return job;
}
