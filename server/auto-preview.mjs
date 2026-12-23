/**
 * Auto-generated preview.gif for Wallpaper Engine items.
 *
 * The local wallpaper grid uses the original Steam `preview.gif` when it exists.
 * Items that never shipped one (mostly Scene projects, plus some Video/Web)
 * get a short GIF rendered here with the same engine pages the app already
 * serves. No ffmpeg, no puppeteer: raw CDP over Node's WebSocket + a small
 * pure-JS GIF encoder.
 *
 * The worker is deliberately idle unless an item is missing preview.gif. It
 * polls the plugin inventory (which refreshes the library index), reads the
 * raw `we` entries for real project directories, and writes the GIF next to
 * the project files so the existing `/wallpaper-engine/scene-files/...` route
 * serves it without any server-side route changes.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { rename, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const W = 256;
const H = 144;
const FRAME_COUNT = 12;
const FRAME_INTERVAL_MS = 100;
const GIF_DELAY_CS = 10;
const BATCH_MAX = 4;
const INITIAL_DELAY_MS = 12000;
const IDLE_MS = 30000;
const AFTER_BATCH_MS = 15000;
const FAIL_COOLDOWN_MS = 30 * 60 * 1000;
const BROWSER_RETRY_MS = 30 * 60 * 1000;
const NAV_TIMEOUT_MS = 25000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ── GIF encoder: 6×6×6 fixed cube + grays, GIF89a, own LZW ─────────────── */

function makePalette() {
  const p = Buffer.alloc(256 * 3);
  let n = 0;
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) {
    p[n++] = Math.round(r * 255 / 5);
    p[n++] = Math.round(g * 255 / 5);
    p[n++] = Math.round(b * 255 / 5);
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round(i * 255 / 39);
    p[n++] = v; p[n++] = v; p[n++] = v;
  }
  return p;
}
const PALETTE = makePalette();
const LUT = new Uint8Array(1 << 15);
LUT.fill(255);

function colorIndex(r, g, b) {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let idx = LUT[key];
  if (idx !== 255) return idx;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn <= 12) idx = 216 + Math.round((r + g + b) / 3 * 39 / 255);
  else idx = Math.round(r * 5 / 255) * 36 + Math.round(g * 5 / 255) * 6 + Math.round(b * 5 / 255);
  LUT[key] = idx;
  return idx;
}

function lzw(data) {
  const clear = 256;
  const eoi = 257;
  let codeSize = 9;
  let next = 258;
  const dict = new Int16Array(1 << 20);
  dict.fill(-1);
  let acc = 0;
  let bits = 0;
  const out = [];
  const emitBits = (code, size) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  // The width grows after a code is written and before the next dictionary
  // entry is allocated. Getting this one code off by one breaks decoders.
  const emit = (code) => {
    emitBits(code, codeSize);
    if (next > (1 << codeSize) - 1 && codeSize < 12) codeSize++;
  };
  emit(clear);
  let prefix = data[0];
  for (let i = 1; i < data.length; i++) {
    const k = data[i];
    const key = (prefix << 8) | k;
    const hit = dict[key];
    if (hit >= 0) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict[key] = next++;
    } else {
      emit(clear);
      dict.fill(-1);
      next = 258;
      codeSize = 9;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(acc & 255);
  return out;
}

export function encodeGif(frames) {
  if (!Array.isArray(frames) || !frames.length) throw new Error('no frames');
  for (const f of frames) {
    if (!Buffer.isBuffer(f) || f.length !== W * H * 4) throw new Error('bad frame size');
  }
  const chunks = [];
  const b = (x) => chunks.push(typeof x === 'number' ? Buffer.from([x]) : x);
  const u16 = (v) => { const buf = Buffer.alloc(2); buf.writeUInt16LE(v); return buf; };
  b(Buffer.from('GIF89a', 'ascii'));
  b(u16(W)); b(u16(H)); b(0xF7); b(0); b(0);
  b(PALETTE);
  b(Buffer.from([0x21, 0xFF, 0x0B]));
  b(Buffer.from('NETSCAPE2.0', 'ascii'));
  b(Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]));
  for (const rgba of frames) {
    const idx = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < idx.length; i++, p += 4) {
      idx[i] = colorIndex(rgba[p], rgba[p + 1], rgba[p + 2]);
    }
    b(Buffer.from([0x21, 0xF9, 0x04, 0x04]));
    b(u16(GIF_DELAY_CS)); b(0); b(0);
    b(0x2C); b(u16(0)); b(u16(0)); b(u16(W)); b(u16(H)); b(0);
    b(8);
    const data = lzw(idx);
    for (let i = 0; i < data.length; i += 255) {
      const part = Buffer.from(data.slice(i, i + 255));
      b(part.length);
      b(part);
    }
    b(0);
  }
  b(0x3B);
  return Buffer.concat(chunks);
}

