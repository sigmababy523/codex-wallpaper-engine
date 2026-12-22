/**
 * transcode.mjs — 视频壁纸的「抽帧副本」：按目标帧率重编码一份，按需生成并缓存。
 *
 * 为什么要在我们这层做：上游引擎的 fpsCap 走它自己的 /media-info + /transcoded 管线，
 * 那条在我们的 standalone 宿主里没注册（实测 404）；而壁纸是我们自己 new 的 <video>，
 * 所以不改这里，"帧数" 对视频壁纸就是个摆设。
 *
 * 取源用宿主自己的媒体 URL（plugin 的 /wallpaper-engine/media/<token> 是 GET，能直接喂 ffmpeg），
 * 不需要知道 token → 绝对路径的映射。
 *
 * 三条节流，避免用户点几下就把 CPU 打满：
 *   · 单飞：同一时刻只跑一个 ffmpeg，其余排队
 *   · 先探源帧率：源 ≤ 上限就不用转码，直接跳过（4K30 选 60 不会白跑一小时）
 *   · 失败只报一次：60 秒内不重试
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'data', 'transcoded');
const TOLERANCE = 2;          // 源比上限高出 2fps 以内不算超
const FAIL_COOLDOWN_MS = 60000;
// 编码参数一改就换版本号：旧副本的 key 全变，不会继续拿旧的糊片子。
const ENCODE_VERSION = 'q2';

const jobs = new Map();
const probeCache = new Map();
let running = false;

// 目录列举短缓存：播放器一个视频会连发 3–5 个 Range 请求，每个都 readdir 全目录太浪费。
// 只缓存 3 秒；本模块写入（renameSync）或删除（unlinkSync）产物后立刻失效，
// 外部删除由 fileFor 里 stat 失败时失效兜底。按目录做 key，上限 16 条防无限增长。
const DIR_CACHE_TTL_MS = 3000;
const DIR_CACHE_MAX = 16;
const dirListings = new Map();

function invalidateDir(dir) {
  dirListings.delete(dir);
}

function listDir(dir) {
  const now = Date.now();
  const hit = dirListings.get(dir);
  if (hit && now - hit.at < DIR_CACHE_TTL_MS) return hit.names;
  let names = [];
  try { names = existsSync(dir) ? readdirSync(dir) : []; } catch { names = []; }
  dirListings.delete(dir);
  dirListings.set(dir, { at: now, names });
  while (dirListings.size > DIR_CACHE_MAX) dirListings.delete(dirListings.keys().next().value);
  return names;
}

function keyOf(mediaUrl, fps, maxw) {
  return createHash('sha1').update(String(mediaUrl) + '|' + String(fps) + '|' + String(maxw || 0) + '|' + ENCODE_VERSION).digest('hex').slice(0, 16);
}

function targetPath(mediaUrl, fps, maxw) {
  const tag = maxw ? '-' + Number(maxw) + 'w' : '';
  return join(OUT_DIR, keyOf(mediaUrl, fps, maxw) + '-' + Number(fps) + 'fps' + tag + '.mp4');
}

function ffmpegBin() {
  for (const p of [join(ROOT, 'data', 'ffmpeg', 'ffmpeg.exe'), join(ROOT, 'data', 'ffmpeg', 'ffmpeg')]) {
    if (existsSync(p)) return p;
  }
  return 'ffmpeg';
}

function cached(mediaUrl, fps, maxw) {
  try {
    const p = targetPath(mediaUrl, fps, maxw);
    return existsSync(p) && statSync(p).size > 4096;
  } catch { return false; }
}

export function status(mediaUrl, fps, maxw) {
  const key = keyOf(mediaUrl, fps, maxw);
  const j = jobs.get(key);
  const ready = cached(mediaUrl, fps, maxw);
  const src = probeCache.get(mediaUrl) || null;
  return {
    ready,
    running: j?.state === 'running',
    queued: j?.state === 'queued',
    state: ready ? 'done' : (j ? j.state : 'idle'),
    error: j && j.error ? String(j.error).slice(0, 300) : null,
    sourceFps: src && src.fps ? src.fps : null,
    sourceWidth: src && src.width ? src.width : null,
    fps: Number(fps),
    elapsedMs: j && j.startedAt ? (j.elapsedMs || Date.now() - j.startedAt) : 0,
    url: '/cwpe/transcoded/' + key + '.mp4?fps=' + Number(fps),
  };
}

function ffmpeg(job, args, probe = false) {
  return new Promise((resolve, reject) => {
    let err = '';
    const child = job.child = spawn(ffmpegBin(), args, {
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], timeout: probe ? 15000 : 0,
    });
    child.stderr.on('data', chunk => { err = (err + chunk).slice(-20000); });
    child.on('error', reject);
    child.on('close', code => {
      job.child = null;
      // ffmpeg -i 不指定输出文件时会返回非零，流信息仍然有效。
      if (probe || code === 0) resolve(err);
      else reject(new Error(err.trim() || `ffmpeg exit ${code}`));
    });
  });
}

async function run(job) {
  const { mediaUrl, fps, maxw } = job;
  if (!probeCache.has(mediaUrl)) {
    const text = await ffmpeg(job, ['-hide_banner', '-i', mediaUrl], true);
    if (job.cancelled) return;
    const rate = Number(/,\s*([\d.]+)\s*fps/i.exec(text)?.[1]);
    const width = Number(/,\s*(\d{2,5})x(\d{2,5})/.exec(text)?.[1]);
    probeCache.set(mediaUrl, rate || width ? { fps: rate || null, width: width || null } : null);
  }
  const src = probeCache.get(mediaUrl);
  if (src && !(src.fps > fps + TOLERANCE) && (!maxw || (src.width && src.width <= maxw))) {
    job.state = 'skipped';
    return;
  }
  const out = targetPath(mediaUrl, fps, maxw);
  mkdirSync(OUT_DIR, { recursive: true });
  const tmp = out + '.part.mp4';

  // 只缩不放：源比目标窄时保持原宽度，先放大再铺屏是二次糊。
  // lanczos + 全精度色度/圆整，CRF 16 / preset medium —— 肉眼分不出和原片的差别。
  const scale = maxw ? ',scale=w=min(iw\\,' + Number(maxw) + '):h=-2:flags=lanczos+accurate_rnd+full_chroma_int,setsar=1' : '';
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', mediaUrl,
    '-vf', 'fps=' + Number(fps) + scale,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '16',
    '-x264-params', 'aq-mode=3',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '256k', '-sn', tmp,
  ];
  try {
    await ffmpeg(job, args);
    if (job.cancelled) return;
    renameSync(tmp, out);
    invalidateDir(OUT_DIR);
    job.state = 'done';
  } finally {
    try { if (existsSync(tmp)) { unlinkSync(tmp); invalidateDir(OUT_DIR); } } catch {}
  }
}

// 探测也进同一条队列，等旧进程关闭并释放临时文件后再启动下一项。
async function drain() {
  if (running) return;
  running = true;
  for (const job of jobs.values()) {
    if (job.state !== 'queued') continue;
    job.state = 'running';
    try { await run(job); }
    catch (err) { job.state = 'failed'; job.error = err.message; }
    job.elapsedMs = Date.now() - job.startedAt;
    job.leases.clear();
  }
  running = false;
}

export function ensure(mediaUrl, fps, maxw, lease = '') {
  fps = Number(fps);
  if (cached(mediaUrl, fps, maxw)) return status(mediaUrl, fps, maxw);
  const key = keyOf(mediaUrl, fps, maxw);
  let job = jobs.get(key);
  if (!job || job.state === 'done' || (job.state === 'failed' && Date.now() - job.startedAt >= FAIL_COOLDOWN_MS)) {
    job = { state: 'queued', startedAt: Date.now(), mediaUrl, fps, maxw, leases: new Set() };
    jobs.delete(key);
    jobs.set(key, job);
  }
  if (job.state === 'queued' || job.state === 'running') job.leases.add(lease);
  void drain();
  return status(mediaUrl, fps, maxw);
}

export function release(mediaUrl, fps, maxw, lease) {
  const key = keyOf(mediaUrl, fps, maxw);
  const job = jobs.get(key);
  if (!lease || !job?.leases.delete(lease) || job.leases.size) return;
  jobs.delete(key);
  job.cancelled = true;
  job.child?.kill();
}

export function stopAll() {
  for (const job of jobs.values()) {
    job.cancelled = true;
    job.child?.kill();
  }
  jobs.clear();
}

/** key → 产物路径（下载路由用）；不存在返回 null。 */
export function fileFor(key) {
  if (!/^[0-9a-f]{16}$/.test(String(key))) return null;
  try {
    if (!existsSync(OUT_DIR)) return null;
    const names = listDir(OUT_DIR).filter(n => n.startsWith(key + '-') && !n.endsWith('.part.mp4'));
    if (!names.length) return null;
    const p = join(OUT_DIR, names[0]);
    try {
      return statSync(p).size > 4096 ? p : null;
    } catch {
      // 缓存列表里的文件已被外部删掉：丢掉这次列举，下一次重新读盘。
      invalidateDir(OUT_DIR);
      return null;
    }
  } catch { return null; }
}
