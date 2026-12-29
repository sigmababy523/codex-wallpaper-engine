/**
 * codexpp-wallpaper-engine — standalone host half.
 *
 * Runs the DSH Wallpaper Engine plugin's host stack without DSH:
 *   - shims `ctx.webServer` with a plain node:http router that understands
 *     the plugin's `register({ kind: 'exact'|'prefix', path, handler, method? })`
 *     contract (matching semantics: exact = pathname === path,
 *     prefix = pathname === path || pathname.startsWith(path + '/')),
 *   - drives the main package `apply(ctx)` and every host-side(rows) with a
 *     hand-rolled ctx (webServer / effect / provide / get / logger) instead of
 *     a full cordis app,
 *   - disables the two DSH-only startup self-checks via the plugin's own
 *     escape hatch DSH_WE_SKIP_HOST_CHECK=1.
 *
 * Port: 127.0.0.1:9327 (override with CODEXP_WE_PORT).
 * All plugin env knobs keep working: DSH_WE_STEAM_ROOT, DSH_WE_DATA_DIR,
 * DSH_WE_CACHE_DIR, DSH_WE_FFMPEG, DSH_WE_LOG_LEVEL, DSH_WE_UPLOAD_DIR …
 */

// ── env MUST precede plugin imports (the plugin kernel reads env at module
//    evaluation time; verified by the repo's own verify-adapter guard) ────────
process.env.DSH_WE_SKIP_HOST_CHECK = '1';
if (!process.env.DSH_WE_LOG_LEVEL) process.env.DSH_WE_LOG_LEVEL = 'info';
// 独立数据目录：不与 DSH 里已装的同名插件共享 config.json / 缓存（双进程会互相竞写）。
// 首次启动若没有历史配置，从 DSH 的数据目录做一次性种子（带上用户之前选中的壁纸）。
import { existsSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoPrepareUpdate, checkUpdate, installUpdate, startUpdate, updateStatus } from './updates.mjs';
import { updatePageHtml } from './update-page.mjs';
import { clientFile, readClient } from './inject-payload.mjs';
import { readRegistryEnv, resolveSharedDataDir, sameDir, mergeUploadDirs, isInstallUploadDir } from './data-paths.mjs';
import { renameUploadMeta } from './upload-meta.mjs';
import { acceptFeedback } from './feedback.mjs';
import { searchWallhaven, fetchThumb, downloadWallhaven } from './wallhaven.mjs';
import { installWorkshopProxyFetch, runWorkshopProxyScoped } from './workshop-proxy.mjs';
import { startAutoPreview } from './auto-preview.mjs';
import { ui } from './i18n.mjs';
const PORT_ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(PORT_ROOT, '..', 'data');
const CACHE_DIR = join(PORT_ROOT, '..', 'cache');
// ⚠️ 必须**无条件**覆盖 DSH_WE_DATA_DIR：用户机器上它是**全局用户环境变量**
// （实测 = E:\AI\DSH\.dsh-wallpaper-engine），子进程原样继承 —— 只写「没设才设」等于没隔离，
// 官方 Codex 与 DSH 桌面读同一份 config.json，任何一边换壁纸另一边跟着变。
// 但更新器从旧版继承来的可能是安装目录的 data：这里先从调用方/上次记录/注册表找回原库。
const INHERITED_DATA_DIR = String(process.env.DSH_WE_DATA_DIR || '').trim();
const savedConnect = readConnect();
const entryUploadDir = String(process.env.DSH_WE_UPLOAD_DIR || '').trim();
const entryUploadIsInternal = isInstallUploadDir(entryUploadDir, DATA_DIR);
const explicitUploadEnv = entryUploadDir && !entryUploadIsInternal;
const existingDir = (p) => !!p && existsSync(p);
const inheritedShared = process.env.CWPE_SHARED_DATA_DIR || INHERITED_DATA_DIR;
const inheritedReady = existingDir(inheritedShared) && !sameDir(inheritedShared, DATA_DIR);
const registryShared = inheritedReady ? '' : readRegistryEnv('DSH_WE_DATA_DIR');
const homeData = join(homedir(), '.dsh-wallpaper-engine');
const SHARED_DATA_DIR = resolveSharedDataDir({
  inherited: existingDir(inheritedShared) ? inheritedShared : '',
  saved: existingDir(savedConnect.sharedDataDir) ? savedConnect.sharedDataDir : '',
  registry: existingDir(registryShared) ? registryShared : '',
  home: existingDir(homeData) ? homeData : '',
  installDataDir: DATA_DIR,
});
process.env.DSH_WE_DATA_DIR = DATA_DIR;
if (!process.env.DSH_WE_CACHE_DIR) process.env.DSH_WE_CACHE_DIR = CACHE_DIR;
if (SHARED_DATA_DIR) process.env.CWPE_SHARED_DATA_DIR = SHARED_DATA_DIR;
else delete process.env.CWPE_SHARED_DATA_DIR;
// 1.0.31/1.0.32 的更新链会把安装目录自己的 uploads 原样继承下来；必须丢掉，
// 否则它虽然存在，却会压过真正共享库，界面永远显示 0 张上传壁纸。
if (entryUploadIsInternal) delete process.env.DSH_WE_UPLOAD_DIR;

