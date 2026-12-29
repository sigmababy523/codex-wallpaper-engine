import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, statSync, unlinkSync, readdirSync, rmSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { systemProxyUrl } from './system-proxy.mjs';
import { getUiLanguage, ui } from './i18n.mjs';

const repo = 'sigmababy523/codex-wallpaper-engine';
const versionFile = new URL('./version.json', import.meta.url);
const RESULT_FILE = new URL('../data/update-result.json', import.meta.url);
const MAX_SETUP_BYTES = 512 * 1024 * 1024;
const UPDATE_MS = 15 * 60 * 1000;
const UPDATE_DIR = join(tmpdir(), 'cwpe-update');
const SETUP_FILE_RE = /^cwpe-[0-9][0-9A-Za-z._-]*-setup\.exe$/i;
const PARALLEL_MIN_BYTES = 1024 * 1024;
const PARALLEL_CHUNK_BYTES = 512 * 1024;
const PARALLEL_CONNECTIONS = 4;
const MIRROR_PREFIXES = [
  'https://gh-proxy.com/',
  'https://gh-proxy.org/',
  'https://ghproxy.net/',
];
const ROUTE_PROBE_BYTES = 64 * 1024;
const ROUTE_PROBE_TIMEOUT_MS = 4000;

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

// updateStatus 每 10s 被每个窗口轮询一次：版本文件没变就别反复读盘 + JSON.parse。
let versionDocCache = { sig: '', doc: null };
function localVersionDoc() {
  const installed = existsSync(versionFile);
  const file = installed ? versionFile : new URL('../package.json', import.meta.url);
  const sig = `${installed ? 'v' : 'p'}:${fileSignature(file)}`;
  if (versionDocCache.sig === sig) return versionDocCache.doc;
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  versionDocCache = { sig, doc };
  return doc;
}

export function localVersion() {
  return localVersionDoc().version;
}

/** 当前安装版本的发布说明：安装包写进 version.json（notes / notesEn），开发目录回退到仓库的 RELEASE_NOTES.md。 */
const localNotesCache = new Map();

function fileSignature(file) {
  try { const st = statSync(file); return `${st.mtimeMs}:${st.size}`; } catch { return 'none'; }
}

function cachedText(key, sig, read) {
  const hit = localNotesCache.get(key);
  if (hit && hit.sig === sig) return hit.value;
  const value = read();
  localNotesCache.set(key, { sig, value });
  return value;
}

export function localReleaseNotes(lang = getUiLanguage()) {
  try {
    const file = existsSync(versionFile) ? versionFile : new URL('../package.json', import.meta.url);
    const notesFile = new URL(lang === 'en' ? '../RELEASE_NOTES.en.md' : '../RELEASE_NOTES.md', import.meta.url);
    const sig = `${fileSignature(file)}|${fileSignature(notesFile)}`;
    return cachedText(`local:${lang}`, sig, () => {
      const doc = localVersionDoc();
      if (lang === 'en') {
        if (typeof doc.notesEn === 'string' && doc.notesEn.trim()) return doc.notesEn.replace(/\r\n?/g, '\n').trim();
        if (typeof doc.notes === 'string') return doc.notes.replace(/\r\n?/g, '\n').trim();
      } else if (typeof doc.notes === 'string') {
        return doc.notes.replace(/\r\n?/g, '\n').trim();
      }
      const md = readFileSync(notesFile, 'utf8');
      const section = md.split(/^## /m).find((s) => s.startsWith(`${doc.version} `));
      return section ? releaseNotes(section, lang) : '';
    });
  } catch { return ''; }
}

function parts(value) {
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value)) throw new Error('Invalid release version');
  return value.split('.').map(Number);
}

/** 双语发布说明：GitHub Release body 用 <!-- cwpe-lang:zh --> / <!-- cwpe-lang:en --> 标记块包住两种语言。 */
function releaseNotesBlock(body, lang) {
  const text = String(body || '').replace(/\r\n?/g, '\n');
  const pick = (tag) => {
    const m = new RegExp(`<!--\\s*cwpe-lang:${tag}\\s*-->([\\s\\S]*?)<!--\\s*/cwpe-lang:${tag}\\s*-->`).exec(text);
    return m ? m[1].trim() : '';
  };
  const zh = pick('zh');
  const en = pick('en');
  if (!zh && !en) return text;
  return lang === 'en' ? (en || zh) : (zh || en);
}

