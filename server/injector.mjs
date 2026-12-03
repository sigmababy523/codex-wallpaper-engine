/**
 * injector.mjs — 把壁纸客户端注入 Codex 页面（不依赖 Codex++ 扩展系统）。
 *
 * 为什么不用 Codex++ 的拓展机制：实测该版本对 user_scripts 下的脚本一律停在
 * not_loaded（连它自带市场装的三件套也一样），而页面 CSP 是
 *   default-src 'none'; img-src 'self' app: blob: data: https:; frame-src 'self' blob: …
 * —— fetch / video / iframe 到 127.0.0.1 全被拦。
 *
 * 本进程做的两件事：
 *   1. 对 app:// 页面打开 CSP bypass（必须在文档加载前生效，所以对新页面直接用
 *      addScriptToEvaluateOnNewDocument 注入，对已加载页面补一次 reload）；
 *   2. 用同一份 addScriptToEvaluateOnNewDocument 注入 wallpaper-page.js，
 *      此后每次导航都会自动带上，不需要再连。
 *
 * 只动 app:// 页面，不碰别的 target。
 */
import { appendFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// 注入的不是源码本身，而是一小段「去 pull 源码再执行」的加载器：
// 30 KB 的源码直接塞进 Runtime.evaluate 时，实测会静默不执行（页面还是旧脚本）。
const APP_BASE = 'http://127.0.0.1:' + (process.env.CODEXP_WE_PORT || 9327);
const PAGE_SCRIPT = `(async () => {
  try {
    const res = await fetch(${JSON.stringify(APP_BASE + '/wallpaper-engine/client.js')} + '?_=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return 'HTTP ' + res.status;
    const src = await res.text();
    window.__CWPE_ACTIVE__ = false;
    window.__CWPE_BOOTED__ = false;
    for (const sel of ['#cwpe-layer', '#cwpe-style', '.cwpe-fab', '.cwpe-panel']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    (0, eval)(src);
    return 'ok ' + src.length;
  } catch (e) {
    return 'ERR ' + (e && e.message);
  }
})()`;
const LOG = join(HERE, '..', 'injector.log');

const log = (m) => {
  const line = `${new Date().toISOString()} ${m}`;
  try { appendFileSync(LOG, line + '\n'); } catch { /* ignore */ }
  console.log(line);
};

// 端口固定 9229：Codex++ 和 launch-codex.mjs 都用这个，不需要再读 Codex++ 写在
// ~/.codex-session-delete/latest-status.json 里的历史记录（那个文件在新机器上根本不存在）。
function debugPort() {
  const env = Number(process.env.CODEXP_CDP_PORT);
  return Number.isInteger(env) && env > 0 ? env : 9229;
}

const isCodexPage = (u) => typeof u === 'string' && u.startsWith('app://');

class Session {
  constructor(ws, sessionId) {
    this.ws = ws;
    this.sessionId = sessionId;
    this.id = 0;
    this.waiters = new Map();
  }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.waiters.set(id, { resolve, reject });
      try {
        this.ws.send(JSON.stringify({ id, method, params, sessionId: this.sessionId }));
      } catch (err) { this.waiters.delete(id); reject(err); return; }
      setTimeout(() => {
        if (this.waiters.has(id)) { this.waiters.delete(id); reject(new Error('timeout ' + method)); }
      }, timeoutMs);
    });
  }
  settle(msg) {
    if (!msg.id || !this.waiters.has(msg.id)) return;
    const { resolve, reject } = this.waiters.get(msg.id);
    this.waiters.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
}

let ws = null;
let rootId = 0;
const rootWaiters = new Map();
const sessions = new Map();     // sessionId -> Session
const scriptIds = new Map();    // sessionId -> script identifier
let lastReloadAt = 0; // 上次主动重载的时间戳（60 秒节流）
let lastInjectedAt = 0; // 上次成功执行加载器的时间戳

