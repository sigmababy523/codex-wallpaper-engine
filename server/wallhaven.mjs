/**
 * Wallhaven 壁纸：只读 SFW 搜索 + 缩略图代理 + 原图下载。
 * 只访问白名单域名（wallhaven.cc / w.wallhaven.cc / th.wallhaven.cc），
 * 不接受客户端传来的任意 URL；直连失败且系统有代理时改用 curl 走系统代理。
 * 下载的原图转给本机 /cwpe/upload，和手动上传走同一条入库/校验路径。
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import { systemProxyUrl } from './system-proxy.mjs';
import { ui } from './i18n.mjs';

const API_SEARCH = 'https://wallhaven.cc/api/v1/search';
const UA = 'CodexWallpaper (wallhaven)';
const ASSET_HOSTS = new Set(['w.wallhaven.cc', 'th.wallhaven.cc']);
const MAX_IMAGE = 50 * 1024 * 1024;
const MAX_THUMB = 4 * 1024 * 1024;
const THUMB_CACHE_BYTES = 64 * 1024 * 1024;
const THUMB_TTL_MS = 30 * 60 * 1000;

function curlGet(url, proxy, timeoutMs, onSpawn) {
  return new Promise((resolve, reject) => {
    const args = ['-sS', '-L', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-A', UA];
    if (proxy) args.push('-x', proxy);
    args.push(url);
    const p = spawn('curl', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (onSpawn) onSpawn(p);
    const out = [];
    let err = '';
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => { err += String(c); });
    p.on('error', (e) => reject(e));
    p.on('close', (code) => {
      if (code !== 0) { reject(new Error(err.trim().slice(0, 200) || ('curl exit ' + code))); return; }
      resolve(Buffer.concat(out));
    });
  });
}

async function fetchDirect(url, timeoutMs, outerSignal) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onOuter = () => ac.abort();
  if (outerSignal) {
    if (outerSignal.aborted) ac.abort();
    else outerSignal.addEventListener('abort', onOuter, { once: true });
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: '*/*' },
      signal: ac.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error(ui('空响应', 'Empty response'));
    return buf;
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', onOuter);
  }
}

// 直连和系统代理同时跑，谁先成功用谁；另一个立刻中止。
// 以前是直连等到超时才回退，慢线路会把每个请求拖成十几秒。
// 记住上一次成功的通道：后续请求先用它，避免每张缩略图都再起一个 curl 子进程；
// 首选失败就清掉记忆，回退到原来的竞速（另一个通道顺带被重试）。
let proxyWinner = null; // 'fetch' | 'curl' | null

async function getBuffer(url, timeoutMs = 20000) {
  const proxy = systemProxyUrl();
  if (!proxy) return fetchDirect(url, timeoutMs);
  if (proxyWinner === 'fetch') {
    try { return await fetchDirect(url, timeoutMs); }
    catch { proxyWinner = null; }
  } else if (proxyWinner === 'curl') {
    try { return await curlGet(url, proxy, timeoutMs); }
    catch { proxyWinner = null; }
  }
  const ac = new AbortController();
  let curlProc = null;
  let settled = false;
  return new Promise((resolve, reject) => {
    const finish = (ok, val, via) => {
      if (settled) return;
      settled = true;
      try { ac.abort(); } catch { /* ignore */ }
      try { if (curlProc && curlProc.exitCode === null) curlProc.kill(); } catch { /* ignore */ }
      if (ok) { proxyWinner = via; resolve(val); } else reject(val);
    };
    let failed = 0;
    let lastErr = null;
    const fail = (err) => { lastErr = err; failed++; if (failed === 2) finish(false, lastErr); };
    fetchDirect(url, timeoutMs, ac.signal).then((b) => finish(true, b, 'fetch'), fail);
    curlGet(url, proxy, timeoutMs, (p) => { curlProc = p; }).then((b) => finish(true, b, 'curl'), fail);
  });
}

export function safeAssetUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return ''; }
  if (u.protocol !== 'https:') return '';
  if (!ASSET_HOSTS.has(u.hostname.toLowerCase())) return '';
  return u.toString();
}