// 旧版更新器把安装目录的 DSH_WE_DATA_DIR 传了下去，启动后会把空的安装目录 uploads
// 当成共享库。首次发现原库时，把那次误落进安装目录的上传补回原库；只补缺，不覆盖。
let recoveryRan = false;
if (SHARED_DATA_DIR && !savedConnect.uploadDir && !savedConnect.uploadRecoveryDone && !explicitUploadEnv) {
  try {
    const merged = mergeUploadDirs(join(DATA_DIR, 'uploads'), join(SHARED_DATA_DIR, 'uploads'));
    if (merged.copied || merged.meta) {
      console.log(`[cwpe] recovered local uploads: copied=${merged.copied} skipped=${merged.skipped} meta=${merged.meta}`);
    }
    recoveryRan = true;
  } catch (err) {
    console.error('[cwpe] local upload recovery failed (continuing):', err && err.message);
  }
}
const connectPatch = {};
if (SHARED_DATA_DIR && savedConnect.sharedDataDir !== SHARED_DATA_DIR) connectPatch.sharedDataDir = SHARED_DATA_DIR;
if (recoveryRan && savedConnect.uploadRecoveryDone !== true) connectPatch.uploadRecoveryDone = true;
if (Object.keys(connectPatch).length) {
  try { writeConnect(connectPatch); } catch { /* ignore */ }
}

// 上传默认位置：用户在面板里选过的目录（data/connect.json 的 uploadDir）优先于 DSH 共享上传库；
// 都没选过才退回与 DSH 共用（换壁纸要分开，但「库里有哪些壁纸」是同一批文件）。
if (!process.env.DSH_WE_UPLOAD_DIR) {
  const savedUploadDir = savedConnect.uploadDir;
  if (savedUploadDir) process.env.DSH_WE_UPLOAD_DIR = savedUploadDir;
}
if (!process.env.DSH_WE_UPLOAD_DIR) {
  const sharedUploads = SHARED_DATA_DIR ? join(SHARED_DATA_DIR, 'uploads') : '';
  if (sharedUploads && existsSync(sharedUploads)) process.env.DSH_WE_UPLOAD_DIR = sharedUploads;
}
if (process.env.DSH_WE_UPLOAD_DIR) process.env.CWPE_UPLOAD_DIR = process.env.DSH_WE_UPLOAD_DIR;
else delete process.env.CWPE_UPLOAD_DIR;
try {
  mkdirSync(DATA_DIR, { recursive: true });
  const target = join(DATA_DIR, 'config.json');
  if (!existsSync(target)) {
    // 一次性种子：优先继承当前共用的那份配置（保住用户此刻的壁纸），再退旧的 homedir 位置。
    const seeds = [SHARED_DATA_DIR && join(SHARED_DATA_DIR, 'config.json'), join(homedir(), '.dsh-wallpaper-engine', 'config.json')].filter(Boolean);
    const hit = seeds.find((p) => existsSync(p));
    if (hit) {
      copyFileSync(hit, target);
      console.log('[cwpe] seeded config from ' + hit);
    }
  }
} catch (err) {
  console.error('[cwpe] data dir seed failed (continuing):', err && err.message);
}

import http from 'node:http';
import { appendFileSync, closeSync, createReadStream, createWriteStream, openSync, readFileSync, readSync, statSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { applyConnectEnv, connect, pickFolder, preflight, writeConnect, readConnect } from './connect.mjs';
import { createMp4ProbeKit } from './node_modules/dsh-plugin-wallpaper-engine/lib/media/mp4-probe.js';
import * as transcode from './transcode.mjs';
import { patchRenderer } from './patch-renderer.mjs';

// 渲染页补丁（场景画质档 + 壁纸属性通道）：npm 依赖里的 renderer.js 上游没有这两段，
// 装完补一次；带标记即跳过，依赖升级后自动补回。
patchRenderer({ quiet: true });

const PORT = Number(process.env.CODEXP_WE_PORT || 9327);
const HOST = '127.0.0.1';
const REQ_LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'requests.log');

