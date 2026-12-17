import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const repo = 'sigmababy523/codex-wallpaper-engine';
const versionFile = new URL('./version.json', import.meta.url);
const RESULT_FILE = new URL('../data/update-result.json', import.meta.url);
const MAX_SETUP_BYTES = 512 * 1024 * 1024;
const UPDATE_MS = 15 * 60 * 1000;

/** 更新辅助进程只带回原共享库，不能把安装目录自己的数据路径继续传下去。 */
export function updateHelperEnv(env = process.env) {
  const next = { ...env };
  const shared = String(env.CWPE_SHARED_DATA_DIR || '').trim();
  if (shared) {
    next.DSH_WE_DATA_DIR = shared;
  } else {
    delete next.DSH_WE_DATA_DIR;
    delete next.CWPE_SHARED_DATA_DIR;
  }
  const upload = String(env.CWPE_UPLOAD_DIR || '').trim();
  if (upload) {
    next.DSH_WE_UPLOAD_DIR = upload;
    next.CWPE_UPLOAD_DIR = upload;
  } else {
    delete next.DSH_WE_UPLOAD_DIR;
    delete next.CWPE_UPLOAD_DIR;
  }
  return next;
}

export function localVersion() {
  const file = existsSync(versionFile) ? versionFile : new URL('../package.json', import.meta.url);
  return JSON.parse(readFileSync(file, 'utf8')).version;
}

function parts(value) {
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value)) throw new Error('Invalid release version');
  return value.split('.').map(Number);
}

export function releaseInfo(release, current = localVersion()) {
  const latest = release.tag_name?.replace(/^v/, '');
  const local = parts(current);
  const remote = parts(latest);
  if (release.draft || release.prerelease || release.tag_name !== `v${latest}`) throw new Error('Not stable');
  const index = remote.findIndex((n, i) => n !== local[i]);
  const available = index !== -1 && remote[index] > local[index];
  const file = `cwpe-${latest}-setup.exe`;
  const url = `https://github.com/${repo}/releases/download/v${latest}/${file}`;
  const asset = available && release.assets?.find(a => a.state === 'uploaded' && a.size > 0 &&
    a.name === file && a.browser_download_url === url);
  if (available && !asset) throw new Error('Installer unavailable');
  const digest = available ? String(asset.digest || '') : '';
  const sha256 = /^sha256:[0-9a-f]{64}$/i.test(digest) ? digest.slice(7).toLowerCase() : null;
  return {
    current, latest, available,
    download: available ? url : null,
    size: available ? asset.size : null,
    sha256,
  };
}

let pending;
export function checkUpdate() {
  const version = localVersion();
  // Multiple windows may start together. Share the in-flight request, not a stale result.
  return pending ??= fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `CodexWallpaper/${version}` },
    signal: AbortSignal.timeout(12000),
  }).then(async res => {
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return releaseInfo(await res.json(), version);
  }).finally(() => { pending = undefined; });
}

let job = null;

export function updateStatus() {
  const current = localVersion();
  let status = job ? { ...job } : { state: 'idle' };
  try {
    if (job && existsSync(RESULT_FILE)) {
      const r = JSON.parse(readFileSync(RESULT_FILE, 'utf8'));
      if (r && r.version === job.version && r.state === 'error') {
        status = { ...status, state: 'error', message: String(r.message || '安装失败').slice(0, 200), percent: 0 };
      }
    }
  } catch { /* ignore */ }
  return { ...status, current };
}

export async function startUpdate(root) {
  if (job && job.state !== 'error') return { ok: true, ...updateStatus() };
  let info;
  try {
    info = await checkUpdate();
  } catch {
    return { ok: false, error: 'update-unavailable', message: '检查更新失败，请稍后再试', ...updateStatus() };
  }
  if (!info.available) return { ok: false, error: 'no-update', message: '已经是最新版本', ...updateStatus() };
  const version = info.latest;
  const exe = join(tmpdir(), 'cwpe-update', `cwpe-${version}-setup.exe`);
  try {
    mkdirSync(dirname(exe), { recursive: true });
    if (existsSync(RESULT_FILE)) unlinkSync(RESULT_FILE);
  } catch (err) {
    return { ok: false, error: 'update-failed', message: '无法准备更新目录：' + String((err && err.message) || err).slice(0, 160), ...updateStatus() };
  }
  job = { state: 'downloading', version, received: 0, total: Number(info.size) || 0, percent: 0, message: '正在下载安装包' };
  void runDownload(info, exe, version, root);
  return { ok: true, ...updateStatus() };
}

async function hashFile(path) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const rs = createReadStream(path);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', reject);
    rs.on('end', resolve);
  });
  return hash.digest('hex');
}