function rootSend(method, params = {}) {
  const id = ++rootId;
  return new Promise((resolve, reject) => {
    rootWaiters.set(id, { resolve, reject });
    try { ws.send(JSON.stringify({ id, method, params })); } catch (err) { rootWaiters.delete(id); reject(err); return; }
    setTimeout(() => { if (rootWaiters.has(id)) { rootWaiters.delete(id); reject(new Error('timeout ' + method)); } }, 15000);
  });
}

async function preparePage(session, url, { paused = false } = {}) {
  // 关键约束（实测）：Codex 26.10 的 app:// 文档一旦被 Page.reload，就会退化成
  // 「骨架在、文本空白」，所以注入路径里不能再有重载这个动作。
  // 无重载注入要求 bypass 在文档执行脚本之前就位 —— 这就是 autoAttach 用
  // waitForDebuggerOnStart:true 的原因：页面在创建时被暂停，bypass + 新文档脚本
  // 装好之后再放行。
  let bypassed = false;
  for (let attempt = 0; attempt < 3 && !bypassed; attempt++) {
    try {
      await session.send('Page.setBypassCSP', { enabled: true }, 4000);
      bypassed = true;
    } catch (err) {
      if (attempt === 2) log(`bypass failed ${String(url).slice(0, 40)}: ${err.message}`);
      else await new Promise((r) => setTimeout(r, 300));
    }
  }
  try {
    if (!scriptIds.has(session.sessionId)) {
      const r = await session.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_SCRIPT }, 6000);
      scriptIds.set(session.sessionId, r && r.identifier);
    }
  } catch (err) {
    log(`inject script failed: ${err.message}`);
  }

  if (paused) {
    // 放行渲染进程；后续文档由上面注册的新文档脚本自动带客户端。
    await session.send('Runtime.runIfWaitingForDebugger', {}, 5000)
      .catch((err) => log(`runIfWaitingForDebugger failed: ${err.message}`));
    await waitReady(session);
  }

  const already = await session.send('Runtime.evaluate', {
    // 只看 __CWPE_BOOTED__：一键原生模式下页面里没有 #cwpe-layer，不能因此判定「没客户端」
    // 否则注入器会每隔一会儿重注入一次，把原生模式冲掉。
    expression: '!!window.__CWPE_BOOTED__',
    returnByValue: true,
  }, 4000).catch(() => null);
  if (already && already.result && already.result.value === true) {
    log('客户端已在 -> 不重复注入');
    log(`prepared ${String(url).slice(0, 40)} bypass=${bypassed} paused=${paused} session=${session.sessionId.slice(0, 8)}`);
    return;
  }

  // 冷页面判定：文档还没就绪，或 #root 里还没有文本 —— 这种状态下 reload 不会丢状态。
  const cold = await session.send('Runtime.evaluate', {
    expression: `(document.readyState !== 'complete') || ((document.getElementById('root')?.innerText || '').trim().length < 20)`,
    returnByValue: true,
  }, 4000).catch(() => null);
  const isCold = !!(cold && cold.result && cold.result.value);

  // 暂停起步（waitForDebuggerOnStart）时先直接试一次：bypass 若在文档创建之前生效，
  // 这一次就能成，完全不用动页面。失败再退回「bypass + 重载一次」。
  if (paused) {
    const ok = await evalIntoSession(session, 'paused-start');
    if (ok) {
      log(`prepared ${String(url).slice(0, 40)} bypass=${bypassed} paused=true cold=${isCold} session=${session.sessionId.slice(0, 8)}`);
      return;
    }
  }

  if (bypassed && (isCold || Date.now() - lastReloadAt > 60000)) {
    lastReloadAt = Date.now();
    log(`页面无客户端 -> bypass + 重载一次（cold=${isCold}）`);
    await session.send('Page.reload', { ignoreCache: false }, 8000).catch(() => {});
    await reloadSameSession(session);
  } else {
    await evalIntoSession(session, paused ? 'paused-start' : 'page complete');
  }
  log(`prepared ${String(url).slice(0, 40)} bypass=${bypassed} paused=${paused} cold=${isCold} session=${session.sessionId.slice(0, 8)}`);
}

