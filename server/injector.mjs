/**
 * injector.mjs — 把壁纸客户端注入 Codex 页面（不依赖 Codex++ 扩展系统）。
 *
 * 为什么不用 Codex++ 的拓展机制：实测该版本对 user_scripts 下的脚本一律停在
 * not_loaded（连它自带市场装的三件套也一样），而页面 CSP 是
 *   default-src 'none'; img-src 'self' app: blob: data: https:; frame-src 'self' blob: …
 * —— fetch / video / iframe 到 127.0.0.1 全被拦。
 *
 * 本进程做三件事：
 *   1. 在 app:// 页面的文档创建之前打开 CSP bypass。autoAttach 用
 *      waitForDebuggerOnStart:true，页面一创建就暂停在文档起点，bypass 与新文档脚本
 *      装好之后再放行 —— 这条路径完全不碰 Page.reload；
 *   2. 把 wallpaper-page.js 的源码整段当表达式注入（新文档走
 *      addScriptToEvaluateOnNewDocument，已加载页面走 Runtime.evaluate）。
 *      源码由本进程从磁盘读，不走页面网络、也不用页面里的 eval；
 *   3. 每轮探测一次页面状态：客户端不在就补；页面被 CSP 挡住就修 —— 文档还年轻
 *      （Codex 刚启动，没有 turn 在跑）自己 bypass + 重载，老文档挂一枚胶囊等用户点。
 *
 * 为什么不再用「页面里 fetch client.js 再 eval」：页面 CSP 是 default-src 'none'，
 * fetch 到 127.0.0.1:9327 直接被拦；而 CSP bypass 只对 bypass 之后创建的文档生效。
 * 注入器一旦比页面晚到（Codex 自己重新拉起、端口晚开、别的扩展先占了 CDP），
 * 旧加载器就永久失败 —— 页面里连按钮都不会出现，日志只剩 ERR Failed to fetch。
 *
 * 修法的唯一可靠形态（实测）：先 Page.setBypassCSP，再 Page.reload。顺序反了只是白
 * 重载一次 —— bypass 对已加载文档无效，但对之后创建的文档有效。胶囊点击走 CDP
 * binding（Runtime.addBinding，不受页面 CSP 约束）把请求交给本进程，由本进程执行
 * 这个动作，所以「点一下」是 100% 成，而不是像裸 location.reload 那样碰运气。
 */
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildPayload, buildLegacyLoader } from './inject-payload.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT_FILE = join(HERE, 'wallpaper-page.js');
const LOG = join(HERE, '..', 'injector.log');
const APP_BASE = 'http://127.0.0.1:' + (process.env.CODEXP_WE_PORT || 9327);
// 页面还空着时允许自动重载（默认关：重载会让 app-server 把这个 thread 判成无订阅者）。
const SAFE_RELOAD = process.env.CWPE_INJECTOR_SAFE_RELOAD === '1';
// 文档「年轻」的阈值：Codex 刚启动、页面刚建好，这时重载不会打断任何 turn，
// 所以注入器可以自己修（bypass + 重载）。超过这个年龄的文档一律不动手。
const COLD_DOC_MS = 20000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (u) => String(u || '').slice(0, 40);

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

// ── 注入载荷 ─────────────────────────────────────────────────────────────────
// 源码跟着文件走：改了 wallpaper-page.js 就自动换代，不用重启注入器。
let payloadCache = { key: 'init', code: '', mode: 'legacy', size: 0 };

function clientPayload() {
  let st = null;
  try { st = statSync(CLIENT_FILE); } catch { st = null; }
  if (!st) {
    if (payloadCache.key !== 'missing') {
      payloadCache = { key: 'missing', code: buildLegacyLoader(APP_BASE), mode: 'legacy', size: 0 };
      log('读不到 wallpaper-page.js -> 退回页面内 fetch 加载器');
    }
    return payloadCache;
  }
  const key = `${st.size}:${Math.round(st.mtimeMs)}`;
  if (payloadCache.key === key) return payloadCache;
  try {
    const src = readFileSync(CLIENT_FILE, 'utf8');
    const code = buildPayload(src, { assetKey: key });
    // 语法自检：新文档脚本一旦带语法错，这条注入会整个静默失效，必须在用之前拦住。
    new vm.Script(code);
    payloadCache = { key, code, mode: 'inline', size: src.length };
    log(`客户端源码就绪：inline ${src.length}B`);
  } catch (err) {
    payloadCache = { key, code: buildLegacyLoader(APP_BASE), mode: 'legacy', size: 0 };
    log(`客户端源码不可用（${err.message}）-> 退回页面内 fetch 加载器`);
  }
  return payloadCache;
}