/* ── raw CDP ─────────────────────────────────────────────────────────────── */

class CDP {
  constructor(url) {
    this.url = url;
    this.next = 1;
    this.pending = new Map();
    this.closed = false;
  }

  async connect() {
    if (typeof WebSocket !== 'function') throw new Error('WebSocket unavailable');
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP websocket connect failed')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg.id || !this.pending.has(msg.id)) return;
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
    });
    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId, timeoutMs = 30000) {
    if (!this.ws || this.closed) return Promise.reject(new Error('CDP connection closed'));
    const id = this.next++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`${method}: timeout`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      try { this.ws.send(JSON.stringify(payload)); }
      catch (err) { clearTimeout(timer); this.pending.delete(id); reject(err); }
    });
  }

  close() {
    this.closed = true;
    try { this.ws?.close(); } catch { /* ignore */ }
  }
}

function browserCandidates() {
  const env = String(process.env.CWPE_BROWSER || process.env.CWPE_BROWSER_PATH || '').trim();
  const out = [];
  if (env) out.push(env);
  if (process.platform === 'win32') {
    const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      out.push(join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      out.push(join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      out.push(join(root, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
      out.push(join(root, 'Chromium', 'Application', 'chrome.exe'));
    }
  } else if (process.platform === 'darwin') {
    const homes = ['/Applications', join(process.env.HOME || '', 'Applications')];
    for (const root of homes) {
      out.push(join(root, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'));
      out.push(join(root, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'));
      out.push(join(root, 'Brave Browser.app', 'Contents', 'MacOS', 'Brave Browser'));
      out.push(join(root, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
    }
  } else {
    out.push(
      '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
      '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
    );
  }
  return [...new Set(out)];
}

export function findBrowser() {
  for (const p of browserCandidates()) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

async function launchBrowser(browserPath) {
  if (typeof WebSocket !== 'function') throw new Error('this Node.js has no global WebSocket');
  const profile = mkdtempSync(join(tmpdir(), 'cwpe-preview-'));
  const args = [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--mute-audio', '--hide-scrollbars',
    `--window-size=${W},${H}`, '--force-device-scale-factor=1',
    '--enable-gpu', '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    'about:blank',
  ];
  let child;
  try {
    child = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });
  } catch (err) {
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error('browser spawn failed: ' + err.message);
  }
  let exitNote = '';
  child.on('error', (err) => { exitNote = err.message; });
  child.on('exit', (code, signal) => { if (!exitNote) exitNote = `exit ${code}${signal ? '/' + signal : ''}`; });
  const portFile = join(profile, 'DevToolsActivePort');
  let lines = null;
  for (let i = 0; i < 250; i++) {
    try {
      const txt = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (txt[0] && txt[1]) { lines = txt; break; }
    } catch { /* not created yet */ }
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  if (!lines) {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error('browser did not expose DevTools' + (exitNote ? ` (${exitNote})` : ''));
  }
  const cdp = new CDP(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  try {
    await cdp.connect();
  } catch (err) {
    cdp.close();
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
    throw err;
  }
  return { child, profile, cdp, closed: false };
}

async function closeBrowser(session) {
  if (!session || session.closed) return;
  session.closed = true;
  try { await session.cdp.send('Browser.close', {}, undefined, 2000); } catch { /* expected */ }
  session.cdp.close();
  for (let i = 0; i < 20 && session.child.exitCode === null; i++) await sleep(100);
  if (session.child.exitCode === null) {
    try { session.child.kill('SIGKILL'); } catch { /* ignore */ }
  }
  try { rmSync(session.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }); } catch { /* OS cleanup */ }
}

async function newPage(cdp) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: W, height: H, deviceScaleFactor: 1, mobile: false,
  }, sessionId);
  return sessionId;
}

async function evaluate(cdp, sid, expression, timeoutMs = 30000) {
  const res = await cdp.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true,
  }, sid, timeoutMs);
  if (res.exceptionDetails) {
    const ex = res.exceptionDetails;
    throw new Error('page exception: ' + (ex.exception?.description || ex.text || 'unknown'));
  }
  return res.result ? res.result.value : undefined;
}

let navStamp = 0;

async function nav(cdp, sid, url) {
  const stamp = `${Date.now()}-${++navStamp}`;
  const stamped = url + (url.includes('?') ? '&' : '?') + '__cwpe_nav=' + encodeURIComponent(stamp);
  await cdp.send('Page.navigate', { url: stamped }, sid);
  const deadline = Date.now() + NAV_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(100);
    try {
      const st = await evaluate(cdp, sid, '({href:location.href,rs:document.readyState})', 3000);
      if (st && st.rs === 'complete' && String(st.href).includes('__cwpe_nav=' + encodeURIComponent(stamp))) return;
    } catch { /* navigation in progress */ }
  }
  throw new Error('navigation timeout: ' + url.split('?')[0]);
}

/* ── capture ─────────────────────────────────────────────────────────────── */

const RGBA_FROM_DATA_URL = `(async (u) => {
  const img = new Image(); img.src = u; await img.decode();
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H};
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, ${W}, ${H});
  const d = x.getImageData(0, 0, ${W}, ${H}).data;
  let s = ''; const step = 0x8000;
  for (let i = 0; i < d.length; i += step) s += String.fromCharCode.apply(null, d.subarray(i, i + step));
  return btoa(s);
})`;

function sceneLiveUrl(item, inv, base) {
  const isWeb = String(item.type).toLowerCase() === 'web';
  const mediaBase = (isWeb ? base : String(inv.sceneMediaBase || base)).replace(/\/+$/, '') + '/wallpaper-engine/scene-files';
  const rawSrc = isWeb ? String(item.webLiveSrc || '') : String(item.sceneLiveSrc || '');
  if (!rawSrc) return '';
  const src = isWeb ? new URL(rawSrc, base + '/').href : rawSrc;
  const q = new URLSearchParams({
    type: isWeb ? 'web' : 'scene',
    fit: 'cover', sceneFps: '15', muted: 'true', autoq: '0', renderDpr: '1',
  });
  if (isWeb) q.set('webSandbox', 'strict');
  q.set('src', src);
  q.set('mediaBase', mediaBase);
  return base + '/wallpaper-engine/scene-live/index.html?' + q.toString();
}

async function captureScene(cdp, sid, url) {
  await nav(cdp, sid, url);
  const out = await evaluate(cdp, sid, `(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const deadline = performance.now() + 11000;
    await sleep(1800);
    while (performance.now() < deadline && (!window.__wp || typeof window.__wp.capture !== 'function')) await sleep(150);
    if (!window.__wp || typeof window.__wp.capture !== 'function') return { err: 'no-capture' };
    let first = null;
    while (performance.now() < deadline) {
      try { first = await window.__wp.capture(${W}); } catch { first = null; }
      if (first) break;
      await sleep(250);
    }
    if (!first) return { err: 'no-frame' };
    const frames = [];
    let u = first;
    for (let i = 0; i < ${FRAME_COUNT}; i++) {
      if (i > 0) {
        await sleep(${FRAME_INTERVAL_MS});
        u = await window.__wp.capture(${W});
      }
      if (!u) return { err: 'no-frame', at: i };
      frames.push(await (${RGBA_FROM_DATA_URL})(u));
    }
    return { frames };
  })()`, 90000);
  if (!out || out.err) throw new Error('scene capture: ' + JSON.stringify(out || {}));
  return out.frames.map((s) => Buffer.from(s, 'base64'));
}

async function captureVideo(cdp, sid, base, url) {
  await nav(cdp, sid, base + '/cwpe/preflight');
  const out = await evaluate(cdp, sid, `(async () => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = ${JSON.stringify(url)};
    v.style.cssText = 'position:fixed;left:0;top:0;width:${W}px;height:${H}px;opacity:.01;pointer-events:none';
    document.documentElement.appendChild(v);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('video load timeout')), 20000);
      v.addEventListener('loadeddata', () => { clearTimeout(t); resolve(); }, { once: true });
      v.addEventListener('error', () => {
        clearTimeout(t);
        reject(new Error('video error ' + (v.error && (v.error.message || v.error.code))));
      }, { once: true });
    });
    const startAt = v.duration < 2.2 ? 0 : Math.min(1.0, v.duration * 0.12);
    if (startAt > 0.05) await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('seek timeout')), 15000);
      v.addEventListener('seeked', () => { clearTimeout(t); resolve(); }, { once: true });
      v.currentTime = startAt;
    });
    await v.play();
    await new Promise(r => setTimeout(r, 80));
    const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H};
    const x = c.getContext('2d', { willReadFrequently: true });
    const t0 = performance.now();
    const frames = [];
    for (let i = 0; i < ${FRAME_COUNT}; i++) {
      const wait = i * ${FRAME_INTERVAL_MS} - (performance.now() - t0);
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      x.drawImage(v, 0, 0, ${W}, ${H});
      const d = x.getImageData(0, 0, ${W}, ${H}).data;
      let s = '';
      const step = 0x8000;
      for (let j = 0; j < d.length; j += step) s += String.fromCharCode.apply(null, d.subarray(j, j + step));
      frames.push(btoa(s));
    }
    v.pause(); v.remove();
    return { frames, w: v.videoWidth, h: v.videoHeight, duration: v.duration };
  })()`, 90000);
  if (!out || !Array.isArray(out.frames)) throw new Error('video capture failed');
  return out.frames.map((s) => Buffer.from(s, 'base64'));
}

async function captureItem(cdp, sid, item, inv, base) {
  const type = String(item.type || '').toLowerCase();
  if (type === 'scene') {
    if (item.sceneLiveSrc) return captureScene(cdp, sid, sceneLiveUrl(item, inv, base));
    if (item.sceneVideo) return captureVideo(cdp, sid, base, new URL(String(item.sceneVideo), base + '/').href);
    throw new Error('scene has no live source');
  }
  if (type === 'web') {
    const url = sceneLiveUrl(item, inv, base);
    if (!url) throw new Error('web has no live source');
    return captureScene(cdp, sid, url);
  }
  if (type === 'video') {
    if (!item.media) throw new Error('video has no media');
    return captureVideo(cdp, sid, base, new URL(String(item.media), base + '/').href);
  }
  throw new Error('unsupported type: ' + type);
}

/* ── frame warm-up / write ───────────────────────────────────────────────── */

function frameMean(buf) {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < buf.length; i += 64) {
    sum += buf[i] * 0.2126 + buf[i + 1] * 0.7152 + buf[i + 2] * 0.0722;
    n++;
  }
  return sum / n;
}

function prepareFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 6) throw new Error('too few frames');
  const means = frames.map(frameMean);
  if (Math.max(...means) < 2) throw new Error('all-black frames');
  let start = 0;
  while (start < frames.length - 6 && means[start] < 2) start++;
  if (start > 0 && frames.length - start >= 8) return frames.slice(start);
  return frames;
}