/** 等当前文档就绪（不重载）。 */
async function waitReady(session) {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const r = await session.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000).catch(() => null);
    if (r && r.result && r.result.value === 'complete') return true;
  }
  return false;
}

/**
 * 在当前文档里执行加载器（默认路径）。
 * bypass 顺手开一下：对已加载文档无效，但不会造成任何副作用。
 * 加载器返回 "ERR ...CSP..." 时，只有 CWPE_INJECTOR_RELOAD=1 才退回「重载一次」。
 */
async function evalIntoSession(session, tag) {
  await session.send('Page.setBypassCSP', { enabled: true }, 3000).catch(() => {});
  let out = '';
  try {
    const r = await session.send('Runtime.evaluate', {
      expression: PAGE_SCRIPT, awaitPromise: true, userGesture: true, returnByValue: true,
    }, 25000);
    out = String((r && r.result && r.result.value) ?? '');
  } catch (err) {
    out = 'ERR ' + err.message;
  }
  log(`${tag} loader -> ${out.slice(0, 60)}`);
  if (out.startsWith('ok')) { lastInjectedAt = Date.now(); return true; }
  if (process.env.CWPE_INJECTOR_RELOAD === '1' && Date.now() - lastReloadAt > 60000) {
    lastReloadAt = Date.now();
    log('loader 未成功 -> 按 CWPE_INJECTOR_RELOAD=1 重载一次');
    await session.send('Page.reload', { ignoreCache: false }, 6000).catch(() => {});
    await reloadSameSession(session);
    return true;
  }
  return false;
}

/** reload 后在原 session 上等文档就绪，再执行加载器。 */
async function reloadSameSession(session) {
  let ready = '';
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const r = await session.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000);
      ready = r && r.result && r.result.value;
    } catch { ready = ''; }
    if (ready === 'complete') break;
  }
  log(`post-reload readyState=${ready || 'unknown'}`);
  await session.send('Page.setBypassCSP', { enabled: true }, 5000).catch(() => {});
  try {
    const r = await session.send('Runtime.evaluate', {
      expression: PAGE_SCRIPT, awaitPromise: true, userGesture: true, returnByValue: true,
    }, 25000);
    log(`post-reload loader -> ${String(r && r.result && r.result.value).slice(0, 60)}`);
  } catch (err) {
    log(`post-reload loader failed: ${err.message}`);
  }
}