/** 请求流水：直接追加写文件，不依赖 stdout 重定向的缓冲行为。 */
function reqLog(line) {
  try {
    appendFileSync(REQ_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch { /* ignore */ }
}

// ── 上传默认位置 + 上传校验 ──────────────────────────────────────────────────
// 上游插件的 /wallpaper-engine/upload 只认 MIME，不限视频时长/分辨率；客户端上传改走
// /cwpe/upload 先校验，通过后再转发给上游存储（id、.meta.json 去重仍由插件负责）。
const UPLOAD_MIME_EXT = { 'video/mp4': 'mp4', 'image/jpeg': 'jpg', 'image/png': 'png' };
const UPLOAD_LIMITS = {
  imageBytes: 50 * 1024 * 1024,
  videoBytes: 100 * 1024 * 1024,
  videoSeconds: 60,
  videoWidth: 3840,
  videoHeight: 2160,
};
const UPLOAD_VIDEO_CODECS = new Set(['avc1', 'hvc1', 'hev1', 'vp09', 'av01']);
const mediaProbe = createMp4ProbeKit();

/** 没有选过保存位置时的默认路径：与 DSH 共用的上传库（存在时），否则 data/uploads。 */
function defaultUploadDir() {
  const shared = SHARED_DATA_DIR ? join(SHARED_DATA_DIR, 'uploads') : '';
  return shared && existsSync(shared) ? shared : join(DATA_DIR, 'uploads');
}

/** 给本机自己的另一条路由发 JSON POST（切上传目录时转发给插件路由）。 */
function postSelfJson(pathname, payload) {
  return new Promise((resolveP, rejectP) => {
    const raw = Buffer.from(JSON.stringify(payload || {}), 'utf8');
    const r = http.request({
      host: HOST, port: PORT, path: pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': raw.length },
    }, (up) => {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => resolveP({ status: up.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', rejectP);
    r.end(raw);
  });
}

/** 读文件头判断 JPG / PNG 魔数（防 MIME 伪装）。 */
function imageMagicOk(abs, ext) {
  try {
    const fd = openSync(abs, 'r');
    try {
      const head = Buffer.alloc(8);
      const n = readSync(fd, head, 0, 8, 0);
      if (ext === 'jpg') return n >= 3 && head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF;
      if (ext === 'png') return n >= 8 && head.equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
      return false;
    } finally { closeSync(fd); }
  } catch { return false; }
}

// ── webServer shim ────────────────────────────────────────────────────────────
function createRouter(log) {
  const routes = [];
  // 精确路由 O(1) 索引，前缀路由按首段分桶：每个请求不再线性扫全表。
  // 语义与原实现一致：路径最长者胜出，等长时先注册者胜出。
  const exact = new Map();           // path -> route
  const prefixBuckets = new Map();   // 首段 -> route[]
  let seq = 0;
  const firstSeg = (p) => (p === '/' ? '' : p.slice(1).split('/')[0]);
  const allowed = (r, method) => !r.methods || r.methods.includes(method);
  const better = (r, best) => {
    if (!best) return true;
    if (r.path.length !== best.path.length) return r.path.length > best.path.length;
    return r.seq < best.seq;
  };
  const unindex = (route) => {
    if (route.kind === 'exact') {
      if (exact.get(route.path) === route) exact.delete(route.path);
      return;
    }
    const bucket = prefixBuckets.get(firstSeg(route.path));
    if (!bucket) return;
    const i = bucket.indexOf(route);
    if (i >= 0) bucket.splice(i, 1);
    if (!bucket.length) prefixBuckets.delete(firstSeg(route.path));
  };
  return {
    register(spec) {
      const path = spec && typeof spec.path === 'string' ? spec.path : null;
      const handler = spec && typeof spec.handler === 'function' ? spec.handler : null;
      if (!path || !handler) {
        const err = new Error('webserver: invalid route spec (missing path/handler)');
        err.route = { path };
        err.path = path;
        throw err;
      }
      const kind = spec.kind === 'exact' ? 'exact' : 'prefix';
      const methods = spec.method
        ? (Array.isArray(spec.method) ? spec.method : [spec.method]).map((m) => String(m).toUpperCase())
        : null;
      const dup = kind === 'exact'
        ? exact.has(path)
        : routes.some((r) => r.path === path && r.kind === kind);
      if (dup) {
        const err = new Error(`webserver: duplicate ${kind} route for path ${path}`);
        err.route = { path };
        err.path = path;
        throw err;
      }
      const route = { path, kind, methods, handler, seq: seq++ };
      routes.push(route);
      if (kind === 'exact') exact.set(path, route);
      else {
        const key = firstSeg(path);
        const bucket = prefixBuckets.get(key);
        if (bucket) bucket.push(route); else prefixBuckets.set(key, [route]);
      }
      return () => {
        const i = routes.indexOf(route);
        if (i >= 0) routes.splice(i, 1);
        unindex(route);
      };
    },
    dispatch(req) {
      const method = (req.method || 'GET').toUpperCase();
      let pathname = '/';
      try {
        pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      } catch { /* keep '/' */ }
      let best = null;
      const ex = exact.get(pathname);
      if (ex && allowed(ex, method)) best = ex;
      const bucket = prefixBuckets.get(firstSeg(pathname));
      if (bucket) {
        for (const r of bucket) {
          if (!allowed(r, method)) continue;
          if (!(pathname === r.path || pathname.startsWith(r.path + '/'))) continue;
          if (better(r, best)) best = r;
        }
      }
      return best;
    },
    count: () => routes.length,
    list: () => routes.map((r) => `${r.kind.padEnd(7)} ${r.path}`),
  };
}

// ── hand-rolled fiber ctx (covers every ctx API the plugin stack touches) ────
function bootContext(router) {
  const services = Object.create(null);
  const effects = [];
  const ctx = {
    webServer: router,
    logger: undefined,
    loader: undefined,
    effect(fn) {
      // Cordis 语义：effect 立即执行回调并收集它返回的 disposer。
      // 插件用 `ctx.effect(() => handOffTeardown(...))` 拿到的是 teardown 回调本身，
      // 旧实现把 fn 自身压到 teardown 才调用，disposer 永远不执行。
      if (typeof fn !== 'function') return () => {};
      const dispose = fn();
      if (typeof dispose !== 'function') return () => {};
      effects.push(dispose);
      return () => {
        const i = effects.indexOf(dispose);
        if (i >= 0) effects.splice(i, 1);
      };
    },
    provide(name, value) {
      services[name] = value;
      if (!Object.prototype.hasOwnProperty.call(ctx, name)) {
        Object.defineProperty(ctx, name, { value, writable: true, configurable: true, enumerable: true });
      }
      return () => { /* service revoked on teardown */ };
    },
    get(name) {
      if (!Object.prototype.hasOwnProperty.call(services, name)) {
        throw new Error(`cannot get property "${name}"`);
      }
      return services[name];
    },
  };
  ctx.teardown = () => {
    for (const fn of [...effects].reverse()) {
      try { fn(); } catch (err) { console.error('[cwpe] teardown error:', err && err.message); }
    }
    effects.length = 0;
  };
  return ctx;
}

// ── load the plugin stack ─────────────────────────────────────────────────────
async function loadPluginStack(ctx) {
  const main = await import('dsh-plugin-wallpaper-engine');
  const mainMod = main && main.default && typeof main.default.apply === 'function' ? main.default : main;
  if (typeof mainMod.apply !== 'function') throw new Error('main package exports no apply()');
  const mainTeardown = mainMod.apply(ctx);
  console.log('[cwpe] main row loaded');

  const rows = [
    'dsh-plugin-wallpaper-engine-about-notice',
    'dsh-plugin-wallpaper-engine-mascot-avatar',
    'dsh-plugin-wallpaper-engine-media-bridge',
    'dsh-plugin-wallpaper-engine-fonts',
    'dsh-plugin-wallpaper-engine-glass',
    'dsh-plugin-wallpaper-engine-fx',
    'dsh-plugin-wallpaper-engine-parallax',
  ];
  for (const name of rows) {
    let mod;
    try {
      mod = await import(name);
    } catch (err) {
      console.error(`[cwpe] row ${name} import failed: ${err && err.message}`);
      continue;
    }
    const plugin = mod && mod.default && typeof mod.default.apply === 'function' ? mod.default : mod;
    if (typeof plugin.apply !== 'function') {
      console.error(`[cwpe] row ${name} has no apply()`);
      continue;
    }
    try {
      plugin.apply(ctx, {});
      console.log(`[cwpe] row ${name} loaded`);
    } catch (err) {
      console.error(`[cwpe] row ${name} apply failed: ${err && (err.stack || err.message || err)}`);
    }
  }
  return mainTeardown;
}

// ── http server ───────────────────────────────────────────────────────────────
async function main() {
  const log = console.log.bind(console);
  const router = createRouter(log);
  const ctx = bootContext(router);

  // 连接配置必须在 import 插件之前翻译成环境变量（插件在模块求值时就读 DSH_WE_STEAM_ROOT）
  const connectConf = applyConnectEnv();
  if (connectConf.steamRoots.length) {
    console.log('[cwpe] steam roots from connect.json: ' + connectConf.steamRoots.join(' ; '));
  }

  // ── 连接壁纸库（Codex++ 自己的接口，路径都在 /cwpe/ 下） ──────────────────────
  const sendJson = (res, obj, code) => {
    res.statusCode = code || 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  };
  const readBody = (req) => new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    req.on('data', (c) => {
      size += c.length;
      if (size > 65536) { finish({}); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        finish(raw ? JSON.parse(raw) : {});
      } catch { finish({}); }
    });
    req.on('error', () => finish({}));
    req.on('aborted', () => finish({}));
  });

  router.register({
    kind: 'exact', path: '/cwpe/preflight', method: 'GET',
    handler: (req, res) => sendJson(res, preflight()),
  });
  router.register({
    kind: 'exact', path: '/cwpe/pick-folder', method: ['POST', 'GET'],
    handler: async (req, res) => {
      let body = {};
      if ((req.method || '').toUpperCase() === 'POST') body = await readBody(req);
      const desc = body && typeof body.description === 'string' ? body.description.slice(0, 120) : undefined;
      const picked = await pickFolder(desc);
      sendJson(res, picked);
    },
  });
  router.register({
    kind: 'exact', path: '/cwpe/connect', method: 'POST',
    handler: async (req, res) => {
      const body = await readBody(req);
      const out = connect(body.path || body.steamRoot || '');
      sendJson(res, out, out.ok ? 200 : 400);
      if (out.ok) {
        // 目录只在进程启动时读一次，写完配置主动退出，由 supervisor 拉起来
        console.log('[cwpe] connected to ' + out.root + ' -> restarting host');
        setTimeout(() => process.exit(0), 400);
      }
    },
  });
  // 上传默认保存位置：reset=true 恢复默认（DSH 共享上传库 / data/uploads），否则切到 dir。
  // 插件的 setUploadDir 负责迁移文件并写它自己的 config.json；这里再写 connect.json，
  // 让下次启动 standalone 时优先用这个目录（否则会被共享上传库/旧配置覆盖回去）。
  router.register({
    kind: 'exact', path: '/cwpe/upload-dir', method: 'POST',
    handler: async (req, res) => {
      const body = await readBody(req);
      const reset = body && body.reset === true;
      const dir = reset ? defaultUploadDir() : String((body && body.dir) || '').trim();
      if (!dir) { sendJson(res, { ok: false, error: ui('请输入有效的目录路径', 'Please enter a valid directory path') }, 400); return; }
      let out;
      try {
        out = await postSelfJson('/wallpaper-engine/upload-dir', { dir, migrate: !(body && body.migrate === false) });
      } catch (err) {
        sendJson(res, { ok: false, error: ui('切换保存位置失败：', 'Failed to change the save location: ') + String((err && err.message) || err) }, 502);
        return;
      }
      let parsed = {};
      try { parsed = JSON.parse(out.text || '{}'); } catch { /* ignore */ }
      if (out.status < 200 || out.status >= 300) {
        sendJson(res, { ok: false, error: parsed.error || ui('切换保存位置失败（HTTP ' + out.status + '）', 'Failed to change the save location (HTTP ' + out.status + ')') }, out.status || 500);
        return;
      }
      const target = parsed.uploadDir || dir;
      const saved = writeConnect({ uploadDir: reset ? '' : target });
      process.env.DSH_WE_UPLOAD_DIR = target;
      process.env.CWPE_UPLOAD_DIR = target;
      console.log('[cwpe] upload dir -> ' + target + (parsed.migrated ? ' (migrated ' + parsed.migrated + ')' : ''));
      sendJson(res, Object.assign({}, parsed, { ok: true, dir: target, saved: saved.ok }));
    },
  });
  // 重命名已上传的单张壁纸（只改 .meta.json 的 title，保留 sha256 / contentrating）。
  router.register({
    kind: 'exact', path: '/cwpe/rename', method: 'POST',
    handler: async (req, res) => {
      const body = await readBody(req);
      let dir = String(process.env.DSH_WE_UPLOAD_DIR || '').trim();
      if (!dir) {
        try {
          const cfg = JSON.parse(readFileSync(join(DATA_DIR, 'config.json'), 'utf8'));
          if (cfg && typeof cfg.uploadDir === 'string') dir = cfg.uploadDir.trim();
        } catch { /* ignore */ }
      }
      if (!dir) dir = join(DATA_DIR, 'uploads');
      if (!dir) { sendJson(res, { ok: false, error: ui('还没有上传目录', 'No upload directory yet') }, 400); return; }
      try {
        const out = await renameUploadMeta(dir, body && body.id, body && body.title);
        sendJson(res, Object.assign({ ok: true }, out));
      } catch (err) {
        const code = err && err.code === 'ENOENT' ? 404 : 400;
        sendJson(res, { ok: false, error: String((err && err.message) || err) }, code);
      }
    },
  });
  // 上传入口：先校验格式 / 大小 / 视频时长与分辨率，通过后原样转发给上游 /wallpaper-engine/upload。
  router.register({
    kind: 'exact', path: '/cwpe/upload', method: 'POST',
    handler: async (req, res) => {
      const q = new URL(req.url || '/', 'http://x').searchParams;
      const title = String(q.get('title') || '').trim().slice(0, 80);
      const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = UPLOAD_MIME_EXT[ctype];
      if (!ext) {
        sendJson(res, { error: ui('不支持的格式：' + (ctype || '空') + '（仅支持 JPG / PNG 图片和 MP4 视频）', 'Unsupported format: ' + (ctype || 'empty') + ' (only JPG / PNG images and MP4 videos are supported)') }, 415);
        return;
      }
      const isVideo = ext === 'mp4';
      const maxBytes = isVideo ? UPLOAD_LIMITS.videoBytes : UPLOAD_LIMITS.imageBytes;
      const tmpAbs = join(tmpdir(), 'cwpe-upload-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext + '.part');
      const saved = await new Promise((resolveP) => {
        const ws = createWriteStream(tmpAbs);
        let size = 0, failed = false, ended = false;
        let timer = setTimeout(() => fail(408, ui('上传超时', 'Upload timed out')), 60000);
        const cleanup = () => { try { unlinkSync(tmpAbs); } catch { /* ignore */ } };
        function fail(code, error) {
          if (failed) return;
          failed = true;
          clearTimeout(timer);
          try { ws.destroy(); } catch { /* ignore */ }
          cleanup();
          if (!res.headersSent) {
            sendJson(res, { error }, code);
            res.once('finish', () => { try { req.destroy(); } catch { /* ignore */ } });
          }
          resolveP(null);
        }
        const bump = () => { clearTimeout(timer); timer = setTimeout(() => fail(408, ui('上传超时', 'Upload timed out')), 60000); };
        ws.on('error', () => fail(500, ui('上传写入失败', 'Failed to write the upload')));
        req.on('data', (chunk) => {
          if (failed) return;
          bump();
          size += chunk.length;
          if (size > maxBytes) {
            fail(413, ui('文件过大（' + (isVideo ? '视频上限 100MB' : '图片上限 50MB') + '）', 'File is too large (' + (isVideo ? 'video limit 100MB' : 'image limit 50MB') + ')'));
            return;
          }
          if (!ws.write(chunk)) req.pause();
        });
        ws.on('drain', () => { if (!failed) req.resume(); });
        req.on('end', () => {
          if (failed) return;
          ended = true;
          clearTimeout(timer);
          ws.end(() => resolveP({ size }));
        });
        req.on('close', () => { if (!ended && !failed) fail(400, ui('上传中断', 'Upload interrupted')); });
        req.on('error', () => fail(400, ui('上传中断', 'Upload interrupted')));
      });
      if (!saved) return;
      let bad = '';
      if (isVideo) {
        const info = mediaProbe.getMediaInfo(tmpAbs);
        if (!info) bad = ui('无法读取这个 MP4 的视频信息（请使用常规 MP4，如 H.264 编码）', 'Cannot read video info from this MP4 (please use a standard MP4, e.g. H.264)');
        else if (!(Number(info.duration) > 0)) bad = ui('无法读取这个视频的时长（请使用常规 MP4）', 'Cannot read the duration of this video (please use a standard MP4)');
        else if (info.duration > UPLOAD_LIMITS.videoSeconds + 0.05) bad = ui('视频时长超出上限（' + info.duration.toFixed(1) + ' 秒，最多 ' + UPLOAD_LIMITS.videoSeconds + ' 秒）', 'Video duration exceeds the limit (' + info.duration.toFixed(1) + 's, max ' + UPLOAD_LIMITS.videoSeconds + 's)');
        else if (info.codec && !UPLOAD_VIDEO_CODECS.has(String(info.codec).toLowerCase())) bad = ui('不支持的视频编码：' + info.codec + '（请导出为 H.264 / H.265 / VP9 / AV1 的 MP4）', 'Unsupported video codec: ' + info.codec + ' (please export an MP4 with H.264 / H.265 / VP9 / AV1)');
        else if ((Number(info.width) || 0) > UPLOAD_LIMITS.videoWidth || (Number(info.height) || 0) > UPLOAD_LIMITS.videoHeight) bad = ui('视频分辨率超出上限（最多 ' + UPLOAD_LIMITS.videoWidth + '×' + UPLOAD_LIMITS.videoHeight + '）', 'Video resolution exceeds the limit (max ' + UPLOAD_LIMITS.videoWidth + '×' + UPLOAD_LIMITS.videoHeight + ')');
      } else if (!imageMagicOk(tmpAbs, ext)) {
        bad = ui('文件内容不是有效的 ' + (ext === 'png' ? 'PNG' : 'JPG') + ' 图片', 'File content is not a valid ' + (ext === 'png' ? 'PNG' : 'JPG') + ' image');
      }
      if (bad) { try { unlinkSync(tmpAbs); } catch { /* ignore */ } sendJson(res, { error: bad }, 415); return; }
      let upRes;
      try {
        upRes = await new Promise((resolveP, rejectP) => {
          const up = http.request({
            host: HOST, port: PORT,
            path: '/wallpaper-engine/upload' + (title ? '?title=' + encodeURIComponent(title) : ''),
            method: 'POST',
            headers: { 'Content-Type': ctype, 'Content-Length': saved.size },
          }, (r) => {
            const chunks = [];
            r.on('data', (c) => chunks.push(c));
            r.on('end', () => resolveP({ status: r.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }));
          });
          up.on('error', rejectP);
          const rs = createReadStream(tmpAbs);
          rs.on('error', rejectP);
          rs.pipe(up);
        });
      } catch (err) {
        try { unlinkSync(tmpAbs); } catch { /* ignore */ }
        sendJson(res, { error: ui('保存上传失败：', 'Failed to save the upload: ') + String((err && err.message) || err) }, 500);
        return;
      }
      try { unlinkSync(tmpAbs); } catch { /* ignore */ }
      let json = { error: ui('保存上传失败', 'Failed to save the upload') };
      try { json = JSON.parse(upRes.text || '{}'); } catch { /* ignore */ }
      sendJson(res, json, upRes.status >= 200 && upRes.status < 300 ? 200 : (upRes.status || 500));
    },
  });
  // ── Wallhaven 壁纸：搜索 / 缩略图 / 下载（下载后走上面的 /cwpe/upload 入库） ────
  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/wallhaven/search',
    handler: async (req, res) => {
      const q = new URL(req.url || '/', 'http://x').searchParams;
      try {
        const out = await searchWallhaven(q.get('q') || '', Number(q.get('page')) || 1);
        sendJson(res, Object.assign({ ok: true }, out));
      } catch (err) {
        sendJson(res, { ok: false, error: ui('Wallhaven 搜索失败：', 'Wallhaven search failed: ') + String((err && err.message) || err) }, 502);
      }
    },
  });
  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/wallhaven/thumb',
    handler: async (req, res) => {
      const q = new URL(req.url || '/', 'http://x').searchParams;
      try {
        const out = await fetchThumb(q.get('url') || '');
        res.writeHead(200, {
          'Content-Type': out.ctype,
          'Content-Length': String(out.buf.length),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(out.buf);
      } catch (err) {
        sendJson(res, { ok: false, error: String((err && err.message) || err) }, 502);
      }
    },
  });
  router.register({
    kind: 'exact', method: 'POST', path: '/cwpe/wallhaven/download',
    handler: async (req, res) => {
      const body = await readBody(req);
      try {
        const out = await downloadWallhaven(body && body.url, HOST, PORT, body && body.title);
        sendJson(res, out.json, out.status >= 200 && out.status < 300 ? 200 : (out.status || 502));
      } catch (err) {
        sendJson(res, { ok: false, error: ui('下载失败：', 'Download failed: ') + String((err && err.message) || err) }, 502);
      }
    },
  });
  router.register({
    kind: 'exact', path: '/cwpe/tutorial-done', method: 'POST',
    handler: async (req, res) => {
      writeConnect({ tutorialDone: true });
      sendJson(res, { ok: true, config: readConnect() });
    },
  });

  router.register({
    kind: 'exact', path: '/cwpe/health', method: 'GET',
    handler: (_req, res) => { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); },
  });

  // ── 原生态（零注入）开关 ────────────────────────────────────────────────
  // 客户端点「原生」→ {on:true}：宿主记 latch，注入器下次启动也不注入；
  // 外部恢复 → {on:false}：宿主置 restore=true，注入器再接入时把页面本地配置切回玻璃。
  const NATIVE_MODE_FILE = join(DATA_DIR, 'native-mode.json');
  // 注入器每 1.2s 轮询一次本路由：文件没变就不重复读盘/解析（mtime+size 判定）。
  let nativeCache = { mtimeMs: -1, size: -1, val: { on: false, restore: false, at: 0 } };
  const readNativeMode = () => {
    try {
      const st = statSync(NATIVE_MODE_FILE);
      if (st.mtimeMs === nativeCache.mtimeMs && st.size === nativeCache.size) return nativeCache.val;
      const o = JSON.parse(readFileSync(NATIVE_MODE_FILE, 'utf8'));
      const val = { on: o && o.on === true, restore: o && o.restore === true, at: Number(o && o.at) || 0 };
      nativeCache = { mtimeMs: st.mtimeMs, size: st.size, val };
      return val;
    } catch { nativeCache = { mtimeMs: -1, size: -1, val: { on: false, restore: false, at: 0 } }; return nativeCache.val; }
  };
  const writeNativeMode = (o) => {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      writeFileSync(NATIVE_MODE_FILE, JSON.stringify(o), 'utf8');
      nativeCache = { mtimeMs: -1, size: -1, val: nativeCache.val };   // 失效，下一次读走磁盘
    } catch { /* ignore */ }
  };
  router.register({
    kind: 'exact', path: '/cwpe/native', method: ['GET', 'POST'],
    handler: async (req, res) => {
      if (req.method === 'GET') { sendJson(res, { ok: true, ...readNativeMode() }); return; }
      const body = await readBody(req);
      if (body && body.on === true) writeNativeMode({ on: true, restore: false, at: Date.now() });
      else if (body && body.on === false) writeNativeMode({ on: false, restore: true, at: Date.now() });
      else if (body && body.restoreDone === true) {
        const cur = readNativeMode();
        writeNativeMode({ on: cur.on, restore: false, at: Date.now() });
      }
      sendJson(res, { ok: true, ...readNativeMode() });
    },
  });

  // ── 视频壁纸的抽帧副本 ───────────────────────────────────────────────────
  // 上游引擎的 /media-info + /transcoded 管线没在我们的宿主里注册（实测 404），
  // 而我们自己 new <video>，所以这里补一条自己的：按目标帧率重编码一份，缓存起来复用。
  // 取源直接用宿主自己的媒体 URL，不需要知道插件的 token→路径映射。
  router.register({
    kind: 'exact', path: '/cwpe/transcode', method: ['GET', 'POST'],
    handler: async (req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const media = String(u.searchParams.get('url') || '');
      const fps = Number(u.searchParams.get('fps') || 0);
      const maxw = Number(u.searchParams.get('maxw') || 0);
      if (!media || !(fps > 0)) { sendJson(res, { ok: false, error: 'bad-args' }, 400); return; }
      if (!/^\/wallpaper-engine\//.test(media)) { sendJson(res, { ok: false, error: 'bad-url' }, 400); return; }
      const abs = 'http://' + HOST + ':' + PORT + media;
      const lease = u.searchParams.get('lease') || '';
      if (req.method === 'POST' && lease && u.searchParams.has('release')) {
        transcode.release(abs, fps, maxw > 0 ? maxw : 0, lease);
        res.writeHead(204); res.end(); return;
      }
      const st = await transcode.ensure(abs, fps, maxw > 0 ? maxw : 0, lease);
      sendJson(res, Object.assign({ ok: true, media }, st));
    },
  });
  router.register({
    kind: 'prefix', path: '/cwpe/transcoded',
    handler: (req, res) => {
      const key = String(req.url || '').split('?')[0].split('/').filter(Boolean).pop() || '';
      const id = key.replace(/\.mp4$/, '');
      const file = transcode.fileFor(id);
      if (!file) { res.statusCode = 404; res.end('not-ready'); return; }
      const stat = statSync(file);
      const range = req.headers.range;
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      // 产物 URL 的 key 已含 ENCODE_VERSION，字节对该 URL 不可变；只给成功命中的
      // 200/206 媒体响应设有限缓存，404（not-ready）仍然不缓存。
      res.setHeader('Cache-Control', 'private, max-age=3600');
      const stream = (options) => {
        const fileStream = createReadStream(file, options);
        res.once('close', () => fileStream.destroy());
        fileStream.on('error', err => res.destroy(err));
        fileStream.pipe(res);
      };
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(String(range));
        const start = m && m[1] ? Number(m[1]) : 0;
        const end = m && m[2] ? Number(m[2]) : stat.size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        stream({ start, end });
        return;
      }
      res.setHeader('Content-Length', String(stat.size));
      stream();
    },
  });

  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/update',
    handler: async (req, res) => {
      try { sendJson(res, await checkUpdate()); }
      catch { sendJson(res, { error: 'update-unavailable' }, 502); }
    },
  });
  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/update/status',
    handler: (req, res) => sendJson(res, updateStatus()),
  });
  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/update/page',
    handler: (req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(updatePageHtml());
    },
  });
  router.register({
    kind: 'exact', method: 'POST', path: '/cwpe/update/prepare',
    handler: async (req, res) => {
      const out = await startUpdate(join(PORT_ROOT, '..'), { autoInstall: false });
      sendJson(res, out, out && out.ok ? 200 : (out && out.error === 'no-update' ? 409 : 502));
    },
  });
  router.register({
    kind: 'exact', method: 'POST', path: '/cwpe/update/install',
    handler: async (req, res) => {
      const out = await installUpdate(join(PORT_ROOT, '..'));
      sendJson(res, out, out && out.ok ? 200 : (out && out.error === 'no-update' ? 409 : 409));
    },
  });
  router.register({
    kind: 'exact', method: 'POST', path: '/cwpe/update/apply',
    handler: async (req, res) => {
      // 兼容 1.0.33 及更旧客户端：它们点「立即更新」后会轮询 status，直到服务换成新版本。
      const out = await startUpdate(join(PORT_ROOT, '..'), { autoInstall: true });
      sendJson(res, out, out && out.ok ? 200 : (out && out.error === 'no-update' ? 409 : 502));
    },
  });

  router.register({
    kind: 'exact', method: 'POST', path: '/cwpe/feedback',
    handler: async (req, res) => {
      const body = await readBody(req);
      const out = acceptFeedback(body && body.text);
      if (out.ok) sendJson(res, { ok: true });
      else sendJson(res, { ok: false, error: out.error }, out.status);
    },
  });

  // 创意工坊出网（Steam / GitHub）按需走系统代理；只圈 /wallpaper-engine/workshop/*
  // 请求及其派生任务，更新器与本地路由继续用原始 fetch（见 workshop-proxy.mjs）。
  const workshopProxy = installWorkshopProxyFetch();
  if (workshopProxy.installed) console.log(`[cwpe] workshop proxy enabled: ${workshopProxy.proxyUrl}`);

  // The plugin stack is imported lazily so the env above is already set.
  await loadPluginStack(ctx);
  console.log(`[cwpe] ${router.count()} routes registered`);

  const CLIENT_JS = clientFile(PORT_ROOT);
  router.register({
    kind: 'exact',
    path: '/wallpaper-engine/client.js',
    handler: (req, res) => {
      try {
        const body = readClient(CLIENT_JS);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(body);
      } catch (err) {
        res.statusCode = 500;
        res.end('client script missing');
      }
    },
  });

  // 注入器心跳：两边互相看护，任一进程被杀另一个负责拉起来。
  // 之前只用单个 watchdog 任务，它自己也可能被 0xC000013A 干掉。
  let injectorAliveAt = 0;
  router.register({
    kind: 'exact',
    path: '/wallpaper-engine/injector-alive',
    handler: (req, res) => {
      injectorAliveAt = Date.now();
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    },
  });
  const INJECTOR = join(PORT_ROOT, 'injector.mjs');
  setInterval(() => {
    // 进程刚起来的头 60 秒不判死，避免和任务自身启动抢跑
    if (!injectorAliveAt) { injectorAliveAt = Date.now(); return; }
    if (Date.now() - injectorAliveAt < 45000) return;
    injectorAliveAt = Date.now();
    console.log('[cwpe] injector heartbeat lost -> respawn');
    try {
      const child = spawn(process.execPath, [INJECTOR], {
        detached: true, stdio: 'ignore', windowsHide: true, cwd: PORT_ROOT,
      });
      child.unref();
    } catch (err) {
      console.error('[cwpe] respawn injector failed:', err && err.message);
    }
  }, 30000);

  const server = http.createServer((req, res) => {
    const t0 = Date.now();
    const origin = String(req.headers.origin || '-');
    if (process.env.DSH_WE_LOG_LEVEL === 'debug') {
      reqLog(`REQ ${req.method} ${req.url.split('?')[0]} origin=${origin}`);
    }
    // CORS for tauri.localhost and any other local UI origin.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, HEAD');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, If-Range, If-None-Match, If-Modified-Since, Accept, Accept-Encoding');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag, Last-Modified');
    res.on('finish', () => {
      if (process.env.DSH_WE_LOG_LEVEL === 'debug') {
        console.log(`[cwpe] ${req.method} ${req.url} -> ${res.statusCode} (${Date.now() - t0}ms)`);
      }
    });
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    const route = router.dispatch(req);
    if (!route) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: 'route-not-found' }));
      return;
    }
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      console.error('[cwpe] handler error:', err && (err.stack || err.message || err));
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: 'handler-failed' }));
      } else {
        try { res.destroy(); } catch { /* ignore */ }
      }
    };
    try {
      const pathname = String(req.url || '').split('?')[0];
      const out = pathname.startsWith('/wallpaper-engine/workshop/')
        ? runWorkshopProxyScoped(() => route.handler(req, res))
        : route.handler(req, res);
      if (out && typeof out.catch === 'function') out.catch(fail);
    } catch (err) {
      fail(err);
    }
  });

  server.on('error', (err) => {
    console.error('[cwpe] server error:', err && err.message);
    process.exit(1);
  });

  let autoPreview = null;
  server.listen(PORT, HOST, () => {
    console.log(`[cwpe] wallpaper host listening on http://${HOST}:${PORT}/wallpaper-engine`);
    // 像普通桌面应用一样在后台准备更新：只下载到临时目录，不安装；
    // 校验完成后客户端才显示下载图标，由用户点击安装。
    if (process.env.CWPE_DISABLE_AUTO_UPDATE !== '1') {
      setTimeout(() => { void autoPrepareUpdate(join(PORT_ROOT, '..')); }, 4000).unref();
    }
    if (process.env.CWPE_DISABLE_AUTO_PREVIEW !== '1') {
      autoPreview = startAutoPreview({
        base: `http://${HOST}:${PORT}`,
        cacheDir: process.env.DSH_WE_CACHE_DIR || CACHE_DIR,
      });
    }
  });

  const shutdown = () => {
    console.log('[cwpe] shutting down');
    try { autoPreview?.stop(); } catch { /* ignore */ }
    transcode.stopAll();
    try { ctx.teardown(); } catch (err) { console.error('[cwpe] teardown error:', err && err.message); }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[cwpe] boot failed:', err && (err.stack || err.message || err));
  process.exit(1);
});