// ── CDP ─────────────────────────────────────────────────────────────────────
// id 必须全连接唯一：flatten 模式下 session 命令和根命令共用同一条 ws，
// 各自从 0 开始数就会撞车，报 `Duplicate \`id\` in protocol request`（实测）。
let cdpSeq = 0;
class Session {
  constructor(ws, sessionId) {
    this.ws = ws;
    this.sessionId = sessionId;
    this.waiters = new Map();
  }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++cdpSeq;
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
const rootWaiters = new Map();
const sessions = new Map();     // sessionId -> Session
const scriptIds = new Map();    // sessionId -> { id, key }
// targetId -> sessionId：同一个 target 只挂一次。autoAttach 和 getTargets 会各挂一次，
// 后挂的那条 session 发命令一律 timeout（实测报 `Duplicate id`/timeout addBinding），
// 只会把日志刷脏。
const targetSessions = new Map();
let lastReloadAt = 0;           // 上次主动重载的时间戳（8 秒节流）
let lastRepairAt = 0;           // 上次「bypass + 重载」的时间戳（判断新文档有没有吃上 bypass）
let lastRepairFailed = 0;       // 上次「重载了但照样被拦」的时间戳（进冷却，别再转圈）
const REPAIR_COOLDOWN_MS = 300000;
const PROCESS_STARTED_AT = Date.now();
let mainSession = null;         // Codex 页面的那条 session（注册 binding 只能走它）
let lastInjectedAt = 0;         // 上次成功执行注入的时间戳
let injectFailStreak = 0;       // 连续失败次数：多了就退避，别每轮都去打扰页面
let hostOk = false;             // 宿主是否可达（判断「页面 fetch 失败」是不是 CSP 的锅）
let lastBlockedNote = '';       // 「时机错过」的日志去重

// 页面状态一次问清：注入器所有决策都基于它，避免多次 evaluate 之间状态漂移。
const STATE_EXPR = `JSON.stringify({
  booted: !!window.__CWPE_BOOTED__,
  bridge: typeof window.__cwpeHost,
  key: window.__CWPE_ASSET_KEY__ || '',
  blocked: window.__CWPE_CSP_BLOCKED__ === true,
  chip: !!document.querySelector('.cwpe-csp-chip'),
  error: window.__CWPE_INJECT_ERROR__ || '',
  ready: document.readyState,
  ageMs: Math.max(0, Math.round(Date.now() - (performance.timeOrigin || Date.now()))),
  docBornAt: Math.round(performance.timeOrigin || Date.now()),
  cold: (document.readyState !== 'complete') || ((document.getElementById('root')?.innerText || '').trim().length < 20),
  title: document.title || ''
})`;

const FETCH_PROBE_EXPR = `(async () => {
  try {
    const r = await fetch(${JSON.stringify(APP_BASE + '/wallpaper-engine/inventory')} + '?_=' + Date.now(), { cache: 'no-store' });
    return r.ok ? 'ok' : 'http ' + r.status;
  } catch (e) { return 'blocked'; }
})()`;

function rootSend(method, params = {}, timeoutMs = 15000) {
  const id = ++cdpSeq;
  return new Promise((resolve, reject) => {
    rootWaiters.set(id, { resolve, reject });
    try { ws.send(JSON.stringify({ id, method, params })); } catch (err) { rootWaiters.delete(id); reject(err); return; }
    setTimeout(() => { if (rootWaiters.has(id)) { rootWaiters.delete(id); reject(new Error('timeout ' + method)); } }, timeoutMs);
  });
}

const evalText = (send, expression, timeoutMs = 8000, awaitPromise = false) =>
  send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, timeoutMs)
    .then((r) => {
      if (r && r.exceptionDetails) {
        const ex = r.exceptionDetails;
        return 'EXC ' + String((ex.exception && (ex.exception.description || ex.exception.value)) || ex.text || '');
      }
      return r && r.result ? r.result.value : undefined;
    })
    .catch((e) => 'ERR ' + e.message);

