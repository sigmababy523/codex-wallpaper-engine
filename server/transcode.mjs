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

const jobs = new Map();       // key -> { state, error, startedAt, elapsedMs }
const fpsCache = new Map();   // url -> number|null
let runningKey = '';
const queue = [];

function keyOf(mediaUrl, fps, maxw) {
  return createHash('sha1').update(String(mediaUrl) + '|' + String(fps) + '|' + String(maxw || 0)).digest('hex').slice(0, 16);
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
  const sourceFps = fpsCache.get(mediaUrl);
  return {
    ready,
    running: (!!(j && j.state === 'running')) || runningKey === key,
    queued: !!(j && j.state === 'queued') || queue.includes(key),
    state: ready ? 'done' : (j ? j.state : 'idle'),
    error: j && j.error ? String(j.error).slice(0, 300) : null,
    sourceFps: sourceFps === undefined ? null : sourceFps,
    fps: Number(fps),
    elapsedMs: j && j.startedAt ? (j.elapsedMs || Date.now() - j.startedAt) : 0,
    url: '/cwpe/transcoded/' + key + '.mp4?fps=' + Number(fps),
  };
}

/** 读源帧率（ffmpeg -i 的 stderr 里那行 `29.97 fps`）；读不到返回 null。 */
function probeFps(url) {
  if (fpsCache.has(url)) return Promise.resolve(fpsCache.get(url));
  return new Promise((resolve) => {
    let err = '';
    let child;
    try {
      child = spawn(ffmpegBin(), ['-hide_banner', '-i', url], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch { resolve(null); return; }
    if (child.stderr) child.stderr.on('data', (c) => { err += String(c); if (err.length > 20000) err = err.slice(-20000); });
    const done = (v) => { fpsCache.set(url, v); resolve(v); };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } done(parse(err)); }, 15000);
    child.on('error', () => { clearTimeout(timer); done(null); });
    child.on('exit', () => { clearTimeout(timer); done(parse(err)); });
    function parse(text) {
      const m = /,\s*([\d.]+)\s*fps/i.exec(text || '');
      const n = m ? Number(m[1]) : NaN;
      return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
    }
  });
}

function startJob(key, mediaUrl, fps, maxw) {
  const out = targetPath(mediaUrl, fps, maxw);
  mkdirSync(OUT_DIR, { recursive: true });
  const tmp = out + '.part.mp4';
  try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }

  const scale = maxw ? ',scale=' + Number(maxw) + ':-2:flags=fast_bilinear' : '';
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', mediaUrl,
    '-vf', 'fps=' + Number(fps) + scale,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-an', tmp,
  ];
  const job = { state: 'running', error: null, startedAt: Date.now(), elapsedMs: 0, mediaUrl, fps, maxw };
  jobs.set(key, job);
  runningKey = key;
  let err = '';
  let child;
  try {
    child = spawn(ffmpegBin(), args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) {
    job.state = 'failed';
    job.error = String(e && e.message || e);
    runningKey = '';
    drain();
    return;
  }
  if (child.stderr) child.stderr.on('data', (c) => { err += String(c); if (err.length > 4000) err = err.slice(-4000); });
  child.on('error', (e) => {
    job.state = 'failed';
    job.error = String(e && e.message || e);
    job.elapsedMs = Date.now() - job.startedAt;
    runningKey = '';
    drain();
  });
  child.on('exit', (code) => {
    job.elapsedMs = Date.now() - job.startedAt;
    runningKey = '';
    if (code === 0) {
      try {
        renameSync(tmp, out);
        job.state = 'done';
        console.log('[cwpe] transcode done ' + fps + 'fps (' + Math.round(job.elapsedMs / 1000) + 's) -> ' + out);
      } catch (e) {
        job.state = 'failed';
        job.error = String(e && e.message || e);
      }
    } else {
      job.state = 'failed';
      job.error = (err || 'ffmpeg exit ' + code).trim();
      console.log('[cwpe] transcode failed: ' + job.error.slice(0, 200));
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
    }
    drain();
  });
}

function drain() {
  if (runningKey || !queue.length) return;
  const next = queue.shift();
  const item = jobs.get(next);
  if (item && item.mediaUrl) startJob(next, item.mediaUrl, item.fps, item.maxw);
}

/**
 * 起一次抽帧（幂等）。返回即时状态；没就绪就等轮询。
 * @param {string} mediaUrl 宿主自己的媒体 URL（绝对，http://127.0.0.1:9327/wallpaper-engine/media/…）
 * @param {number} fps 目标上限（>0）
 */
export async function ensure(mediaUrl, fps, maxw) {
  fps = Number(fps);
  if (cached(mediaUrl, fps, maxw)) return status(mediaUrl, fps, maxw);
  const key = keyOf(mediaUrl, fps, maxw);
  const cur = jobs.get(key);

  if (cur && cur.state === 'running') return status(mediaUrl, fps, maxw);
  if (cur && cur.state === 'failed' && Date.now() - cur.startedAt < FAIL_COOLDOWN_MS) return status(mediaUrl, fps, maxw);

  // 先看源帧率：不需要降帧、也不需要缩分辨率时才跳过
  const src = await probeFps(mediaUrl);
  if (src && src <= fps + TOLERANCE && !maxw) {
    jobs.set(key, { state: 'skipped', error: null, startedAt: Date.now(), elapsedMs: 0, mediaUrl, fps, maxw });
    return status(mediaUrl, fps, maxw);
  }

  jobs.set(key, { state: runningKey ? 'queued' : 'running', error: null, startedAt: Date.now(), elapsedMs: 0, mediaUrl, fps, maxw });
  if (runningKey) {
    // 有人占着，排队
    if (!queue.includes(key)) queue.push(key);
    return status(mediaUrl, fps, maxw);
  }
  startJob(key, mediaUrl, fps, maxw);
  return status(mediaUrl, fps, maxw);
}

/** key → 产物路径（下载路由用）；不存在返回 null。 */
export function fileFor(key) {
  if (!/^[0-9a-f]{16}$/.test(String(key))) return null;
  try {
    if (!existsSync(OUT_DIR)) return null;
    const names = readdirSync(OUT_DIR).filter((n) => n.startsWith(key + '-'));
    if (!names.length) return null;
    const p = join(OUT_DIR, names[0]);
    return statSync(p).size > 4096 ? p : null;
  } catch { return null; }
}