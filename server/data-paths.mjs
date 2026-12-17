/**
 * data-paths.mjs — 找回与 DSH 共用的数据目录，并把误落到安装目录的上传补回原库。
 *
 * standalone 会把 DSH_WE_DATA_DIR 覆盖成安装目录的 data\，避免两边配置互相写。
 * 旧版自动更新把这个覆盖后的值原样传给了安装器，下一次启动时就会把安装目录的空
 * uploads 当成共享库。这里只做两件事：从调用方/配置/注册表/home 里选回真正的
 * 共享目录（排除安装目录），再提供一次只补缺、不覆盖的合并。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, constants } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const UPLOAD_FILE_RE = /^(up-[a-z0-9-]+)\.(mp4|jpg|jpeg|png)$/i;

export function normalizeDir(value) {
  let s = String(value || '').trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    s = s.slice(1, -1).trim();
  }
  return s ? resolve(s) : '';
}

export function sameDir(a, b, platform = process.platform) {
  const x = normalizeDir(a);
  const y = normalizeDir(b);
  if (!x || !y) return false;
  return platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/** 安装目录自己的默认上传目录（被旧更新器误传进环境变量的那个路径）。 */
export function isInstallUploadDir(uploadDir, installDataDir, platform = process.platform) {
  return !!uploadDir && !!installDataDir
    && sameDir(uploadDir, join(installDataDir, 'uploads'), platform);
}

/** 读取用户/系统环境变量在注册表里的原始值；非 Windows 或查询失败返回空串。 */
export function readRegistryEnv(name, { platform = process.platform, execFile = execFileSync } = {}) {
  if (platform !== 'win32' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || ''))) return '';
  // 这里不用 reg.exe 文本输出：重定向时它走控制台代码页，中文路径会被读成乱码。
  // PowerShell 直接取环境变量，并显式按 UTF-8 输出。
  const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  for (const scope of ['User', 'Machine']) {
    try {
      const script = [
        '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
        `$v = [Environment]::GetEnvironmentVariable('${name}','${scope}')`,
        'if ($v) { $v = [Environment]::ExpandEnvironmentVariables($v); [Console]::Out.Write($v) }',
      ].join('; ');
      const out = execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
      });
      const value = String(out).trim();
      if (value) return value;
    } catch { /* 没有这个值/没有权限时继续找下一个位置 */ }
  }
  return '';
}

/**
 * 按调用方传入 → 上次记录 → 注册表 → home 的顺序选共享数据目录。
 * 安装目录自己的 data 永远不参与；全部不存在时返回空串，调用方再退回本地目录。
 */
export function resolveSharedDataDir({ inherited = '', saved = '', registry = '', home = '', installDataDir = '', platform = process.platform } = {}) {
  const internal = normalizeDir(installDataDir);
  const seen = new Set();
  for (const raw of [inherited, saved, registry, home]) {
    const dir = normalizeDir(raw);
    if (!dir) continue;
    if (internal && sameDir(dir, internal, platform)) continue;
    const key = platform === 'win32' ? dir.toLowerCase() : dir;
    if (seen.has(key)) continue;
    seen.add(key);
    return dir;
  }
  return '';
}

function readMeta(p) {
  try {
    const o = JSON.parse(readFileSync(p, 'utf8'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

/**
 * 把 source 里存在的上传文件/元数据补到 target，目标已有的文件一律不覆盖。
 * 只认插件的 up-*.ext 与 .meta.json；不删除源目录，也不移动用户文件。
 */
export function mergeUploadDirs(source, target, { platform = process.platform } = {}) {
  const src = normalizeDir(source);
  const dst = normalizeDir(target);
  if (!src || !dst || sameDir(src, dst, platform) || !existsSync(src)) return { copied: 0, skipped: 0, meta: 0 };
  const uploads = readdirSync(src).filter((name) => UPLOAD_FILE_RE.test(name));
  const srcMeta = readMeta(join(src, '.meta.json'));
  const srcMetaEntries = Object.entries(srcMeta);
  if (!uploads.length && !srcMetaEntries.length) return { copied: 0, skipped: 0, meta: 0 };

  mkdirSync(dst, { recursive: true });
  let copied = 0;
  let skipped = 0;
  for (const name of uploads) {
    const from = join(src, name);
    const to = join(dst, name);
    if (existsSync(to)) { skipped += 1; continue; }
    try {
      copyFileSync(from, to, constants.COPYFILE_EXCL);
      copied += 1;
    } catch {
      skipped += 1;
    }
  }

  const dstMetaPath = join(dst, '.meta.json');
  const dstMeta = readMeta(dstMetaPath);
  let meta = 0;
  for (const [id, value] of srcMetaEntries) {
    if (Object.prototype.hasOwnProperty.call(dstMeta, id)) continue;
    dstMeta[id] = value;
    meta += 1;
  }
  if (meta) {
    const tmp = join(dst, `.meta.json.cwpe-${process.pid}-${Date.now()}`);
    writeFileSync(tmp, JSON.stringify(dstMeta), 'utf8');
    renameSync(tmp, dstMetaPath);
  }
  return { copied, skipped, meta };
}