async function evalState(session) {
  const raw = await evalText((m, p, t) => session.send(m, p, t), STATE_EXPR, 5000);
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/**
 * 页面 -> 注入器的回传通道（CDP binding，不受页面 CSP 约束）。
 *
 * 为什么需要它：页面 CSP 的 connect-src 不含 127.0.0.1:9327，页面里的 fetch 会被拦；
 * 而胶囊按钮要「先开 bypass 再重载」，这个动作只有注入器能做。binding 是现成的双向
 * 缺口 —— 实测 addBinding 后当前上下文立刻出现 window[name]，调用即送达。
 */
const BRIDGE = '__cwpeHost';

function installBridge(session) {
  // 必须在文档创建之前注册，新文档里才有这个函数；对已加载文档也同样立刻生效。
  return session.send('Runtime.addBinding', { name: BRIDGE }, 4000).catch((err) => {
    log(`binding 注册失败：${err.message}`);
  });
}

/**
 * 唯一的 100% 修法：先对这个 target 开 CSP bypass，再重载。
 *
 * 依据（实测）：setBypassCSP 对已加载文档无效 —— before/after 都还是
 *「Failed to fetch (127.0.0.1:9327)」；但它对**之后创建的文档**有效，重载后的新文档
 * blocked=false、fetch ok 200、壁纸立刻出来。顺序反了就只是白重载一次。
 */
async function repairReload(session, why, { docBornAt = 0, force = false } = {}) {
  if (Date.now() - lastReloadAt < 8000) return false;
  // 防转圈：如果当前文档是在上一次「bypass + 重载」之后才建的，说明 bypass 压根没罩住
  // 它，再重载一次只会再造一个同样的文档 —— 20:52 那次的 9.5 秒一循环就是这么转起来的
  // （每次重载都产出「刚建的文档」，而「刚建」正是触发自动重载的条件）。
  if (docBornAt && lastRepairAt && docBornAt > lastRepairAt && !force) {
    if (Date.now() - lastRepairFailed > REPAIR_COOLDOWN_MS) {
      lastRepairFailed = Date.now();
      log(`上次重载后的新文档仍被 CSP 拦住（age=${Math.round((Date.now() - docBornAt) / 1000)}s）：停止自动重载 5 分钟，只留胶囊`);
    }
    return false;
  }
  lastReloadAt = Date.now();
  lastRepairAt = Date.now();
  let bypassed = false;
  try {
    await session.send('Page.setBypassCSP', { enabled: true }, 4000);
    bypassed = true;
  } catch (err) {
    log(`修复前开 bypass 失败（照试重载）：${err.message}`);
  }
  try {
    await session.send('Page.reload', { ignoreCache: false }, 8000);
  } catch (err) {
    log(`修复重载失败：${err.message}`);
    return false;
  }
  log(`已重载修复（${why}，bypass=${bypassed}）`);
  // 重载是否真的解决了问题，只认页面里的 fetch 结果 —— 不认我们自己那个 bypass 变量。
  await sleep(3500);
  const net = String(await evalText((m, p, t) => session.send(m, p, t), FETCH_PROBE_EXPR, 8000, true)).slice(0, 40);
  if (net === 'ok') {
    lastRepairFailed = 0;
    log('修复结果：页面已能连到宿主（CSP 不再拦）');
  } else {
    lastRepairFailed = Date.now();
    log(`修复结果：页面 fetch 仍是 ${net} —— bypass 对这个文档无效，进入 5 分钟冷却`);
  }
  return net === 'ok';
}

async function isBooted(session) {
  const r = await session.send('Runtime.evaluate', {
    // 只看 __CWPE_BOOTED__：一键原生模式下页面里没有 #cwpe-layer，不能因此判定「没客户端」
    // 否则注入器会每隔一会儿重注入一次，把原生模式冲掉。
    expression: '!!window.__CWPE_BOOTED__', returnByValue: true,
  }, 4000).catch(() => null);
  return !!(r && r.result && r.result.value === true);
}

async function waitBooted(session, ms) {
  const until = Date.now() + ms;
  for (;;) {
    if (await isBooted(session)) return true;
    if (Date.now() > until) return false;
    await sleep(250);
  }
}

/** 等当前文档就绪（不重载）。 */
async function waitReady(session) {
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    const r = await session.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000).catch(() => null);
    if (r && r.result && r.result.value === 'complete') return true;
  }
  return false;
}