function sniffImage(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

// 搜索结果缓存：正常 5 分钟、降级/空结果 10 秒，最多 100 条；同 key 并发只打一次上游。
// 错误（throw）不进缓存，下次请求重试。只缓存搜索 JSON，不缓存图片字节。
const SEARCH_TTL_MS = 5 * 60 * 1000;
const SEARCH_DEGRADED_TTL_MS = 10 * 1000;
const SEARCH_CACHE_MAX = 100;
const searchCache = new Map(); // key -> { at, ttl, value }
const searchInflight = new Map(); // key -> Promise

function searchKey(query, page) {
  const q = String(query || '').trim().slice(0, 80);
  const p = Math.min(1000, Math.max(1, Number(page) | 0));
  return JSON.stringify([q, p]);
}

async function searchWallhavenUncached(query, page) {
  const q = String(query || '').trim().slice(0, 80);
  const params = new URLSearchParams({
    purity: '100',
    categories: '111',
    sorting: q ? 'relevance' : 'toplist',
    atleast: '1920x1080',
    page: String(Math.min(1000, Math.max(1, Number(page) | 0))),
  });
  if (q) params.set('q', q);
  const buf = await getBuffer(API_SEARCH + '?' + params.toString(), 15000);
  let json;
  try { json = JSON.parse(buf.toString('utf8')); } catch { throw new Error(ui('Wallhaven 返回了无法解析的内容', 'Wallhaven returned unparseable content')); }
  const data = Array.isArray(json && json.data) ? json.data : [];
  const items = data.map((it) => ({
    id: String(it.id || ''),
    thumb: String((it.thumbs && (it.thumbs.large || it.thumbs.original || it.thumbs.small)) || ''),
    url: safeAssetUrl(it.path),
    resolution: String(it.resolution || ''),
    colors: Array.isArray(it.colors) ? it.colors.slice(0, 4) : [],
  })).filter((it) => it.id && it.thumb && it.url);
  const meta = (json && json.meta) || {};
  return {
    items,
    page: Number(meta.current_page) || 1,
    lastPage: Number(meta.last_page) || 1,
    // 空结果，或有条目因缺字段被过滤掉：视为降级结果，只短缓存。
    degraded: items.length === 0 || items.length < data.length,
  };
}

export function searchWallhaven(query, page = 1) {
  const key = searchKey(query, page);
  const now = Date.now();
  const hit = searchCache.get(key);
  if (hit && now - hit.at < hit.ttl) return Promise.resolve(hit.value);
  if (hit) searchCache.delete(key);
  const running = searchInflight.get(key);
  if (running) return running;
  const job = searchWallhavenUncached(query, page).then((value) => {
    const ttl = value && value.degraded ? SEARCH_DEGRADED_TTL_MS : SEARCH_TTL_MS;
    searchCache.delete(key);
    searchCache.set(key, { at: Date.now(), ttl, value });
    while (searchCache.size > SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value);
    return value;
  }).finally(() => {
    searchInflight.delete(key);
  });
  searchInflight.set(key, job);
  return job;
}

const thumbCache = new Map();
let thumbBytes = 0;
const thumbInflight = new Map();

function thumbDrop(url) {
  const hit = thumbCache.get(url);
  if (!hit) return;
  thumbCache.delete(url);
  thumbBytes -= hit.buf.length;
}
function thumbGet(url) {
  const hit = thumbCache.get(url);
  if (!hit) return null;
  if (Date.now() - hit.at > THUMB_TTL_MS) { thumbDrop(url); return null; }
  // 命中后挪到队尾：Map 迭代顺序就是淘汰顺序
  thumbCache.delete(url);
  thumbCache.set(url, hit);
  return hit;
}
function thumbPut(url, buf, ctype) {
  thumbDrop(url);
  thumbCache.set(url, { buf, ctype, at: Date.now() });
  thumbBytes += buf.length;
  while (thumbBytes > THUMB_CACHE_BYTES && thumbCache.size) {
    const [k, v] = thumbCache.entries().next().value;
    thumbCache.delete(k);
    thumbBytes -= v.buf.length;
  }
}
export async function fetchThumb(rawUrl) {
  const url = safeAssetUrl(rawUrl);
  if (!url) throw new Error(ui('无效的图片地址', 'Invalid image URL'));
  const hit = thumbGet(url);
  if (hit) return hit;
  let waiting = thumbInflight.get(url);
  if (!waiting) {
    waiting = (async () => {
      const buf = await getBuffer(url, 20000);
      if (buf.length > MAX_THUMB) throw new Error(ui('缩略图过大', 'Thumbnail is too large'));
      const ctype = sniffImage(buf);
      if (!ctype) throw new Error(ui('不是有效的图片', 'Not a valid image'));
      thumbPut(url, buf, ctype);
      return thumbCache.get(url);
    })().finally(() => { thumbInflight.delete(url); });
    thumbInflight.set(url, waiting);
  }
  return waiting;
}

export async function downloadWallhaven(rawUrl, host, port, title) {
  const url = safeAssetUrl(rawUrl);
  if (!url) throw new Error(ui('无效的图片地址', 'Invalid image URL'));
  const buf = await getBuffer(url, 90000);
  if (!buf.length) throw new Error(ui('图片为空', 'Image is empty'));
  if (buf.length > MAX_IMAGE) throw new Error(ui('图片过大（上限 50MB）', 'Image is too large (max 50MB)'));
  const ctype = sniffImage(buf);
  if (ctype !== 'image/jpeg' && ctype !== 'image/png') throw new Error(ui('只支持 JPG / PNG 图片', 'Only JPG / PNG images are supported'));
  const clean = String(title || '').trim().slice(0, 60) || 'wallhaven';
  return new Promise((resolve, reject) => {
    const req = http.request({
      host, port,
      path: '/cwpe/upload?title=' + encodeURIComponent(clean),
      method: 'POST',
      headers: { 'Content-Type': ctype, 'Content-Length': buf.length },
    }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        let json = {};
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* ignore */ }
        resolve({ status: r.statusCode || 500, json });
      });
    });
    req.on('error', reject);
    req.end(buf);
  });
}
