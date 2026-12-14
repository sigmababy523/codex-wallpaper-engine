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
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUpdate } from './updates.mjs';
const PORT_ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(PORT_ROOT, '..', 'data');
const CACHE_DIR = join(PORT_ROOT, '..', 'cache');
// ⚠️ 必须**无条件**覆盖 DSH_WE_DATA_DIR：用户机器上它是**全局用户环境变量**
// （实测 = E:\AI\DSH\.dsh-wallpaper-engine），子进程原样继承 —— 只写「没设才设」等于没隔离，
// 官方 Codex 与 DSH 桌面读同一份 config.json，任何一边换壁纸另一边跟着变。
const INHERITED_DATA_DIR = String(process.env.DSH_WE_DATA_DIR || '').trim();
process.env.DSH_WE_DATA_DIR = DATA_DIR;
if (!process.env.DSH_WE_CACHE_DIR) process.env.DSH_WE_CACHE_DIR = CACHE_DIR;
// 上传库仍与 DSH 共用：换壁纸要分开，但「库里有哪些壁纸」是同一批文件，不要因为隔离而double导入。
if (!process.env.DSH_WE_UPLOAD_DIR) {
  const sharedUploads = INHERITED_DATA_DIR ? join(INHERITED_DATA_DIR, 'uploads') : '';
  if (sharedUploads && existsSync(sharedUploads)) process.env.DSH_WE_UPLOAD_DIR = sharedUploads;
}
try {
  mkdirSync(DATA_DIR, { recursive: true });
  const target = join(DATA_DIR, 'config.json');
  if (!existsSync(target)) {
    // 一次性种子：优先继承当前共用的那份配置（保住用户此刻的壁纸），再退旧的 homedir 位置。
    const seeds = [INHERITED_DATA_DIR && join(INHERITED_DATA_DIR, 'config.json'), join(homedir(), '.dsh-wallpaper-engine', 'config.json')].filter(Boolean);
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
import { appendFileSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { applyConnectEnv, connect, pickFolder, preflight, writeConnect, readConnect } from './connect.mjs';
import { createReadStream } from 'node:fs';
import { statSync } from 'node:fs';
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

// ── webServer shim ────────────────────────────────────────────────────────────
function createRouter(log) {
  const routes = [];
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
      const dup = routes.some((r) => r.path === path && r.kind === kind);
      if (dup) {
        const err = new Error(`webserver: duplicate ${kind} route for path ${path}`);
        err.route = { path };
        err.path = path;
        throw err;
      }
      const route = { path, kind, methods, handler };
      routes.push(route);
      return () => {
        const i = routes.indexOf(route);
        if (i >= 0) routes.splice(i, 1);
      };
    },
    dispatch(req) {
      const method = (req.method || 'GET').toUpperCase();
      let pathname = '/';
      try {
        pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      } catch { /* keep '/' */ }
      let best = null;
      for (const r of routes) {
        if (r.methods && !r.methods.includes(method)) continue;
        if (r.kind === 'exact' ? pathname !== r.path : !(pathname === r.path || pathname.startsWith(r.path + '/'))) continue;
        if (!best || r.path.length > best.path.length) best = r;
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
      if (typeof fn === 'function') effects.push(fn);
      return () => {
        const i = effects.indexOf(fn);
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
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });

  router.register({
    kind: 'exact', path: '/cwpe/preflight', method: 'GET',
    handler: (req, res) => sendJson(res, preflight()),
  });
  router.register({
    kind: 'exact', path: '/cwpe/pick-folder', method: ['POST', 'GET'],
    handler: async (req, res) => {
      const picked = await pickFolder();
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
  router.register({
    kind: 'exact', path: '/cwpe/tutorial-done', method: 'POST',
    handler: async (req, res) => {
      writeConnect({ tutorialDone: true });
      sendJson(res, { ok: true, config: readConnect() });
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
      const st = await transcode.ensure(abs, fps, maxw > 0 ? maxw : 0);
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
      res.setHeader('Cache-Control', 'no-store');
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(String(range));
        const start = m && m[1] ? Number(m[1]) : 0;
        const end = m && m[2] ? Number(m[2]) : stat.size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        createReadStream(file, { start, end }).pipe(res);
        return;
      }
      res.setHeader('Content-Length', String(stat.size));
      createReadStream(file).pipe(res);
    },
  });

  router.register({
    kind: 'exact', method: 'GET', path: '/cwpe/update',
    handler: async (req, res) => {
      try { sendJson(res, await checkUpdate()); }
      catch { sendJson(res, { error: 'update-unavailable' }, 502); }
    },
  });

  // The plugin stack is imported lazily so the env above is already set.
  await loadPluginStack(ctx);
  console.log(`[cwpe] ${router.count()} routes registered`);

  // 客户端脚本按需下发：注入器只发一小段 fetch+eval，避免把 30 KB 源码塞进
  // CDP Runtime.evaluate（实测超长表达式会静默不执行）。
  const CLIENT_JS = join(PORT_ROOT, 'wallpaper-page.js');
  router.register({
    kind: 'exact',
    path: '/wallpaper-engine/client.js',
    handler: (req, res) => {
      try {
        const body = readFileSync(CLIENT_JS);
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
    reqLog(`REQ ${req.method} ${req.url} origin=${origin} ua=${String(req.headers['user-agent'] || '-').slice(0, 40)}`);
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
      const out = route.handler(req, res);
      if (out && typeof out.catch === 'function') out.catch(fail);
    } catch (err) {
      fail(err);
    }
  });

  server.on('error', (err) => {
    console.error('[cwpe] server error:', err && err.message);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[cwpe] wallpaper host listening on http://${HOST}:${PORT}/wallpaper-engine`);
  });

  const shutdown = () => {
    console.log('[cwpe] shutting down');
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