/** 换行与 Markdown 清洗；首行「v1.2.3 · 标题」去掉（面板标题已带版本号）。 */
function cleanReleaseNotes(raw) {
  const lines = String(raw || '').replace(/\r\n?/g, '\n').trim().split('\n');
  if (lines.length > 1 && /^v?\d+\.\d+\.\d+\b/.test(lines[0].trim())) lines.shift();
  const text = lines.join('\n')
    .replace(/^[-*]\s+/gm, '• ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
  return text.slice(0, 4000);
}

/** 发布说明转成面板可直接显示的纯文本。 */
export function releaseNotes(body, lang = getUiLanguage()) {
  return cleanReleaseNotes(releaseNotesBlock(body, lang));
}

/** 优先用 release 附件里的双语说明（新格式），否则回退到 body 标记 / 旧格式。 */
function localizedNotes(source, lang) {
  const pair = source && source.cwpeLangNotes;
  if (pair && typeof pair === 'object') {
    const raw = lang === 'en' ? (pair.en || pair.zh) : (pair.zh || pair.en);
    if (typeof raw === 'string' && raw.trim()) return cleanReleaseNotes(raw);
  }
  return releaseNotes(source && source.releaseBody, lang);
}

export function releaseInfo(release, current = localVersion(), lang = getUiLanguage()) {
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
  const info = {
    current, latest, available,
    download: available ? url : null,
    size: available ? asset.size : null,
    sha256,
    notes: localizedNotes({ releaseBody: release.body, cwpeLangNotes: release.cwpeLangNotes }, lang),
  };
  Object.defineProperty(info, 'releaseBody', { value: release.body, enumerable: false });
  if (release.cwpeLangNotes) Object.defineProperty(info, 'cwpeLangNotes', { value: release.cwpeLangNotes, enumerable: false });
  return info;
}

/** job 里的 notes 用当前界面语言重新生成（语言可能在上一次检查之后切换）。 */
function withCurrentNotes(info) {
  if (typeof info.releaseBody === 'string' || info.cwpeLangNotes) info.notes = localizedNotes(info, getUiLanguage());
  return info;
}

const notesAssetLoads = new Map();

/** 2.4.0 起英文说明放在 release 附件里，旧客户端只看到纯中文正文，不会露出语言标记。 */
async function releaseWithLocalizedNotes(release, lang) {
  if (lang !== 'en') return release;
  const body = String(release.body || '');
  if (/<!--\s*cwpe-lang:en\s*-->/.test(body)) return release;
  const latest = String(release.tag_name || '').replace(/^v/, '');
  const asset = (release.assets || []).find((a) => a && a.name === `cwpe-${latest}-notes.json` &&
    a.state === 'uploaded' && a.size > 0 && a.browser_download_url);
  if (!asset) return release;
  let load = notesAssetLoads.get(asset.browser_download_url);
  if (!load) {
    load = fetch(asset.browser_download_url, {
      headers: { 'User-Agent': 'CodexWallpaper' },
      signal: AbortSignal.timeout(8000),
    }).then(async (res) => {
      if (!res.ok) throw new Error(`notes ${res.status}`);
      return res.json();
    }).catch(() => null).finally(() => { notesAssetLoads.delete(asset.browser_download_url); });
    notesAssetLoads.set(asset.browser_download_url, load);
  }
  const doc = await load;
  if (!doc || typeof doc !== 'object') return release;
  const zh = typeof doc.zh === 'string' ? doc.zh : '';
  const en = typeof doc.en === 'string' ? doc.en : '';
  if (!zh && !en) return release;
  return { ...release, cwpeLangNotes: { zh, en } };
}

let pending;
export async function checkUpdate() {
  const version = localVersion();
  const lang = getUiLanguage();
  // Multiple windows may start together. Share the in-flight request, not a stale result.
  pending ??= fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `CodexWallpaper/${version}` },
    signal: AbortSignal.timeout(12000),
  }).then(async res => {
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.json();
  }).finally(() => { pending = undefined; });
  const release = await pending;
  const enriched = await releaseWithLocalizedNotes(release, lang);
  return releaseInfo(enriched, version, lang);
}

let job = null;

function installerPath(version) {
  return join(UPDATE_DIR, `cwpe-${version}-setup.exe`);
}