/** 新文档脚本：换了源码就换一份，旧的先摘掉，避免同一文档跑两遍。 */
async function ensureDocumentScript(session) {
  const p = clientPayload();
  const cur = scriptIds.get(session.sessionId);
  if (cur && cur.key === p.key) return true;
  if (cur && cur.id) {
    await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: cur.id }, 4000).catch(() => {});
    scriptIds.delete(session.sessionId);
  }
  try {
    const r = await session.send('Page.addScriptToEvaluateOnNewDocument', { source: p.code }, 8000);
    scriptIds.set(session.sessionId, { id: r && r.identifier, key: p.key });
    return true;
  } catch (err) {
    log(`注册新文档脚本失败：${err.message}`);
    return false;
  }
}

/** 在当前文档里执行注入载荷。 */
async function evalPayload(session, tag) {
  const p = clientPayload();
  const legacy = p.mode === 'legacy';
  const out = await evalText(
    (m, params, t) => session.send(m, params, t),
    p.code,
    legacy ? 25000 : 12000,
    legacy,
  );
  const text = String(out ?? '');
  if (text.startsWith('EXC ') || text.startsWith('ERR ')) {
    log(`${tag} 失败：${text.slice(0, 160)}`);
    return false;
  }
  lastInjectedAt = Date.now();
  log(`${tag} -> ${p.mode}${text ? ' ' + text.slice(0, 40) : ''}`);
  return true;
}