async function connect() {
  const port = debugPort();
  let ver;
  try {
    // 端口探测要快：Codex 的 CDP 端点先起来、页面 target 几百毫秒后才创建，
    // 只有抢在 target 创建之前 setAutoAttach(waitForDebuggerOnStart) 才能做到
    // 「不重载注入」。慢一步就只剩冷页面 reload 这一条退路。
    ver = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(700) })).json();
  }
  catch { return false; }

  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws open failed')); });

  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && rootWaiters.has(m.id)) {
      const { resolve, reject } = rootWaiters.get(m.id);
      rootWaiters.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      return;
    }
    if (m.sessionId && sessions.has(m.sessionId)) sessions.get(m.sessionId).settle(m);

    if (m.method === 'Target.attachedToTarget') {
      const { sessionId, targetInfo, waitingForDebugger } = m.params;
      const session = new Session(ws, sessionId);
      sessions.set(sessionId, session);
      if (targetInfo.type === 'page' && isCodexPage(targetInfo.url)) {
        // 页面按 waitForDebuggerOnStart 暂停着交给我们：bypass + 新文档脚本装好
        // 之后在 preparePage 里放行。整条路径没有 Page.reload。
        await preparePage(session, targetInfo.url, { paused: !!waitingForDebugger || true });
      } else {
        // 别的 target（sandbox webview 等）也要放行，否则会一直卡在暂停。
        await session.send('Runtime.runIfWaitingForDebugger', {}, 5000)
          .catch(() => {});
      }
    }
    if (m.method === 'Target.detachedFromTarget') {
      sessions.delete(m.params.sessionId);
      scriptIds.delete(m.params.sessionId);
    }
  };
  ws.onclose = () => { ws = null; sessions.clear(); scriptIds.clear(); lastReloadAt = 0; log('cdp closed; reconnect later'); };
  ws.onerror = () => { /* close handler takes over */ };

  await rootSend('Target.setDiscoverTargets', { discover: true });
  await rootSend('Target.setAutoAttach', {
    autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }],
  });

  // 已经开着的页面：不重载，只补 bypass + 直接 eval 加载器。
  // 这一路只在「注入器比 Codex 晚启动」时才会走到；bypass 对已加载文档无效，
  // 所以这里的结果通常是 ERR CSP —— 记一条日志，等下一次自然导航（点开对话、
  // Codex++ 重启）时由新文档脚本接管。
  const { targetInfos } = await rootSend('Target.getTargets');
  for (const ti of targetInfos) {
    if (ti.type !== 'page' || !isCodexPage(ti.url)) continue;
    try {
      const { sessionId } = await rootSend('Target.attachToTarget', { targetId: ti.targetId, flatten: true });
      const session = new Session(ws, sessionId);
      sessions.set(sessionId, session);
      await preparePage(session, ti.url, { paused: false });
    } catch (err) {
      log(`attach existing failed: ${err.message}`);
    }
  }
  log(`connected on ${port} (${ver.Browser})`);
  return true;
}

// 兼看护宿主：宿主是以 0xC000013A 被系统结束的常客，任务计划不会自己复活它。
// 原来用一个每分鐘跑一次的 PowerShell 任务做这件事，代价是屏幕上不停闪 pwsh 窗口，
// 用户打游戏时被弹窗打断——所以并入这个常驻进程（无窗口，stdio 全忽略）。
const STANDALONE = join(HERE, 'standalone.mjs');
let hostDownSince = 0;
setInterval(async () => {
  let healthy = false;
  try {
    const res = await fetch(`http://127.0.0.1:${process.env.CODEXP_WE_PORT || 9327}/wallpaper-engine/inventory`, { cache: 'no-store' });
    healthy = res.ok;
  } catch { healthy = false; }
  if (healthy) { hostDownSince = 0; return; }
  if (!hostDownSince) hostDownSince = Date.now();
  // 至少等 10 秒再动手，避免和任务自己的启动/重启抢端口
  if (Date.now() - hostDownSince < 10000) return;
  log('host down -> spawning standalone.mjs');
  try {
    const child = spawn(process.execPath, [STANDALONE], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: HERE,
    });
    child.unref();
  } catch (err) {
    log(`spawn host failed: ${err.message}`);
  }
}, 15000);

// ── 独立连接的自检与修复 ───────────────────────────────────────────────────
// autoAttach 拿到的 session 经常被 Codex++ 抢占，Page.setBypassCSP 直接 timeout。
// 所以另开一条裸连接到 page target，自己做「探测 → bypass → reload → 注入」，
// 不依赖 attach 时机。
function withWs(wsUrl, fn) {
  return new Promise((resolve) => {
    const sock = new WebSocket(wsUrl);
    let n = 0;
    const waiters = new Map();
    let done = false;
    const finish = (v) => { if (done) return; done = true; try { sock.close(); } catch {} resolve(v); };
    sock.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id || !waiters.has(m.id)) return;
      const { resolve: res, reject } = waiters.get(m.id);
      waiters.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : res(m.result);
    };
    const send = (method, params = {}, timeoutMs = 8000) => new Promise((res, rej) => {
      const id = ++n;
      waiters.set(id, { resolve: res, reject: rej });
      try { sock.send(JSON.stringify({ id, method, params })); } catch (e) { waiters.delete(id); rej(e); return; }
      setTimeout(() => { if (waiters.has(id)) { waiters.delete(id); rej(new Error('timeout ' + method)); } }, timeoutMs);
    });
    sock.onopen = async () => {
      try { resolve(await fn(send)); } catch (e) { resolve({ error: e.message }); }
      finally { finish(); }
    };
    sock.onerror = () => finish({ error: 'ws' });
    setTimeout(() => finish({ error: 'ws-timeout' }), 40000);
  });
}