function previewExists(dir) {
  try { return statSync(join(dir, 'preview.gif')).size > 0; } catch { return false; }
}

async function writePreview(dir, frames) {
  const gif = encodeGif(frames);
  if (gif.length < 2048) throw new Error(`encoded gif too small (${gif.length})`);
  const target = join(dir, 'preview.gif');
  const tmp = `${target}.cwpe.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, gif);
  try {
    let existing = null;
    try { existing = (await stat(target)).size; } catch { /* absent */ }
    if (existing > 0) return { skipped: true, bytes: gif.length };
    if (existing === 0) await unlink(target);
    await rename(tmp, target);
    return { skipped: false, bytes: gif.length };
  } finally {
    try { await unlink(tmp); } catch { /* renamed */ }
  }
}

/* ── worker ──────────────────────────────────────────────────────────────── */

function readIndex(cacheDir) {
  try {
    return JSON.parse(readFileSync(join(cacheDir, 'inventory-index.json'), 'utf8'));
  } catch {
    return null;
  }
}

function collectCandidates(inv, cacheDir) {
  const index = readIndex(cacheDir);
  if (!index || !Array.isArray(index.we)) return [];
  const byId = new Map((inv.wallpapers || []).map((w) => [String(w.id), w]));
  const out = [];
  for (const raw of index.we) {
    const type = String(raw.type || '').toLowerCase();
    if (type !== 'scene' && type !== 'video' && type !== 'web') continue;
    const id = String(raw.id || '');
    const dir = raw.dirAbs;
    const w = byId.get(id);
    if (!id || !dir || !w || previewExists(dir)) continue;
    let mtime = 0;
    try { mtime = statSync(dir).mtimeMs; } catch { /* keep 0 */ }
    out.push({ id, dir, type, w, mtime });
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

async function fetchInventory(base) {
  const res = await fetch(base + '/wallpaper-engine/inventory', {
    signal: AbortSignal.timeout(60000),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error('inventory HTTP ' + res.status);
  const json = await res.json();
  if (!json || !Array.isArray(json.wallpapers)) throw new Error('inventory payload malformed');
  return json;
}

export function startAutoPreview(options = {}) {
  const base = String(options.base || 'http://127.0.0.1:9327').replace(/\/+$/, '');
  const log = typeof options.log === 'function' ? options.log : (...args) => console.log('[cwpe] preview-auto', ...args);
  const defaultCacheDir = String(options.cacheDir || '');
  const disabled = process.env.CWPE_DISABLE_AUTO_PREVIEW === '1';
  let stopped = false;
  let running = false;
  let timer = null;
  let active = null;
  let warnedBrowser = false;

  if (disabled) return { stop() {} };
  if (typeof fetch !== 'function') {
    log('skip: this Node.js has no fetch');
    return { stop() {} };
  }

  const failed = new Map();

  function schedule(ms) {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, Math.max(1000, ms));
    timer.unref?.();
  }

  async function tick() {
    if (stopped || running) return;
    running = true;
    let delay = IDLE_MS;
    try {
      const browser = findBrowser();
      if (!browser) {
        if (!warnedBrowser) {
          warnedBrowser = true;
          log('skip: no Edge or Chrome found');
        }
        delay = BROWSER_RETRY_MS;
        return;
      }
      warnedBrowser = false;

      let inv;
      try {
        inv = await fetchInventory(base);
      } catch (err) {
        delay = 60000;
        return;
      }
      const cacheDir = String(inv.cacheDir || defaultCacheDir || '');
      if (!cacheDir) return;

      const now = Date.now();
      for (const [id, until] of failed) if (until <= now) failed.delete(id);
      const candidates = collectCandidates(inv, cacheDir);
      const todo = candidates.filter((c) => !failed.has(c.id)).slice(0, BATCH_MAX);
      if (!todo.length) return;

      let session = null;
      try {
        session = await launchBrowser(browser);
        active = session;
        const sid = await newPage(session.cdp);
        for (const c of todo) {
          if (stopped) break;
          try {
            const frames = await captureItem(session.cdp, sid, c.w, inv, base);
            const ready = prepareFrames(frames);
            const out = await writePreview(c.dir, ready);
            failed.delete(c.id);
            if (!out.skipped) log(`+ ${c.id} ${c.type} ${Math.round(out.bytes / 1024)}KB ${ready.length}f`);
          } catch (err) {
            failed.set(c.id, Date.now() + FAIL_COOLDOWN_MS);
            log(`! ${c.id} ${c.type}: ${String(err && err.message || err).slice(0, 160)}`);
          }
        }
      } catch (err) {
        delay = 120000;
        log('browser: ' + String(err && err.message || err).slice(0, 180));
      } finally {
        const s = session;
        if (active === s) active = null;
        if (s) await closeBrowser(s);
      }
      delay = AFTER_BATCH_MS;
    } catch (err) {
      delay = 60000;
      log('tick: ' + String(err && err.message || err).slice(0, 180));
    } finally {
      running = false;
      schedule(delay);
    }
  }

  schedule(INITIAL_DELAY_MS);

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      if (active) {
        const s = active;
        active = null;
        void closeBrowser(s);
      }
    },
    _tickNow() { return tick(); },
  };
}

export const __test = {
  W, H, FRAME_COUNT,
  encodeGif, frameMean, prepareFrames, lzw,
  findBrowser, sceneLiveUrl, collectCandidates,
};