async function preparePage(session, url, { paused = false } = {}) {
  mainSession = session;    // 探测循环里要补 binding 时用它（页面级的第二条连接注册不了）
  // 关键约束（实测）：Codex 26.10 的 app:// 文档一旦被 Page.reload，就会退化成
  // 「骨架在、文本空白」，所以正常路径里不能有重载这个动作。
  // 无重载注入要求 bypass 在文档执行脚本之前就位 —— 这就是 autoAttach 用
  // waitForDebuggerOnStart:true 的原因：页面在创建时被暂停，bypass + 新文档脚本
  // 装好之后再放行。
  // bypass 之前先把回传通道注册上：页面里那枚胶囊要靠它叫注入器来修。
  await installBridge(session);
  // 每次文档加载完再注册一次：实测 binding 不跨导航存活（重载后 window.__cwpeHost
  // 变 undefined），不补的话胶囊下一次点击就退化成裸 location.reload。
  session.send('Page.enable', {}, 4000)
    .then(() => session.send('Page.setLifecycleEventsEnabled', { enabled: true }, 4000))
    .catch(() => {});

  let bypassed = false;
  for (let attempt = 0; attempt < 3 && !bypassed; attempt++) {
    try {
      await session.send('Page.setBypassCSP', { enabled: true }, 4000);
      bypassed = true;
    } catch (err) {
      if (attempt === 2) log(`CSP bypass 失败 ${short(url)}：${err.message}`);
      else await sleep(300);
    }
  }

  if (paused) {
    // 文档起点：注册好新文档脚本就够了，脚本会在文档执行时自己跑起来，
    // 不需要再从外面 evaluate 一次（那条路会把同一个载荷跑两遍）。
    await ensureDocumentScript(session);
    await session.send('Runtime.runIfWaitingForDebugger', {}, 5000)
      .catch((err) => log(`放行渲染进程失败：${err.message}`));
    await waitReady(session);
    if (await waitBooted(session, 6000)) {
      log(`document start 注入成功（bypass=${bypassed}）`);
      return;
    }
    // 新文档脚本没生效（极罕见：注册晚了）：补一次就地注入。
    await evalPayload(session, 'document start 兜底');
    log(`prepared ${short(url)} bypass=${bypassed} paused=true booted=${await isBooted(session)}`);
    return;
  }

  // 已加载页面：先确认这条 session 真的能用。Codex++ 会抢同一个 target，target 正在
  // 导航时命令一律 timeout —— 不确认就直接动手，失败方式是一串 timeout，事后分不清
  // 是 session 坏了还是页面坏了（19:03 那次日志就是这么脏的）。
  const st = await evalState(session);
  if (!st) { log(`session 不可用，跳过 ${short(url)}`); return; }

  await ensureDocumentScript(session);
  if (st.booted && !st.blocked) {
    log(`客户端已在（${short(url)} bypass=${bypassed}）`);
    return;
  }

  // 晚到的情形：这个文档在 bypass 之前就建好了，CSP 已经把页面 fetch 拦掉。
  // 文档还年轻（Codex 刚启动，没有正在跑的 turn）就自己修：bypass + 重载，
  // 几秒后壁纸自己出来，用户什么都不用点。老文档不动手 —— 重载会打断正在
  // 生成的回复，那种情况留给左下角胶囊由用户决定。
  if (st.ageMs < COLD_DOC_MS && Date.now() - lastReloadAt > 8000) {
    await evalPayload(session, 'page ready');    // 先把界面/胶囊就位，重载失败也有兜
    if (await repairReload(session, `启动冷页面 age=${st.ageMs}ms`, { docBornAt: st.docBornAt })) return;
  }

  await evalPayload(session, 'page ready');
  if (st.blocked) {
    log(`这个文档已被 CSP 挡住（${short(st.title) || 'app://'}）：胶囊已挂出，点一下即修复`);
  }
  log(`prepared ${short(url)} bypass=${bypassed} paused=false booted=${await isBooted(session)}`);
}