async function findCodexPage() {
  try {
    const list = await (await fetch(`http://127.0.0.1:${debugPort()}/json/list`)).json();
    return list.find((t) => t.type === 'page' && isCodexPage(t.url));
  } catch { return null; }
}

/** 探测 + 必要时重装。返回 true 表示页面已有客户端。 */
async function probeAndRepair() {
  const page = await findCodexPage();
  if (!page) return false;
  const probe = await withWs(page.webSocketDebuggerUrl, async (send) => {
    const r = await send('Runtime.evaluate', { expression: '!!window.__CWPE_BOOTED__', returnByValue: true }, 6000);
    return !!(r && r.result && r.result.value);
  });
  if (probe === true) return true;
  log(`probe: 页面无客户端（${JSON.stringify(probe).slice(0, 40)}）-> 就地注入`);
  const fresh = await findCodexPage();
  if (!fresh) return false;
  const out = await withWs(fresh.webSocketDebuggerUrl, async (send) => {
    await send('Page.enable', {}, 5000).catch(() => {});
    await send('Page.setBypassCSP', { enabled: true }, 5000).catch((e) => log(`reinstall bypass: ${e.message}`));
    const r = await send('Runtime.evaluate', { expression: PAGE_SCRIPT, awaitPromise: true, returnByValue: true, userGesture: true }, 25000);
    const val = r && r.result && r.result.value;
    // 已经加载的文档拿不到 bypass —— 只能重载一次。60 秒节流，避免把页面刷成幻灯片。
    if (val && String(val).startsWith('ok')) return val;
    if (Date.now() - lastReloadAt < 60000) return val;
    lastReloadAt = Date.now();
    log('reinstall: 就地注入被拦 -> bypass + 重载一次');
    await send('Page.reload', { ignoreCache: false }, 8000).catch(() => {});
    for (let i = 0; i < 20; i++) {
      await new Promise((r2) => setTimeout(r2, 1000));
      const st = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000).catch(() => null);
      if (st && st.result && st.result.value === 'complete') break;
    }
    await send('Page.setBypassCSP', { enabled: true }, 5000).catch(() => {});
    const r2 = await send('Runtime.evaluate', { expression: PAGE_SCRIPT, awaitPromise: true, returnByValue: true, userGesture: true }, 25000);
    return r2 && r2.result && r2.result.value;
  });
  log(`reinstall -> ${JSON.stringify(out).slice(0, 60)}`);
  return out && String(out).startsWith('ok');
}

setInterval(() => { probeAndRepair().catch(() => {}); }, 15000);

// 向宿主报活：宿主在 45 秒收不到心跳时就重新拉起本进程（双向看护）。
setInterval(() => {
  fetch(`http://127.0.0.1:${process.env.CODEXP_WE_PORT || 9327}/wallpaper-engine/injector-alive`, {
    method: 'POST', cache: 'no-store',
  }).catch(() => {});
}, 10000);

let backoff = 100;
for (;;) {
  try {
    if (!ws) {
      const ok = await connect();
      if (!ok) { await new Promise((r) => setTimeout(r, backoff)); continue; }
      backoff = 100;
    }
    await new Promise((r) => setTimeout(r, 2000));
  } catch (err) {
    log(`loop error: ${err.message}`);
    try { ws && ws.close(); } catch { /* ignore */ }
    ws = null;
    await new Promise((r) => setTimeout(r, backoff));
    backoff = Math.min(backoff * 2, 1000);
  }
}