function cleanupOldInstallers(keepPath) {
  try {
    for (const name of readdirSync(UPDATE_DIR)) {
      const file = join(UPDATE_DIR, name);
      if (name.endsWith('.parts')) {
        if (file !== `${keepPath}.parts`) {
          try { rmSync(file, { recursive: true, force: true }); } catch { /* ignore */ }
        }
        continue;
      }
      if (!SETUP_FILE_RE.test(name)) continue;
      if (file === keepPath) continue;
      try { unlinkSync(file); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

export function updateStatus() {
  const current = localVersion();
  let status = job ? { ...job } : { state: 'idle' };
  try {
    if (job && existsSync(RESULT_FILE)) {
      const r = JSON.parse(readFileSync(RESULT_FILE, 'utf8'));
      if (r && r.version === job.version && r.state === 'error') {
        status = { ...status, state: 'error', message: String(r.message || ui('安装失败', 'Installation failed')).slice(0, 200), percent: 0 };
      }
    }
  } catch { /* ignore */ }
  return { ...status, current, ready: status.state === 'ready', releaseNotes: localReleaseNotes(getUiLanguage()) };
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

async function installerReady(path, info) {
  try {
    if (!existsSync(path)) return false;
    const st = statSync(path);
    if (!Number.isSafeInteger(st.size) || st.size < 2 || st.size > MAX_SETUP_BYTES) return false;
    if (info.size && st.size !== info.size) return false;
    const fd = openSync(path, 'r');
    const head = Buffer.alloc(2);
    try { readSync(fd, head, 0, 2, 0); } finally { closeSync(fd); }
    if (head.toString('latin1') !== 'MZ') return false;
    if (info.sha256) return await hashFile(path) === info.sha256;
    return true;
  } catch {
    return false;
  }
}

function beginInstall(root, version) {
  const exe = installerPath(version);
  const helper = join(root, 'server', 'update-helper.mjs');
  const fail = (message) => {
    if (job && job.version === version) {
      job = { ...job, state: 'error', percent: 0, message };
    }
    return { ok: false, error: 'update-failed', message, ...updateStatus() };
  };
  if (!existsSync(exe)) return fail(ui('安装包还没下载好', 'The installer has not finished downloading'));
  if (!existsSync(helper)) return fail(ui('缺少更新辅助程序', 'Missing update helper program'));
  let size = 0;
  try { size = statSync(exe).size; } catch { return fail(ui('安装包不可用', 'Installer is unavailable')); }
  job = {
    ...(job && job.version === version ? job : {}),
    state: 'installing', version,
    received: size, total: size, percent: 100,
    message: ui('正在启动安装程序', 'Starting the installer'),
  };
  let child;
  try {
    child = spawn(process.execPath, [helper, exe, root, version, String(process.pid)], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: dirname(helper),
      env: updateHelperEnv(process.env),
    });
  } catch {
    return fail(ui('无法启动安装程序', 'Could not launch the installer'));
  }
  const myJob = job;
  child.on('error', () => {
    if (job === myJob) job = { ...myJob, state: 'error', percent: 0, message: ui('无法启动安装程序', 'Could not launch the installer') };
  });
  child.unref();
  job = { ...myJob, state: 'installing', message: ui('正在安装并重启壁纸服务', 'Installing and restarting the wallpaper service') };
  return { ok: true, ...updateStatus() };
}

/**
 * 准备更新。默认只下载，不安装；/cwpe/update/apply 仍可用 autoInstall 保持旧客户端兼容。
 * 下载过程在后台进行，调用方通过 updateStatus 轮询百分比和 ready 状态。
 */
export async function startUpdate(root, { autoInstall = false } = {}) {
  if (job && (job.state === 'installing' || job.state === 'restarting')) {
    return { ok: true, ...updateStatus() };
  }
  let info;
  try {
    info = await checkUpdate();
    withCurrentNotes(info);
  } catch {
    return { ok: false, error: 'update-unavailable', message: ui('检查更新失败，请稍后再试', 'Could not check for updates. Please try again later.'), ...updateStatus() };
  }
  if (!info.available) return { ok: false, error: 'no-update', message: ui('已经是最新版本', 'Already on the latest version'), ...updateStatus() };

  const version = info.latest;
  const exe = installerPath(version);

  if (job && job.version === version) {
    // 原地补 notes：下载回调按 job === myJob 判断任务是否还活着，不能换对象。
    if (job.notes !== info.notes) job.notes = info.notes;
    if (job.state === 'downloading') {
      // 旧版客户端点「立即更新」时，后台可能已经在下载；把安装意图补到这个任务上。
      if (autoInstall) job.autoInstall = true;
      return { ok: true, ...updateStatus() };
    }
    if (job.state === 'ready') {
      if (await installerReady(exe, info)) {
        cleanupOldInstallers(exe);
        job = { ...job, received: statSync(exe).size, total: Number(info.size) || statSync(exe).size, percent: 100, message: ui('安装包已下载', 'Installer downloaded'), notes: info.notes };
        if (autoInstall) return beginInstall(root, version);
        return { ok: true, ...updateStatus() };
      }
    }
  }

  let received = 0;
  try {
    mkdirSync(UPDATE_DIR, { recursive: true });
    if (existsSync(RESULT_FILE)) unlinkSync(RESULT_FILE);
    received = existsSync(exe) ? statSync(exe).size : 0;
  } catch (err) {
    return { ok: false, error: 'update-failed', message: ui('无法准备更新目录：', 'Could not prepare the update directory: ') + String((err && err.message) || err).slice(0, 160), ...updateStatus() };
  }

  if (await installerReady(exe, info)) {
    cleanupOldInstallers(exe);
    const size = statSync(exe).size;
    job = { state: 'ready', version, received: size, total: Number(info.size) || size, percent: 100, message: ui('安装包已下载', 'Installer downloaded'), notes: info.notes };
    if (autoInstall) return beginInstall(root, version);
    return { ok: true, ...updateStatus() };
  }

  const total = Number(info.size) || 0;
  const myJob = {
    state: 'downloading', version,
    received, total: Math.max(total, received),
    percent: total ? Math.min(99, Math.floor((received / total) * 100)) : 0,
    message: ui('正在下载安装包', 'Downloading installer'),
    autoInstall: !!autoInstall,
    notes: info.notes,
  };
  job = myJob;
  void runDownload(info, exe, version, root, autoInstall, myJob);
  return { ok: true, ...updateStatus() };
}

/** 后台自动准备：只下载并校验，完成后停在 ready 等待用户点击下载图标。 */
export async function autoPrepareUpdate(root) {
  try {
    return await startUpdate(root, { autoInstall: false });
  } catch {
    return { ok: false, error: 'update-unavailable', ...updateStatus() };
  }
}

/** 用户点击下载图标后调用：只安装已经准备好的安装包，不重新联网检查。 */
export async function installUpdate(root) {
  if (job && (job.state === 'installing' || job.state === 'restarting')) {
    return { ok: true, ...updateStatus() };
  }
  if (job && job.state === 'downloading') {
    return { ok: false, error: 'download-in-progress', message: ui('更新还在下载，请稍候', 'The update is still downloading. Please wait'), ...updateStatus() };
  }
  if (job && job.state === 'ready' && existsSync(installerPath(job.version))) {
    return beginInstall(root, job.version);
  }
  let info;
  try {
    info = await checkUpdate();
    withCurrentNotes(info);
  } catch {
    return { ok: false, error: 'update-unavailable', message: ui('检查更新失败，请稍后再试', 'Could not check for updates. Please try again later.'), ...updateStatus() };
  }
  if (!info.available) return { ok: false, error: 'no-update', message: ui('已经是最新版本', 'Already on the latest version'), ...updateStatus() };
  const exe = installerPath(info.latest);
  if (!(await installerReady(exe, info))) {
    return { ok: false, error: 'not-ready', message: ui('安装包还没下载好', 'The installer has not finished downloading'), ...updateStatus() };
  }
  cleanupOldInstallers(exe);
  const size = statSync(exe).size;
  job = { state: 'ready', version: info.latest, received: size, total: Number(info.size) || size, percent: 100, message: ui('安装包已下载', 'Installer downloaded'), notes: info.notes };
  return beginInstall(root, info.latest);
}

function mirrorPrefixes() {
  if (process.env.CWPE_NO_MIRROR === '1') return [];
  const custom = String(process.env.CWPE_MIRROR_PREFIX || '')
    .split(',').map((item) => item.trim()).filter(Boolean);
  return custom.length ? custom : MIRROR_PREFIXES;
}

/**
 * 候选下载线路：GitHub 直连、若干公开镜像、系统代理。
 * 镜像只对 GitHub release 地址生效；真正的安装包仍会校验大小、SHA-256 和 MZ。
 */
export function downloadRoutes(download, { proxy = '', mirrors = mirrorPrefixes(), connections = PARALLEL_CONNECTIONS } = {}) {
  const url = String(download || '');
  if (!url) return [];
  const routes = [{ id: 'direct', label: ui('直连', 'Direct'), url, proxy: '', connections }];
  if (/^https:\/\/github\.com\//i.test(url)) {
    const seen = new Set();
    for (const value of mirrors) {
      const prefix = String(value || '').trim().replace(/\/+$/, '');
      if (!prefix) continue;
      const mirrored = `${prefix}/${url}`;
      if (seen.has(mirrored)) continue;
      seen.add(mirrored);
      routes.push({ id: `mirror-${routes.length - 1}`, label: ui('镜像', 'Mirror'), url: mirrored, proxy: '', connections });
    }
  }
  if (proxy) routes.push({ id: 'proxy', label: ui('系统代理', 'System proxy'), url, proxy, connections: 1 });
  return routes;
}

async function probeFetchRoute(route, timeoutMs, bytes) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let got = 0;
  let ranged = false;
  try {
    const res = await fetch(route.url, {
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': 'CodexWallpaper/route-probe',
        Range: `bytes=0-${bytes - 1}`,
      },
      signal: controller.signal,
    });
    ranged = res.status === 206;
    if (!res.ok || !res.body) {
      try { await res.body?.cancel(); } catch { /* ignore */ }
      return { ok: false, bytes: 0, ms: Math.max(1, Date.now() - started), ranged, status: res.status };
    }
    const reader = res.body.getReader();
    while (got < bytes) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.byteLength;
    }
    try { await reader.cancel(); } catch { /* ignore */ }
    return { ok: got > 0, bytes: got, ms: Math.max(1, Date.now() - started), ranged, status: res.status };
  } catch (err) {
    return {
      ok: got > 0, bytes: got, ms: Math.max(1, Date.now() - started), ranged,
      error: String((err && err.message) || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function probeCurlRoute(route, timeoutMs, bytes) {
  return new Promise((resolve) => {
    const started = Date.now();
    const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
    const args = [
      '-sS', '-L',
      '--connect-timeout', String(seconds),
      '--max-time', String(seconds),
      '--proxy', route.proxy,
      '--range', `0-${bytes - 1}`,
      '-o', nullDevice,
      '-w', '\n%{http_code} %{size_download}',
      route.url,
    ];
    const child = spawn(curl, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let output = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, bytes: 0, ms: Math.max(1, Date.now() - started), error: ui('探速超时', 'Speed test timed out') });
    }, timeoutMs + 1500);
    child.stdout.on('data', (chunk) => { output += String(chunk); });
    child.once('error', (err) => finish({
      ok: false, bytes: 0, ms: Math.max(1, Date.now() - started),
      error: String((err && err.message) || err),
    }));
    child.once('close', () => {
      const line = output.trim().split(/\r?\n/).pop() || '';
      const match = /^(\d{3})\s+(\d+)$/.exec(line);
      const status = match ? Number(match[1]) : 0;
      const got = match ? Number(match[2]) : 0;
      finish({
        ok: got > 0 && (status === 200 || status === 206),
        bytes: got,
        ms: Math.max(1, Date.now() - started),
        ranged: status === 206,
        status,
      });
    });
  });
}

async function probeDownloadRoute(route, { timeoutMs = ROUTE_PROBE_TIMEOUT_MS, bytes = ROUTE_PROBE_BYTES } = {}) {
  return route.proxy ? probeCurlRoute(route, timeoutMs, bytes) : probeFetchRoute(route, timeoutMs, bytes);
}

/**
 * 同时测量直连、镜像和系统代理，按「实测速度 × 并发连接数」选当前最快的线路。
 * 直连/镜像走 4 路分段，系统代理走单路；镜像若忽略 Range 就不参与分段竞速。
 */
export async function chooseFastestDownloadRoute(download, {
  proxy = '', mirrors = mirrorPrefixes(), probe = probeDownloadRoute,
  timeoutMs = ROUTE_PROBE_TIMEOUT_MS, bytes = ROUTE_PROBE_BYTES,
} = {}) {
  const routes = downloadRoutes(download, { proxy, mirrors });
  if (!routes.length) return { chosen: null, routes: [], results: [] };
  const results = await Promise.all(routes.map(async (route) => {
    let result;
    try {
      result = await probe(route, { timeoutMs, bytes });
    } catch (err) {
      result = { ok: false, bytes: 0, ms: timeoutMs, error: String((err && err.message) || err) };
    }
    const got = Math.max(0, Number(result && result.bytes) || 0);
    const ms = Math.max(1, Number(result && result.ms) || 1);
    const usable = result && result.ok === true && got > 0 && (route.proxy || result.ranged !== false);
    return {
      route, ...result,
      score: usable ? (got / ms) * 1000 * Math.max(1, route.connections || 1) : 0,
    };
  }));
  results.sort((a, b) => b.score - a.score);
  return { chosen: results.find((item) => item.score > 0)?.route || null, routes, results };
}

function planUpdateChunks(total) {
  const chunks = [];
  for (let start = 0; start < total; start += PARALLEL_CHUNK_BYTES) {
    const size = Math.min(PARALLEL_CHUNK_BYTES, total - start);
    chunks.push({ start, end: start + size - 1, size });
  }
  return chunks;
}

function writeStreamChunk(stream, buffer) {
  return new Promise((resolve, reject) => stream.write(buffer, (err) => (err ? reject(err) : resolve())));
}

function finishWriteStream(stream) {
  return new Promise((resolve, reject) => {
    stream.once('finish', resolve);
    stream.once('error', reject);
    stream.end();
  });
}

/**
 * 系统代理开启时用 curl 下载。Node fetch 不读 Windows 系统代理；代理也经常
 * 受不了 4 个并发 CONNECT，所以这里单路、断点续传，失败后再回退直连。
 */
async function runCurlDownload(info, exe, myJob, live, proxy, total, url = info.download) {
  const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const started = Date.now();
  for (let attempt = 1; attempt <= 8; attempt++) {
    if (!live()) return false;
    if (Date.now() - started > UPDATE_MS) throw new Error(ui('下载超时，请重试', 'Download timed out. Please try again.'));
    myJob.state = 'downloading';
    myJob.message = attempt > 1 ? ui(`代理下载中断，正在续传（第 ${attempt} 次）`, `Proxy download interrupted, resuming (attempt ${attempt})`) : ui('正在通过系统代理下载安装包', 'Downloading installer through the system proxy');
    const args = ['-sS', '-f', '-L', '--connect-timeout', '20', '--max-time', '600', '--proxy', proxy, '-o', exe];
    if (existsSync(exe) && statSync(exe).size > 0) args.push('-C', '-');
    args.push(url);
    const child = spawn(curl, args, { stdio: 'ignore', windowsHide: true });
    let exitCode = null;
    let spawnError = null;
    let settled = false;
    const done = new Promise((resolve) => {
      const finish = (err, code) => {
        if (err) spawnError = err;
        if (code !== undefined) exitCode = code;
        settled = true;
        resolve();
      };
      child.once('error', (err) => finish(err));
      child.once('close', (code) => finish(null, code));
    });
    while (!settled) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (!live()) {
        try { child.kill(); } catch { /* ignore */ }
        return false;
      }
      const received = existsSync(exe) ? statSync(exe).size : 0;
      myJob.received = total ? Math.min(total, received) : received;
      myJob.total = Math.max(total || 0, received);
      myJob.percent = total ? Math.min(99, Math.floor((received / total) * 100)) : 0;
      if (Date.now() - started > UPDATE_MS) {
        try { child.kill(); } catch { /* ignore */ }
        throw new Error(ui('下载超时，请重试', 'Download timed out. Please try again.'));
      }
    }
    await done;
    if (!live()) return false;
    if (spawnError) throw spawnError;
    const received = existsSync(exe) ? statSync(exe).size : 0;
    if (exitCode === 0 && (!total || received === total)) return true;
    if (exitCode === 33 || (total && received > total)) {
      try { if (existsSync(exe)) unlinkSync(exe); } catch { /* ignore */ }
    }
    myJob.message = ui('代理下载中断，正在重试', 'Proxy download interrupted. Retrying');
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(ui('代理下载多次中断，请检查网络后重试', 'Proxy download failed repeatedly. Check your network and try again.'));
}

/**
 * 4 个 Range 连接并行拉取安装包。分段落在 .parts 目录里，进程重启后按已有长度继续；
 * 全部完成后才合并成最终 exe，因此安装校验只会看到完整文件。
 */
async function runParallelDownload(info, exe, myJob, live, total, url = info.download) {
  const partsDir = `${exe}.parts`;
  mkdirSync(partsDir, { recursive: true });
  const chunks = planUpdateChunks(total);
  const sizes = chunks.map((chunk, index) => {
    try {
      const path = join(partsDir, `${String(index).padStart(4, '0')}.part`);
      const size = statSync(path).size;
      if (size > chunk.size) { unlinkSync(path); return 0; }
      return size;
    } catch { return 0; }
  });
  let lastPaint = 0;
  const paint = (force = false) => {
    if (!force && Date.now() - lastPaint < 250) return;
    lastPaint = Date.now();
    const got = sizes.reduce((sum, size) => sum + size, 0);
    myJob.received = Math.min(total, got);
    myJob.total = total;
    myJob.percent = Math.min(99, Math.floor((got / total) * 100));
  };
  paint(true);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5 * 60 * 1000);
  let failure = null;
  let next = 0;
  const worker = async () => {
    for (;;) {
      if (failure) return;
      const index = next++;
      if (index >= chunks.length) return;
      const chunk = chunks[index];
      const part = join(partsDir, `${String(index).padStart(4, '0')}.part`);
      let have = sizes[index];
      let attempts = 0;
      while (have < chunk.size) {
        if (!live() || failure) return;
        attempts++;
        if (attempts > 6) throw new Error(ui('下载分段多次中断', 'Download chunks were interrupted repeatedly'));
        let ws = null;
        let progressed = false;
        try {
          const start = chunk.start + have;
          const res = await fetch(url, {
            headers: {
              Accept: 'application/octet-stream',
              'User-Agent': `CodexWallpaper/${info.current}`,
              Range: `bytes=${start}-${chunk.end}`,
            },
            signal: controller.signal,
          });
          if (!live()) { try { await res.body?.cancel(); } catch { /* ignore */ } return; }
          if (res.status !== 206) {
            try { await res.body?.cancel(); } catch { /* ignore */ }
            throw Object.assign(new Error(ui(`分段下载失败（HTTP ${res.status}）`, `Chunk download failed (HTTP ${res.status})`)), { permanent: true });
          }
          const range = /^bytes\s+(\d+)-(\d+)\/(\d+)$/.exec(res.headers.get('content-range') || '');
          if (!range || Number(range[1]) !== start || Number(range[2]) !== chunk.end || Number(range[3]) !== total) {
            try { await res.body?.cancel(); } catch { /* ignore */ }
            throw Object.assign(new Error(ui('分段范围不匹配', 'Chunk range mismatch')), { permanent: true });
          }
          if (!res.body) throw Object.assign(new Error(ui('分段下载空响应', 'Empty response for chunk download')), { permanent: true });
          ws = createWriteStream(part, { flags: have > 0 ? 'a' : 'w' });
          for await (const piece of res.body) {
            if (!live() || failure) {
              try { ws.destroy(); } catch { /* ignore */ }
              try { await res.body.cancel(); } catch { /* ignore */ }
              return;
            }
            const buf = Buffer.from(piece);
            if (have + buf.length > chunk.size) throw Object.assign(new Error(ui('分段大小异常', 'Unexpected chunk size')), { permanent: true });
            await writeStreamChunk(ws, buf);
            have += buf.length;
            sizes[index] = have;
            paint();
            progressed = true;
          }
          await finishWriteStream(ws);
          ws = null;
        } catch (err) {
          try { ws?.destroy(); } catch { /* ignore */ }
          if (!live() || failure) return;
          if (err && err.permanent) throw err;
          if (!progressed) await new Promise((resolve) => setTimeout(resolve, 800));
          if (have >= chunk.size) break;
        }
      }
      sizes[index] = chunk.size;
      paint();
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL_CONNECTIONS, chunks.length) }, () =>
      worker().catch((err) => {
        if (!failure) { failure = err; controller.abort(); }
      })));
    if (!live()) return false;
    if (failure) throw failure;
    if (sizes.some((size, index) => size !== chunks[index].size)) throw new Error(ui('下载分段不完整', 'Download chunks are incomplete'));

    const assembling = `${exe}.assembling`;
    let out = null;
    try {
      out = createWriteStream(assembling, { flags: 'w' });
      for (let index = 0; index < chunks.length; index++) {
        if (!live()) { out.destroy(); return false; }
        const rs = createReadStream(join(partsDir, `${String(index).padStart(4, '0')}.part`));
        for await (const piece of rs) await writeStreamChunk(out, piece);
      }
      await finishWriteStream(out);
      out = null;
    } catch (err) {
      try { out?.destroy(); } catch { /* ignore */ }
      try { if (existsSync(assembling)) unlinkSync(assembling); } catch { /* ignore */ }
      throw err;
    }
    if (!live()) { try { unlinkSync(assembling); } catch { /* ignore */ } return false; }
    if (statSync(assembling).size !== total) {
      try { unlinkSync(assembling); } catch { /* ignore */ }
      throw new Error(ui('分段合并大小异常', 'Merged file size mismatch'));
    }
    try { if (existsSync(exe)) unlinkSync(exe); } catch { /* ignore */ }
    renameSync(assembling, exe);
    try { rmSync(partsDir, { recursive: true, force: true }); } catch { /* ignore */ }
    return true;
  } catch (err) {
    if (live()) throw err;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function runDownload(info, exe, version, root, autoInstall, myJob) {
  let ws = null;
  const live = () => job === myJob;
  try {
    const started = Date.now();
    let received = existsSync(exe) ? statSync(exe).size : 0;
    let total = Number(info.size) || 0;
    let attempt = 0;
    let parallel = false;
    let proxyDone = false;
    const proxy = /^https:\/\/github\.com\//i.test(String(info.download || '')) ? systemProxyUrl() : '';
    let proxyTried = false;
    let selected = null;
    if (total >= PARALLEL_MIN_BYTES) {
      try {
        myJob.message = ui('正在测速选择最快线路', 'Testing routes to pick the fastest one');
        const selection = await chooseFastestDownloadRoute(info.download, { proxy });
        if (!live()) return;
        selected = selection.chosen;
      } catch {
        selected = null;
      }
    }
    if (selected && selected.proxy) {
      proxyTried = true;
      try {
        try { rmSync(`${exe}.parts`, { recursive: true, force: true }); } catch { /* ignore */ }
        myJob.state = 'downloading';
        myJob.message = ui('正在通过系统代理下载安装包', 'Downloading installer through the system proxy');
        proxyDone = await runCurlDownload(info, exe, myJob, live, selected.proxy, total, selected.url);
        if (!live()) return;
        if (proxyDone) received = existsSync(exe) ? statSync(exe).size : 0;
      } catch (err) {
        if (!live()) return;
        proxyDone = false;
        try { if (existsSync(exe)) unlinkSync(exe); } catch { /* ignore */ }
        received = 0;
        myJob.message = ui('系统代理下载失败，正在直连', 'System proxy download failed. Falling back to direct download.');
      }
    } else if (selected && selected.parallel) {
      try {
        if (existsSync(exe)) { try { unlinkSync(exe); } catch { /* ignore */ } }
        try { rmSync(`${exe}.parts`, { recursive: true, force: true }); } catch { /* ignore */ }
        myJob.state = 'downloading';
        myJob.message = ui(`正在通过${selected.label}加速下载安装包`, `Accelerating download through ${selected.label}`);
        parallel = await runParallelDownload(info, exe, myJob, live, total, selected.url);
        if (!live()) return;
        if (parallel) received = statSync(exe).size;
      } catch (err) {
        if (!live()) return;
        parallel = false;
        received = 0;
        try { rmSync(`${exe}.parts`, { recursive: true, force: true }); } catch { /* ignore */ }
        myJob.message = ui('当前线路下载失败，正在切换线路', 'Download failed on the current route. Switching routes.');
      }
    }
    if (!proxyDone && !parallel) {
      if (proxy && !proxyTried) {
        try {
          try { rmSync(`${exe}.parts`, { recursive: true, force: true }); } catch { /* ignore */ }
          myJob.state = 'downloading';
          myJob.message = ui('正在通过系统代理下载安装包', 'Downloading installer through the system proxy');
          proxyDone = await runCurlDownload(info, exe, myJob, live, proxy, total);
          if (!live()) return;
          if (proxyDone) received = existsSync(exe) ? statSync(exe).size : 0;
        } catch (err) {
          if (!live()) return;
          proxyDone = false;
          try { if (existsSync(exe)) unlinkSync(exe); } catch { /* ignore */ }
          received = 0;
          myJob.message = ui('系统代理下载失败，正在直连', 'System proxy download failed. Falling back to direct download.');
        }
      }
      if (!proxyDone && total >= PARALLEL_MIN_BYTES) {
        try {
          if (existsSync(exe)) { try { unlinkSync(exe); } catch { /* ignore */ } }
          myJob.state = 'downloading';
          myJob.message = ui('正在加速下载安装包', 'Accelerating download');
          parallel = await runParallelDownload(info, exe, myJob, live, total);
          if (!live()) return;
          if (parallel) received = statSync(exe).size;
        } catch (err) {
          if (!live()) return;
          parallel = false;
          received = 0;
          try { rmSync(`${exe}.parts`, { recursive: true, force: true }); } catch { /* ignore */ }
          myJob.message = ui('正在下载安装包', 'Downloading installer');
        }
      }
    }
    if (!proxyDone && !parallel) for (;;) {
      if (!live()) return;
      attempt++;
      if (attempt > 12) throw new Error(ui('下载多次中断，请检查网络后重试', 'Download was interrupted repeatedly. Check your network and try again.'));
      if (Date.now() - started > UPDATE_MS) throw new Error(ui('下载超时，请重试', 'Download timed out. Please try again.'));
      received = existsSync(exe) ? statSync(exe).size : 0;
      myJob.state = 'downloading';
      myJob.message = attempt > 1 ? ui(`下载中断，正在续传（第 ${attempt} 次）`, `Download interrupted, resuming (attempt ${attempt})`) : ui('正在下载安装包', 'Downloading installer');
      myJob.received = received;
      myJob.total = Math.max(total, received);
      myJob.percent = myJob.total ? Math.min(99, Math.floor((received / myJob.total) * 100)) : 0;
      let progressed = false;
      try {
        const headers = { Accept: 'application/octet-stream', 'User-Agent': `CodexWallpaper/${info.current}` };
        if (received > 0) headers.Range = `bytes=${received}-`;
        const res = await fetch(info.download, { headers, signal: AbortSignal.timeout(10 * 60 * 1000) });
        if (!live()) { try { await res.body?.cancel(); } catch { /* ignore */ } return; }
        if (res.status === 416 && total && received >= total) { try { await res.body?.cancel(); } catch { /* ignore */ } break; }
        if (res.status !== 200 && res.status !== 206) throw new Error(ui(`下载安装包失败（HTTP ${res.status}）`, `Failed to download the installer (HTTP ${res.status})`));
        if (!res.body) throw new Error(ui('下载安装包失败（空响应）', 'Failed to download the installer (empty response)'));
        if (res.status === 200 && received > 0) { received = 0; total = 0; }
        if (res.status === 206) {
          const m = /bytes\s+(\d+)-/.exec(res.headers.get('content-range') || '');
          if (!m || Number(m[1]) !== received) throw new Error(ui('续传分段不匹配', 'Resume range mismatch'));
        }
        const len = Number(res.headers.get('content-length')) || 0;
        if (!total) total = received + len;
        if (total > MAX_SETUP_BYTES) throw new Error(ui('安装包超过大小上限', 'The installer exceeds the size limit'));
        myJob.total = total;
        ws = createWriteStream(exe, { flags: received > 0 ? 'a' : 'w' });
        let painted = 0;
        for await (const chunk of res.body) {
          if (!live()) { try { ws.destroy(); } catch { /* ignore */ } try { await res.body.cancel(); } catch { /* ignore */ } return; }
          const buf = Buffer.from(chunk);
          received += buf.length;
          if (received > MAX_SETUP_BYTES) throw new Error(ui('安装包超过大小上限', 'The installer exceeds the size limit'));
          await new Promise((resolve, reject) => ws.write(buf, (err) => (err ? reject(err) : resolve())));
          progressed = true;
          const now = Date.now();
          if (now - painted > 250) {
            painted = now;
            myJob.received = received;
            myJob.total = Math.max(total, received);
            myJob.percent = myJob.total ? Math.min(99, Math.floor((received / myJob.total) * 100)) : 0;
          }
        }
        await new Promise((resolve, reject) => { ws.once('finish', resolve); ws.once('error', reject); ws.end(); });
        ws = null;
        if (!live()) return;
        const have = existsSync(exe) ? statSync(exe).size : 0;
        if (total && have < total) throw new Error(ui('下载未完成', 'Download is incomplete'));
        if (total && have > total) throw new Error(ui('安装包大小异常', 'Installer size mismatch'));
        received = have;
        break;
      } catch (err) {
        try { if (ws) ws.destroy(); } catch { /* ignore */ }
        ws = null;
        if (!live()) return;
        if (!progressed) await new Promise((r) => setTimeout(r, 1500));
      }
    }
    if (!live()) return;
    myJob.received = received;
    myJob.percent = 100;
    if (info.size && received !== info.size) {
      try { unlinkSync(exe); } catch { /* ignore */ }
      throw new Error(ui('安装包大小校验失败', 'Installer size verification failed'));
    }
    if (info.sha256) {
      const got = await hashFile(exe);
      if (!live()) return;
      if (got !== info.sha256) {
        try { unlinkSync(exe); } catch { /* ignore */ }
        throw new Error(ui('安装包内容校验失败', 'Installer content verification failed'));
      }
    }
    const fd = openSync(exe, 'r');
    const head = Buffer.alloc(2);
    try { readSync(fd, head, 0, 2, 0); } finally { closeSync(fd); }
    if (head.toString('latin1') !== 'MZ') {
      try { unlinkSync(exe); } catch { /* ignore */ }
      throw new Error(ui('下载的文件不是有效的安装程序', 'The downloaded file is not a valid installer'));
    }
    if (!existsSync(join(root, 'server', 'update-helper.mjs'))) throw new Error(ui('缺少更新辅助程序', 'Missing update helper program'));
    cleanupOldInstallers(exe);
    myJob.state = 'ready';
    myJob.received = received;
    myJob.total = Math.max(total, received);
    myJob.percent = 100;
    myJob.message = ui('安装包已下载', 'Installer downloaded');
    if (autoInstall || myJob.autoInstall) beginInstall(root, version);
  } catch (err) {
    try { if (ws) ws.destroy(); } catch { /* ignore */ }
    if (live()) {
      job = {
        ...myJob,
        state: 'error',
        percent: 0,
        message: String((err && err.message) || err).slice(0, 180),
      };
    }
  }
}