async function connect() {
  const port = debugPort();
  let ver;
  try {
    // 端口探测要快：Codex 的 CDP 端点先起来、页面 target 几百毫秒后才创建，
    // 只有抢在 target 创建之前 setAutoAttach(waitForDebuggerOnStart) 才能做到
    // 「不重载注入」。慢一步就只剩冷页面 reload 这一条退路。
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) });
    ver = await res.json();
  } catch { return false; }

  ws = new WebSocket(ver.webSocketDebuggerUrl);
  // 握手必须有超时：没有它，一次卡住的 upgrade 会把整条重连循环拖死 ——
  // 表现就是 Codex 重启后注入器几十秒不重连，页面早就加载完了。
  const opened = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 3000);
    ws.onopen = () => { clearTimeout(timer); resolve(true); };
    ws.onerror = () => { clearTimeout(timer); resolve(false); };
  });
  if (!opened) {
    try { ws.close(); } catch { /* ignore */ }
    ws = null;
    return false;
  }

  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && rootWaiters.has(m.id)) {
      const { resolve, reject } = rootWaiters.get(m.id);
      rootWaiters.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      return;
    }
    if (m.sessionId && sessions.has(m.sessionId)) sessions.get(m.sessionId).settle(m);

    // 页面里的胶囊点了「修复」：先 bypass 再重载，这条是 100% 生效的那条路。
    if (m.method === 'Runtime.bindingCalled' && m.params && m.params.name === BRIDGE) {
      const session = sessions.get(m.sessionId);
      const raw = String(m.params.payload || '');
      if (session) {
        let kind = 'unknown';
        try { kind = (JSON.parse(raw) || {}).t || 'unknown'; } catch { kind = raw.slice(0, 20); }
        if (kind === 'repair') {
          log('页面请求修复（胶囊）-> bypass + 重载');
          repairReload(session, '用户点胶囊', { force: true }).catch((err) => log(`修复失败：${err.message}`));
        }
      }
    }

    // 新文档起来了：binding 不跨导航存活，掉一次就地补一次（胶囊点击全靠它）。
    if (m.method === 'Page.loadEventFired') {
      const session = sessions.get(m.sessionId);
      if (session && session === mainSession) {
        installBridge(session);
        ensureDocumentScript(session).catch(() => {});
      }
    }

    if (m.method === 'Target.attachedToTarget') {
      const { sessionId, targetInfo, waitingForDebugger } = m.params;
      const session = new Session(ws, sessionId);
      sessions.set(sessionId, session);
      const prevId = targetSessions.get(targetInfo.targetId);
      // 同一个 target 来了新 session：旧的那条已经废了（命令一律 timeout），
      // 直接换人。以前这里是「有就跳过」，结果新 session 永远拿不到 bypass 和
      // binding，日志里就只剩每 5 秒一条 `binding 注册失败：timeout`。
      if (prevId && prevId !== sessionId) {
        sessions.delete(prevId);
        scriptIds.delete(prevId);
      }
      targetSessions.set(targetInfo.targetId, sessionId);
      if (targetInfo.type === 'page' && isCodexPage(targetInfo.url)) {
        // 不 await：preparePage 里有秒级的等待，await 会把整条消息循环堵住，
        // 别的 target 的暂停/放行全被延后（Codex 自己的 webview 会因此卡住）。
        preparePage(session, targetInfo.url, { paused: !!waitingForDebugger })
          .catch((err) => log(`prepare 失败：${err.message}`));
      } else {
        // 别的 target（sandbox webview 等）也要放行，否则会一直卡在暂停。
        session.send('Runtime.runIfWaitingForDebugger', {}, 5000).catch(() => {});
      }
    }
    if (m.method === 'Target.detachedFromTarget') {
      const sid = m.params.sessionId;
      sessions.delete(sid);
      scriptIds.delete(sid);
      for (const [tid, s] of targetSessions) if (s === sid) targetSessions.delete(tid);
    }
  };
  ws.onclose = () => { ws = null; sessions.clear(); scriptIds.clear(); targetSessions.clear(); lastReloadAt = 0; log('cdp closed; reconnect later'); };
  ws.onerror = () => { /* close handler takes over */ };

  // 抢时序：autoAttach 必须是第一条命令。页面 target 一经创建就会被暂停，
  // bypass 与新文档脚本才有机会赶在文档脚本之前就位。
  await rootSend('Target.setAutoAttach', {
    autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }],
  }, 5000);
  await rootSend('Target.setDiscoverTargets', { discover: true }, 5000);

  // 已经开着的页面：不 await，避免拖住连接流程；能补的就补，补不了交给探测循环。
  // 单个 target 掉线不能把整条连接判死 —— 它只是没吃到 bypass，探测循环还会兜。
  const targets = await rootSend('Target.getTargets', {}, 8000).catch(() => ({ targetInfos: [] }));
  for (const ti of targets.targetInfos || []) {
    if (ti.type !== 'page' || !isCodexPage(ti.url)) continue;
    if (targetSessions.has(ti.targetId)) continue;   // autoAttach 已经挂过了
    try {
      const { sessionId } = await rootSend('Target.attachToTarget', { targetId: ti.targetId, flatten: true }, 8000);
      const session = new Session(ws, sessionId);
      sessions.set(sessionId, session);
      targetSessions.set(ti.targetId, sessionId);
      preparePage(session, ti.url, { paused: false }).catch((err) => log(`attach existing failed: ${err.message}`));
    } catch (err) {
      log(`attach ${short(ti.url)} 失败（继续）：${err.message}`);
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
async function checkHost() {
  let healthy = false;
  try {
    const res = await fetch(`${APP_BASE}/wallpaper-engine/inventory`, { cache: 'no-store' });
    healthy = res.ok;
  } catch { healthy = false; }
  hostOk = healthy;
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
}
// 立刻问一次，别让第一分钟内「宿主明明活着」却因为 hostOk=false 漏判 CSP
checkHost();
setInterval(checkHost, 15000);

// ── 独立连接的自检与修复 ───────────────────────────────────────────────────
// autoAttach 拿到的 session 经常被 Codex++ 抢占，Page.setBypassCSP 直接 timeout。
// 所以另开一条裸连接到 page target，自己做「探测 → 补注入」，不依赖 attach 时机。
function withWs(wsUrl, fn) {
  return new Promise((resolve) => {
    const sock = new WebSocket(wsUrl);
    let n = 0;
    const waiters = new Map();
    let done = false;
    const finish = (v) => { if (done) return; done = true; try { sock.close(); } catch { /* ignore */ } resolve(v); };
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
      try { resolve(await fn(send)); } catch (e) { resolve({ error: e.message }); } finally { finish(); }
    };
    sock.onerror = () => finish({ error: 'ws' });
    setTimeout(() => finish({ error: 'ws-timeout' }), 60000);
  });
}

async function findCodexPage() {
  try {
    const list = await (await fetch(`http://127.0.0.1:${debugPort()}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
    return list.find((t) => t.type === 'page' && isCodexPage(t.url));
  } catch { return null; }
}

/**
 * 拿一条「现在真的能用」的页面 session。
 *
 * 为什么不在探测里另开 ws 干修复：另开的连接一关，target 上那条 autoAttach
 * session 就一起僵掉，之后的 `Runtime.addBinding` 全部 timeout（实测每 5 秒刷一条），
 * bypass 也就再没人去设。修复动作统一走这条有主的 session。
 */
async function pageSession() {
  if (mainSession && (await evalState(mainSession))) return mainSession;
  const page = await findCodexPage();
  if (!page) return null;
  try {
    const { sessionId } = await rootSend('Target.attachToTarget', { targetId: page.targetId, flatten: true }, 6000);
    const session = new Session(ws, sessionId);
    sessions.set(sessionId, session);
    const prevId = targetSessions.get(page.targetId);
    if (prevId && prevId !== sessionId) { sessions.delete(prevId); scriptIds.delete(prevId); }
    targetSessions.set(page.targetId, sessionId);
    mainSession = session;
    await installBridge(session);
    await session.send('Page.enable', {}, 4000).catch(() => {});
    await session.send('Page.setBypassCSP', { enabled: true }, 4000).catch(() => {});
    log('页面 session 已重建（旧的已失效）');
    return session;
  } catch (err) {
    log(`重建页面 session 失败：${err.message}`);
    return null;
  }
}

/**
 * 探测 + 必要时补注入。返回 true 表示页面已有可用客户端。
 *
 * 三种状态分开处理，别混成一句「没客户端」：
 *   - 没注入      -> 就地补一次（表达式就是源码，不再依赖页面网络）
 *   - 注入了但源码换代 -> 重注入
 *   - 注入了、CSP 挡住 -> 客户端自己会挂「壁纸未加载」胶囊；这里只报一次根因
 */
async function probeAndRepair() {
  const page = await findCodexPage();
  if (!page) return false;
  const want = clientPayload();
  const st = await withWs(page.webSocketDebuggerUrl, async (send) => {
    let s = await evalState({ send });
    if (!s) return { booted: false, error: 'no-state' };
    if (!s.booted || (s.key !== want.key && want.mode === 'inline')) {
      const out = await evalText(send, want.code, want.mode === 'legacy' ? 25000 : 12000, want.mode === 'legacy');
      await sleep(400);
      s = (await evalState({ send })) || s;
      s.reinjected = true;
      s.injectOut = String(out ?? '').slice(0, 80);
      if (!s.booted) return s;
    }
    // 页面里能不能连到宿主：宿主本身可达、页面却连不上，那就只剩 CSP 一种解释。
    if (hostOk) {
      s.net = String(await evalText(send, FETCH_PROBE_EXPR, 8000, true)).slice(0, 60);
      s.blocked = s.net === 'blocked';
      if (s.blocked) {
        await evalText(send, 'window.__CWPE_CSP_CHIP__ && window.__CWPE_CSP_CHIP__(true)', 4000);
        s.chip = true;
      }
    }
    return s;
  });

  if (!st || st.booted !== true) {
    injectFailStreak++;
    log(`probe: 页面仍无客户端（${JSON.stringify(st).slice(0, 160)}），第 ${injectFailStreak} 次`);
    return false;
  }
  injectFailStreak = 0;

  // 页面里的回传通道要是丢了（换 target、session 重连后没补上），这里补一次；
  // 只能走 session —— 同一个 target 上第二条连接调 Runtime.addBinding 会 timeout。
  if (st.bridge !== 'function') {
    const s = await pageSession();
    if (s) await installBridge(s);
  }

  if (st.blocked) {
    // 文档还年轻：没有 turn 在跑，自己修（bypass + 重载）最快，用户什么都不用点。
    // 前提是这个文档建立在上一次修复尝试之前 —— 否则 bypass 已经罩过它还是被拦，
    // 再重载就是自触发死循环（重载会产出新的「刚建文档」，正好又满足自动修条件）。
    if (st.ageMs < COLD_DOC_MS && st.docBornAt <= lastRepairAt && Date.now() - lastReloadAt > 8000) {
      log(`页面被 CSP 挡住且文档刚建（age=${st.ageMs}ms）-> 自动 bypass + 重载`);
      const s = await pageSession();
      const ok = s ? await repairReload(s, '探测发现冷页面', { docBornAt: st.docBornAt }) : false;
      if (ok) { lastBlockedNote = ''; return true; }
    }
    const note = `注入时机错过（bypass 晚于文档创建）：${short(st.title) || 'app://'} 里壁纸被页面 CSP 挡住`;
    if (note !== lastBlockedNote) {
      lastBlockedNote = note;
      log(note);
      log('  左下角胶囊点一下即修复（注入器先开 bypass 再重载，那条路 100% 生效）。');
    }
    if (SAFE_RELOAD && st.cold && Date.now() - lastReloadAt > 120000) {
      log('CWPE_INJECTOR_SAFE_RELOAD=1 且页面空着 -> 重载一次');
      const s = await pageSession();
      if (s) await repairReload(s, 'SAFE_RELOAD', { docBornAt: st.docBornAt });
    }
    return false;
  }

  lastBlockedNote = '';
  return true;
}

// 探测节奏：前 2 分钟 5 秒一次（覆盖 Codex 启动那段竞态），之后 15 秒；
// 连续失败退避到 2 分钟，避免每轮都去打扰页面。
async function loopProbe() {
  const startedAt = Date.now();
  try { await probeAndRepair(); } catch { /* ignore */ }
  // 「启动后 2 分钟内 5 秒一次」要用进程启动时间算，不能拿单次探测耗时算 ——
  // 那样永远算出 5 秒，页面被拦时就变成 5 秒一轮的重载循环（实测 9.5 秒一循环）。
  const fast = Date.now() - PROCESS_STARTED_AT < 120000 ? 5000 : 15000;
  const delay = injectFailStreak >= 4 ? 120000 : fast;
  if (Date.now() - startedAt > 30000) log(`probe 单轮耗时 ${Date.now() - startedAt}ms`);
  setTimeout(loopProbe, delay);
}
loopProbe();

// 向宿主报活：宿主在 45 秒收不到心跳时就重新拉起本进程（双向看护）。
setInterval(() => {
  fetch(`${APP_BASE}/wallpaper-engine/injector-alive`, { method: 'POST', cache: 'no-store' }).catch(() => {});
}, 10000);

let backoff = 150;
for (;;) {
  try {
    if (!ws) {
      const ok = await connect();
      if (!ok) { await sleep(backoff); backoff = Math.min(backoff * 2, 1000); continue; }
      backoff = 150;
    }
    await sleep(1000);
  } catch (err) {
    log(`loop error: ${err.message}`);
    try { ws && ws.close(); } catch { /* ignore */ }
    ws = null;
    await sleep(backoff);
    backoff = Math.min(backoff * 2, 1000);
  }
}