async function runDownload(info, exe, version, root) {
  let ws = null;
  try {
    const started = Date.now();
    let received = existsSync(exe) ? statSync(exe).size : 0;
    let total = Number(info.size) || 0;
    let attempt = 0;
    for (;;) {
      attempt++;
      if (attempt > 12) throw new Error('下载多次中断，请检查网络后重试');
      if (Date.now() - started > UPDATE_MS) throw new Error('下载超时，请重试');
      received = existsSync(exe) ? statSync(exe).size : 0;
      job.state = 'downloading';
      job.message = attempt > 1 ? `下载中断，正在续传（第 ${attempt} 次）` : '正在下载安装包';
      job.received = received;
      job.total = Math.max(total, received);
      job.percent = job.total ? Math.min(99, Math.floor((received / job.total) * 100)) : 0;
      let progressed = false;
      try {
        const headers = { Accept: 'application/octet-stream', 'User-Agent': `CodexWallpaper/${info.current}` };
        if (received > 0) headers.Range = `bytes=${received}-`;
        const res = await fetch(info.download, { headers, signal: AbortSignal.timeout(10 * 60 * 1000) });
        if (res.status === 416 && total && received >= total) { try { await res.body?.cancel(); } catch { /* ignore */ } break; }
        if (res.status !== 200 && res.status !== 206) throw new Error(`下载安装包失败（HTTP ${res.status}）`);
        if (!res.body) throw new Error('下载安装包失败（空响应）');
        if (res.status === 200 && received > 0) { received = 0; total = 0; }
        if (res.status === 206) {
          const m = /bytes\s+(\d+)-/.exec(res.headers.get('content-range') || '');
          if (!m || Number(m[1]) !== received) throw new Error('续传分段不匹配');
        }
        const len = Number(res.headers.get('content-length')) || 0;
        if (!total) total = received + len;
        if (total > MAX_SETUP_BYTES) throw new Error('安装包超过大小上限');
        job.total = total;
        ws = createWriteStream(exe, { flags: received > 0 ? 'a' : 'w' });
        let painted = 0;
        for await (const chunk of res.body) {
          const buf = Buffer.from(chunk);
          received += buf.length;
          if (received > MAX_SETUP_BYTES) throw new Error('安装包超过大小上限');
          await new Promise((resolve, reject) => ws.write(buf, (err) => (err ? reject(err) : resolve())));
          progressed = true;
          const now = Date.now();
          if (now - painted > 250) {
            painted = now;
            job.received = received;
            job.total = Math.max(total, received);
            job.percent = job.total ? Math.min(99, Math.floor((received / job.total) * 100)) : 0;
          }
        }
        await new Promise((resolve, reject) => { ws.once('finish', resolve); ws.once('error', reject); ws.end(); });
        ws = null;
        const have = existsSync(exe) ? statSync(exe).size : 0;
        if (total && have < total) throw new Error('下载未完成');
        if (total && have > total) throw new Error('安装包大小异常');
        received = have;
        break;
      } catch (err) {
        try { if (ws) ws.destroy(); } catch { /* ignore */ }
        ws = null;
        if (!progressed) await new Promise((r) => setTimeout(r, 1500));
      }
    }
    job.received = received;
    job.percent = 100;
    if (info.size && received !== info.size) {
      try { unlinkSync(exe); } catch { /* ignore */ }
      throw new Error('安装包大小校验失败');
    }
    if (info.sha256) {
      const got = await hashFile(exe);
      if (got !== info.sha256) {
        try { unlinkSync(exe); } catch { /* ignore */ }
        throw new Error('安装包内容校验失败');
      }
    }
    const fd = openSync(exe, 'r');
    const head = Buffer.alloc(2);
    readSync(fd, head, 0, 2, 0);
    closeSync(fd);
    if (head.toString('latin1') !== 'MZ') throw new Error('下载的文件不是有效的安装程序');
    const helper = join(root, 'server', 'update-helper.mjs');
    if (!existsSync(helper)) throw new Error('缺少更新辅助程序');
    job.state = 'installing';
    job.message = '正在启动安装程序';
    const child = spawn(process.execPath, [helper, exe, root, version, String(process.pid)], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: dirname(helper),
      env: updateHelperEnv(process.env),
    });
    child.on('error', () => { job.state = 'error'; job.message = '无法启动安装程序'; });
    child.unref();
    job.state = 'restarting';
    job.message = '正在安装并重启壁纸服务';
  } catch (err) {
    try { if (ws) ws.destroy(); } catch { /* ignore */ }
    if (job) {
      job.state = 'error';
      job.percent = 0;
      job.message = String((err && err.message) || err).slice(0, 180);
    }
  }
}
