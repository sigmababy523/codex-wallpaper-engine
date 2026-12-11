// tools/cwpe-oracle.mjs — 等价性对照：同一个 Codex 页面先后注入 old / new 两份
// wallpaper-page.js 源码，各采集一份页面快照并做深比较。
//
// 用法:
//   node tools/cwpe-oracle.mjs <oldFile> <newFile>
//
// 判据（主判据是样式表文本，逐字符比较）:
//   css         #cwpe-style / #cwpe-chat 的 textContent，去 /* */ 注释、压空白后必须完全一致
//   rootClasses <html> 的 class 排序后
//   dom         壁纸层子节点、玻璃板、fab/panel/style/chat/胶囊是否存在、body 背景内联项
//   styles      22 个选择器 × 24 个计算属性（取第一个匹配元素；无则 null）
//   panel       打开面板后的页签/页结构/控件计数/标题/收藏数/指示灯，逐页签点一遍
//               （打开状态下再采一份面板内部的计算样式）
//   hooks       window 上 __CWPE_* 键名（排除会变的注入时间/资源键；__CWPE_PAR__ 只记数值）
//   debug       __CWPE_DEBUG__.panels() 全量 + ancestors() 长度
//   cfg         localStorage 的 cwpe-config-v1 解析结果 + 全部键名
//
// 退出码: 0 = PASS, 1 = DIFF, 2 = 环境/流程错误（CDP 不通、没有 app:// 页面、注入超时…）
//
// 已知边界: 快照取自真实运行中的页面，指针悬停态、宿主库存（9327）刷新、Codex 自身
// 重渲染都可能让个别项在两次采集之间变化；这些项在报告里单列，不隐藏。

import { readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildPayload } from '../server/inject-payload.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CDP_PORT = Number(process.env.CODEXP_CDP_PORT || 9229);
const CDP_HTTP = `http://127.0.0.1:${CDP_PORT}`;
const CALL_TIMEOUT_MS = 25000;
const BOOT_TIMEOUT_MS = 20000;
const SETTLE_MS = 4000;
const OUT_DIR = resolve(ROOT, 'data', 'oracle');
const MAX_PRINTED_DIFFS = 100;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rel = (p) => {
  try { return relative(process.cwd(), p) || p; } catch { return p; }
};

class SetupError extends Error {}

// ── CDP ────────────────────────────────────────────────────────────────────
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.closed = false;
    ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
      if (!m || !m.id) return;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message || 'CDP error'}`));
      else p.resolve(m.result);
    });
    ws.addEventListener('close', () => { this.closed = true; this.rejectAll('CDP WebSocket 被关闭'); });
    ws.addEventListener('error', () => { this.rejectAll('CDP WebSocket 出错'); });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new SetupError(`连接 CDP 超时（${CALL_TIMEOUT_MS}ms）: ${url}`)), CALL_TIMEOUT_MS);
      const ok = () => { clearTimeout(timer); res(); };
      const bad = () => { clearTimeout(timer); rej(new SetupError(`CDP WebSocket 连接失败: ${url}`)); };
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', bad, { once: true });
    });
    return new Cdp(ws);
  }

  rejectAll(reason) {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('CDP 连接已关闭'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 调用超时（${CALL_TIMEOUT_MS}ms）: ${method}`));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(`CDP 发送失败 ${method}: ${e && e.message}`));
      }
    });
  }

  async close() {
    if (this.closed) return;
    const done = new Promise((r) => this.ws.addEventListener('close', () => r(), { once: true }));
    try { this.ws.close(); } catch { /* ignore */ }
    await Promise.race([done, sleep(500)]);
  }
}

async function findPage() {
  let list;
  try {
    const res = await fetch(`${CDP_HTTP}/json/list`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    list = await res.json();
  } catch (e) {
    throw new SetupError(`连不上 CDP ${CDP_HTTP}/json/list：${e && e.message}（Codex 是否带 --remote-debugging-port=${CDP_PORT} 启动？）`);
  }
  if (!Array.isArray(list)) throw new SetupError('CDP /json/list 返回的不是数组');
  const page = list.find((t) => t && t.type === 'page' && String(t.url || '').startsWith('app://'));
  if (!page) throw new SetupError(`CDP 上有 ${list.length} 个 target，但没有 type=page 且 url 以 app:// 开头的页面`);
  if (!page.webSocketDebuggerUrl) throw new SetupError('目标页面没有 webSocketDebuggerUrl（Codex 是否正在退出？）');
  return page;
}

async function evaluate(cdp, expression, label = 'evaluate') {
  const r = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });
  if (r && r.exceptionDetails) {
    const d = r.exceptionDetails;
    const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || '未知异常';
    throw new Error(`${label} 页面异常: ${String(desc).split('\n')[0]}`);
  }
  if (r && r.result && r.result.subtype === 'error') {
    throw new Error(`${label} 页面返回错误对象: ${r.result.description || ''}`.trim());
  }
  return r && r.result ? r.result.value : undefined;
}

async function waitBooted(cdp, label) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(cdp, `(() => ({
      booted: window.__CWPE_BOOTED__ === true,
      active: window.__CWPE_ACTIVE__ === true,
      err: window.__CWPE_INJECT_ERROR__ ? String(window.__CWPE_INJECT_ERROR__).slice(0, 600) : null
    }))()`, `${label} 状态探测`);
    if (last && last.err) throw new Error(`${label} 注入后客户端报错: ${String(last.err).split('\n')[0]}`);
    if (last && last.booted) return;
    await sleep(100);
  }
  const state = last ? `active=${last.active} booted=${last.booted} err=${last.err ? String(last.err).split('\n')[0] : 'null'}` : '没有拿到页面状态';
  throw new Error(`${label} 等待 __CWPE_BOOTED__ 超时（${BOOT_TIMEOUT_MS}ms）；${state}`);
}

// 注入前清掉跨注入残留的一次性标志，否则 A/B 的 __CWPE_* 键集会因上一轮状态不同而假差异
const PRE_CLEAN_EXPR = '(() => { try { delete window.__CWPE_CSP_BLOCKED__; delete window.__CWPE_INJECT_ERROR__; } catch {} return true; })()';

// Codex 在路由切换时会整棵卸载/重挂载外壳（html.cwpe-switching，约 0.5s），期间 main/aside/
// 标题栏/输入框全部暂时不存在、壁纸层与面板被隐藏。采样必须避开这个窗口，否则会拿到假差异。
const STABLE_EXPR = `(() => {
  const q = (s) => document.querySelectorAll(s).length;
  return {
    ready: document.readyState,
    main: q('main'),
    aside: q('aside.app-shell-left-panel'),
    titlebar: q('[data-app-shell-titlebar="true"]'),
    composer: q('[class*="ComposerLayoutBody"]'),
    layer: !!document.getElementById('cwpe-layer'),
    booted: window.__CWPE_BOOTED__ === true,
    switching: document.documentElement.classList.contains('cwpe-switching'),
  };
})()`;

function stableOk(s) {
  return !!s && s.ready === 'complete' && s.main === 1 && s.aside === 1 && s.titlebar === 1
    && s.layer && s.booted && !s.switching;
}

async function waitStable(cdp, label) {
  const deadline = Date.now() + 15000;
  let pass = 0;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(cdp, STABLE_EXPR, `${label} 稳定性探测`);
    pass = stableOk(last) ? pass + 1 : 0;
    if (pass >= 3) return true;
    await sleep(150);
  }
  console.log(`[warn] ${label} 等待页面稳定超时（15s），继续采样；若出现外壳/层/面板缺失类差异，先怀疑重挂载`);
  return false;
}

async function injectAndSettle(cdp, expr, label) {
  const t0 = Date.now();
  await evaluate(cdp, PRE_CLEAN_EXPR, `${label} 预清理`);
  await evaluate(cdp, expr, `${label} 注入`);
  await waitBooted(cdp, label);
  const bootMs = Date.now() - t0;
  await sleep(SETTLE_MS);
  await waitStable(cdp, label);
  // 两帧，确保样式写入已经落到 layout
  await evaluate(cdp, 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))', `${label} 帧同步`);
  return bootMs;
}

// ── 页面快照（序列化后在页面里执行；不引用 Node 侧任何变量） ──────────────────────
async function pageSnapshot() {
  'use strict';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
  const normCss = (s) => String(s == null ? '' : s)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const txt = (root, sel) => {
    const el = (root || document).querySelector(sel);
    return el ? el.textContent : null;
  };
  // 快照自检：采集开始/结束时外壳必须都在、且不在路由切换窗口。Node 侧据此判定是否需要重采。
  const guard = () => ({
    main: document.querySelectorAll('main').length,
    aside: document.querySelectorAll('aside.app-shell-left-panel').length,
    titlebar: document.querySelectorAll('[data-app-shell-titlebar="true"]').length,
    layer: !!document.getElementById('cwpe-layer'),
    switching: document.documentElement.classList.contains('cwpe-switching'),
  });
  const guardStart = guard();

  const SELECTORS = [
    '#cwpe-layer', '#cwpe-plate', '#cwpe-plate-l', '#cwpe-plate-c',
    '.cwpe-fab', '.cwpe-panel', '#cwpe-panel .cwpe-head',
    '.cwpe-panel .cwpe-tab', '.cwpe-panel .cwpe-card', '.cwpe-panel .cwpe-crow',
    '.cwpe-panel input[type=range]', '.cwpe-panel input[type=checkbox]',
    '.cwpe-panel .cwpe-seg button', '.cwpe-panel .cwpe-item', '.cwpe-panel .cwpe-star',
    '.cwpe-panel .cwpe-totop', '.cwpe-panel .cwpe-icon-main',
    'aside.app-shell-left-panel', '[data-app-shell-titlebar="true"]',
    '[class*="ComposerLayoutBody"]', 'main',
    // 客户端的面板是 .cwpe-panel，没有 #cwpe-panel；上面那条第 7 项按原样保留（恒为 null），
    // 这里补一条真正能命中的头部选择器，否则「面板头部样式」实际没有被比较。
    '.cwpe-panel .cwpe-head',
  ];
  const PROPS = [
    'position', 'left', 'top', 'right', 'bottom', 'width', 'height', 'z-index', 'opacity',
    'transform', 'display', 'padding', 'margin', 'background-color', 'background-image',
    'border-radius', 'border-color', 'box-shadow', 'backdrop-filter', 'color',
    'font-size', 'font-weight', 'overflow', 'overflow-y',
  ];

  const stylesOf = (list) => {
    const out = {};
    for (const sel of list) {
      const el = document.querySelector(sel);
      if (!el) { out[sel] = null; continue; }
      const cs = getComputedStyle(el);
      const o = {};
      for (const p of PROPS) o[p] = String(cs.getPropertyValue(p)).trim();
      out[sel] = o;
    }
    return out;
  };

  const snap = {};

  // css
  const mainEl = document.getElementById('cwpe-style');
  const chatEl = document.getElementById('cwpe-chat');
  snap.css = {
    main: normCss(mainEl ? mainEl.textContent : ''),
    chat: normCss(chatEl ? chatEl.textContent : ''),
  };

  // rootClasses
  snap.rootClasses = String(document.documentElement.className || '')
    .split(/\s+/).filter(Boolean).sort().join(' ');

  // dom
  const layerEl = document.getElementById('cwpe-layer');
  const bodyCss = document.body ? document.body.style.cssText : '';
  snap.dom = {
    layer: layerEl ? Array.from(layerEl.children).map((n) => n.tagName) : null,
    plate: ['#cwpe-plate', '#cwpe-plate-l', '#cwpe-plate-c'].map((s) => !!document.querySelector(s)),
    fab: !!document.querySelector('.cwpe-fab'),
    panel: !!document.querySelector('.cwpe-panel'),
    style: !!document.getElementById('cwpe-style'),
    chat: !!document.getElementById('cwpe-chat'),
    nativeChip: !!document.querySelector('.cwpe-native-chip'),
    cspChip: !!document.querySelector('.cwpe-csp-chip'),
    bodyBg: String(bodyCss).split(';').map((s) => s.trim())
      .filter((s) => /^background(-|$)/i.test(s)).sort(),
  };

  // styles（面板关闭状态）
  snap.styles = stylesOf(SELECTORS);

  // panel
  let panelSnap;
  try {
    const panel = document.querySelector('.cwpe-panel');
    const fab = document.querySelector('.cwpe-fab');
    if (!panel || !fab) {
      panelSnap = { error: `panel=${!!panel} fab=${!!fab}` };
    } else {
      const wasHidden = !!panel.hidden;
      // 归一化到「打开 + 壁纸页」：上一次快照若在遍历途中断掉会把面板留在别的页签，
      // 直接采样会把「面板停在哪个页签」当成版本差异。先关、再开、再显式点回壁纸页。
      if (!panel.hidden) { fab.click(); await sleep(200); }
      if (panel.hidden) { fab.click(); await sleep(250); }
      const wallTab0 = panel.querySelector('[data-tab="wall"]');
      if (wallTab0) { wallTab0.click(); await sleep(120); }
      // 面板入场动画 170ms：采样前等它真正结束，否则 opacity/transform 会落在动画中途
      try {
        const anims = panel.getAnimations ? panel.getAnimations() : [];
        if (anims.length) {
          await Promise.race([
            Promise.all(anims.map((a) => Promise.resolve(a.finished).catch(() => null))),
            sleep(1500),
          ]);
        }
      } catch { /* ignore */ }
      await raf2();
      const hiddenAfterOpen = !!panel.hidden;

      const paneInfo = () => Array.from(panel.querySelectorAll('[data-pane]')).map((p) => ({
        pane: p.getAttribute('data-pane'),
        hidden: !!p.hidden,
        children: p.childElementCount,
      }));
      const tabInfo = () => Array.from(panel.querySelectorAll('[data-tab]')).map((b) => ({
        tab: b.getAttribute('data-tab'),
        on: b.dataset.on === undefined ? null : b.dataset.on,
      }));
      const COUNTS = ['.cwpe-crow', '.cwpe-srow', '.cwpe-toggle', '.cwpe-props', '.cwpe-item', '.cwpe-libt', '.cwpe-seg button'];
      const countInfo = () => {
        const o = {};
        for (const sel of COUNTS) o[sel] = panel.querySelectorAll(sel).length;
        return o;
      };
      const dotEl = panel.querySelector('#cwpe-dot');
      // 静态文案：样式相同但字数改了也要报出来。壁纸库网格（.cwpe-item 标题）不入内，避免库存变化引发假差异。
      const ntxt = (sel) => {
        const v = txt(panel, sel);
        return v == null ? null : String(v).replace(/\s+/g, ' ').trim();
      };
      const initial = {
        panes: paneInfo(),
        tabs: tabInfo(),
        counts: countInfo(),
        name: txt(panel, '#cwpe-name'),
        favn: txt(panel, '#cwpe-favn'),
        dot: dotEl ? String(dotEl.className) : null,
        texts: {
          head: ntxt('.cwpe-head'),
          tabs: Array.from(panel.querySelectorAll('[data-tab]'))
            .map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim()),
          toolbar: ntxt('.cwpe-toolbar'),
          libHead: ntxt('#cwpe-lib-sect'),
          look: ntxt('#cwpe-lookbox'),
          glass: ntxt('#cwpe-glassbox'),
          chat: ntxt('#cwpe-chatbox'),
          radius: ntxt('#cwpe-radiusbox'),
        },
      };
      const stylesOpen = stylesOf(SELECTORS.filter((s) => s.indexOf('.cwpe-panel') >= 0 || s.indexOf('#cwpe-panel') >= 0));

      const walk = [];
      const tabs = Array.from(panel.querySelectorAll('[data-tab]'));
      for (const tab of tabs) {
        tab.click();
        await sleep(150);
        walk.push({ tab: tab.getAttribute('data-tab'), panes: paneInfo(), tabs: tabInfo() });
      }
      const wallTab = Array.from(panel.querySelectorAll('[data-tab]'))
        .find((b) => b.getAttribute('data-tab') === 'wall');
      if (wallTab) { wallTab.click(); await sleep(150); }
      if (!panel.hidden) { fab.click(); await sleep(150); }

      panelSnap = {
        wasHidden,
        hiddenAfterOpen,
        opened: !hiddenAfterOpen,
        initial,
        stylesOpen,
        walk,
        hiddenAfterClose: !!panel.hidden,
        nameAfterClose: txt(panel, '#cwpe-name'),
      };
    }
  } catch (e) {
    panelSnap = { error: String((e && e.message) || e) };
  }
  snap.panel = panelSnap;

  // hooks
  snap.hooks = (() => {
    const skip = { '__CWPE_INJECT_TS__': 1, '__CWPE_ASSET_KEY__': 1 };
    const keys = Object.keys(window)
      .filter((k) => k.indexOf('__CWPE_') === 0 && !skip[k])
      .sort();
    const p = window.__CWPE_PAR__;
    let par = null;
    if (p && typeof p === 'object') {
      const num = (v) => (typeof v === 'number' ? v : (v == null ? null : String(v)));
      par = { x: num(p.x), y: num(p.y), tx: num(p.tx), ty: num(p.ty), ease: num(p.ease) };
    }
    return { keys, par };
  })();

  // debug
  snap.debug = (() => {
    const out = {
      panels: null,
      panelsLength: null,
      panelsError: null,
      ancestorsLength: null,
      ancestorsKind: null,
      ancestorsError: null,
    };
    try {
      const d = window.__CWPE_DEBUG__;
      if (!d || typeof d.panels !== 'function') throw new Error('__CWPE_DEBUG__.panels 不存在');
      const v = d.panels();
      out.panels = v;
      out.panelsLength = (v && typeof v.length === 'number') ? v.length : null;
    } catch (e) {
      out.panelsError = String((e && e.message) || e);
    }
    try {
      const d = window.__CWPE_DEBUG__;
      if (!d || typeof d.ancestors !== 'function') throw new Error('__CWPE_DEBUG__.ancestors 不存在');
      const v = d.ancestors();
      out.ancestorsKind = Array.isArray(v) ? 'array' : (v === null ? 'null' : typeof v);
      out.ancestorsLength = Array.isArray(v) ? v.length : null;
    } catch (e) {
      out.ancestorsError = String((e && e.message) || e);
    }
    return out;
  })();

  // cfg
  snap.cfg = (() => {
    try {
      const raw = localStorage.getItem('cwpe-config-v1');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return { __error: String((e && e.message) || e) };
    }
  })();
  snap.storageKeys = (() => {
    try {
      const a = [];
      for (let i = 0; i < localStorage.length; i++) a.push(localStorage.key(i));
      return a.sort();
    } catch {
      return null;
    }
  })();

  snap.guard = { start: guardStart, end: guard() };
  return snap;
}

const SNAPSHOT_EXPR = `(${pageSnapshot.toString()})()`;

// 快照自检：外壳缺失或处于路由切换窗口都说明采到的是重挂载中间态
function captureProblem(S) {
  const g = S && S.guard;
  if (!g || !g.start || !g.end) return '没有 guard 字段';
  const bad = (x) => !x || x.main !== 1 || x.aside !== 1 || x.titlebar !== 1 || !x.layer || x.switching;
  const fmt = (x) => `main=${x.main} aside=${x.aside} titlebar=${x.titlebar} layer=${x.layer} switching=${x.switching}`;
  if (bad(g.start)) return `start ${fmt(g.start)}`;
  if (bad(g.end)) return `end ${fmt(g.end)}`;
  return null;
}

async function captureSnapshot(cdp, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitStable(cdp, label);
    const S = await evaluate(cdp, SNAPSHOT_EXPR, `snapshot ${label}`);
    const why = captureProblem(S);
    if (!why) return S;
    console.log(`[retry] ${label} 快照落在页面重挂载窗口（${why}），重采 ${attempt + 1}/3`);
    await sleep(700);
  }
  return evaluate(cdp, SNAPSHOT_EXPR, `snapshot ${label}（最后一次）`);
}

// ── 深比较 ─────────────────────────────────────────────────────────────────
const MISSING = Symbol('missing');
const isIdent = (k) => /^[A-Za-z_$][\w$-]*$/.test(k) || /^\d+$/.test(k);
const keySeg = (k) => (isIdent(k) ? k : JSON.stringify(k));
function joinPath(path, k) {
  return path ? `${path}.${keySeg(k)}` : keySeg(k);
}

// 指针视差是活值：两次注入之间鼠标位置本来就不同，x/y/tx/ty 不参与比较（ease 参与）
const NOISE = /^hooks\.par\.(x|y|tx|ty)$/;

function compareSnapshots(a, b) {
  const stats = { leaves: 0, skipped: 0 };
  const diffs = [];
  walk(a, b, '', diffs, stats);
  return { diffs, stats };
}

function walk(a, b, path, diffs, stats) {
  if (NOISE.test(path)) { stats.skipped++; return; }
  if (Object.is(a, b)) { stats.leaves++; return; }

  const bothObj = a !== null && b !== null && typeof a === 'object' && typeof b === 'object';
  if (!bothObj) {
    stats.leaves++;
    diffs.push({ path: path || '(root)', a, b });
    return;
  }

  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr !== bArr) {
    stats.leaves++;
    diffs.push({ path: path || '(root)', a: aArr ? 'array' : 'object', b: bArr ? 'array' : 'object', note: '容器类型不一致' });
    return;
  }

  if (aArr) {
    if (a.length !== b.length) {
      diffs.push({ path: `${path || '(root)'}.length`, a: a.length, b: b.length, note: '数组长度不一致' });
    }
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) walk(a[i], b[i], `${path}[${i}]`, diffs, stats);
    if (n === 0) stats.leaves++;
    return;
  }

  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  const aSet = new Set(ak);
  const bSet = new Set(bk);
  for (const k of ak) {
    if (!bSet.has(k)) {
      stats.leaves++;
      diffs.push({ path: joinPath(path, k), a: a[k], b: MISSING, note: 'B 缺少该键' });
    }
  }
  for (const k of bk) {
    if (!aSet.has(k)) {
      stats.leaves++;
      diffs.push({ path: joinPath(path, k), a: MISSING, b: b[k], note: 'A 缺少该键' });
    }
  }
  for (const k of ak) {
    if (bSet.has(k)) walk(a[k], b[k], joinPath(path, k), diffs, stats);
  }
  if (ak.length === 0) stats.leaves++;
}

function firstDiffContext(a, b) {
  const min = Math.min(a.length, b.length);
  let i = 0;
  while (i < min && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  const from = Math.max(0, i - 60);
  const clip = (s) => JSON.stringify(s.slice(from, i + 60));
  return `A(len=${a.length})@${i}=${clip(a)} B(len=${b.length})@${i}=${clip(b)}`;
}

function fmtValue(v, path) {
  if (v === MISSING) return '<无>';
  if (typeof v === 'string') {
    if (v.length > 200) {
      return JSON.stringify(v.slice(0, 120)) + `…(len=${v.length})`;
    }
    return JSON.stringify(v);
  }
  if (typeof v === 'undefined') return 'undefined';
  try { return JSON.stringify(v); } catch { return String(v); }
}

function printDiffs(diffs) {
  const shown = diffs.slice(0, MAX_PRINTED_DIFFS);
  for (const d of shown) {
    if (typeof d.a === 'string' && typeof d.b === 'string' && Math.max(d.a.length, d.b.length) > 200) {
      console.log(`  - ${d.path}: ${firstDiffContext(d.a, d.b)}`);
    } else {
      const note = d.note ? `  (${d.note})` : '';
      console.log(`  - ${d.path}: A=${fmtValue(d.a)} B=${fmtValue(d.b)}${note}`);
    }
  }
  if (diffs.length > shown.length) {
    console.log(`  … 共 ${diffs.length} 条差异，只显示前 ${MAX_PRINTED_DIFFS} 条`);
  }
}

// ── 报告分类 ───────────────────────────────────────────────────────────────
const CATEGORIES = ['CSS 文本', 'rootClasses', 'DOM 存在性', '计算样式', '面板结构', '__CWPE_* 键', 'DEBUG 输出', 'localStorage', '其他'];

function categorize(p) {
  if (p.indexOf('css.') === 0) return 'CSS 文本';
  if (p === 'rootClasses') return 'rootClasses';
  if (p.indexOf('dom.') === 0) return 'DOM 存在性';
  if (p.indexOf('styles.') === 0) return '计算样式';
  if (p.indexOf('panel.stylesOpen') === 0) return '计算样式';
  if (p.indexOf('panel.') === 0) return '面板结构';
  if (p.indexOf('hooks.') === 0) return '__CWPE_* 键';
  if (p.indexOf('debug.') === 0) return 'DEBUG 输出';
  if (p.indexOf('cfg.') === 0 || p === 'storageKeys') return 'localStorage';
  return '其他';
}

// 报告里长字符串只留头部 + 首个差异上下文，避免 report.json 被 37KB 的 CSS 撑爆
function reportValue(v) {
  if (v === MISSING) return '<无>';
  if (typeof v === 'string' && v.length > 500) return v.slice(0, 160) + `…(len=${v.length})`;
  return v;
}

function buildReport({ oldPath, newPath, oldBytes, newBytes, oldSha, newSha, A, B, diffs, stats, restoreOk }) {
  const byCategory = {};
  for (const c of CATEGORIES) byCategory[c] = 0;
  for (const d of diffs) {
    const c = categorize(d.path);
    byCategory[c] = (byCategory[c] || 0) + 1;
  }
  const entries = diffs.slice(0, 200).map((d) => {
    const entry = { path: d.path, category: categorize(d.path), a: reportValue(d.a), b: reportValue(d.b) };
    if (d.note) entry.note = d.note;
    if (typeof d.a === 'string' && typeof d.b === 'string' && Math.max(d.a.length, d.b.length) > 200) {
      entry.aLen = d.a.length;
      entry.bLen = d.b.length;
      entry.context = firstDiffContext(d.a, d.b);
    }
    return entry;
  });
  return {
    tool: 'cwpe-oracle',
    generatedAt: new Date().toISOString(),
    old: { path: oldPath, bytes: oldBytes, sha256: oldSha },
    new: { path: newPath, bytes: newBytes, sha256: newSha },
    verdict: diffs.length ? 'DIFF' : 'PASS',
    leaves: stats.leaves,
    diffCount: diffs.length,
    byCategory,
    context: {
      cssMainChars: A && A.css ? A.css.main.length : null,
      cssChatChars: A && A.css ? A.css.chat.length : null,
      styleSelectors: A && A.styles ? Object.keys(A.styles).length : null,
      styleProps: A && A.styles && Object.keys(A.styles).length ? Object.keys(A.styles[Object.keys(A.styles)[0]] || {}).length : null,
      panelTabs: A && A.panel && A.panel.initial ? A.panel.initial.panes.length : null,
      hookKeys: A && A.hooks ? A.hooks.keys.length : null,
      domPlate: A && A.dom ? A.dom.plate : null,
    },
    diffs: entries,
    diffsTruncated: diffs.length > entries.length,
    snapshots: { old: resolve(OUT_DIR, 'snapshot-old.json'), new: resolve(OUT_DIR, 'snapshot-new.json') },
    restore: { ok: !!restoreOk },
  };
}

// ── 主流程 ─────────────────────────────────────────────────────────────────
function readSource(p, label) {
  try {
    const src = readFileSync(p, 'utf8');
    if (!src.trim()) throw new Error('文件为空');
    return src;
  } catch (e) {
    throw new SetupError(`读取 ${label} 文件失败 ${p}: ${e && e.message}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length < 2 || argv.includes('-h') || argv.includes('--help')) {
    console.log('用法: node tools/cwpe-oracle.mjs <oldFile> <newFile>');
    return argv.length < 2 ? 2 : 0;
  }

  const oldPath = resolve(process.cwd(), argv[0]);
  const newPath = resolve(process.cwd(), argv[1]);
  const oldSrc = readSource(oldPath, 'old');
  const newSrc = readSource(newPath, 'new');
  let oldBytes = 0;
  let newBytes = 0;
  try { oldBytes = statSync(oldPath).size; } catch { oldBytes = Buffer.byteLength(oldSrc); }
  try { newBytes = statSync(newPath).size; } catch { newBytes = Buffer.byteLength(newSrc); }
  const oldSha = createHash('sha256').update(oldSrc).digest('hex');
  const newSha = createHash('sha256').update(newSrc).digest('hex');
  const oldHash = oldSha.slice(0, 12);
  const newHash = newSha.slice(0, 12);

  const oldExpr = buildPayload(oldSrc, { assetKey: 'cwpe-oracle' });
  const newExpr = buildPayload(newSrc, { assetKey: 'cwpe-oracle' });

  const page = await findPage();
  console.log(`cwpe-oracle  old=${rel(oldPath)}#${oldHash}  new=${rel(newPath)}#${newHash}`);
  console.log(`target ${page.url}  ${page.webSocketDebuggerUrl}`);
  if (oldHash === newHash) console.log('两份源码 sha256 相同（同一份文件的对照运行）');

  const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
  let code = 2;
  let compared = false;
  let A = null;
  let B = null;
  let diffs = null;
  let stats = null;
  let fileA = null;
  let fileB = null;
  let lastError = null;

  try {
    const bootA = await injectAndSettle(cdp, oldExpr, 'old');
    A = await captureSnapshot(cdp, 'A');
    console.log(`[old] booted ${bootA}ms，settle ${SETTLE_MS}ms，快照 A 已采集`);

    const bootB = await injectAndSettle(cdp, newExpr, 'new');
    B = await captureSnapshot(cdp, 'B');
    console.log(`[new] booted ${bootB}ms，settle ${SETTLE_MS}ms，快照 B 已采集`);

    mkdirSync(OUT_DIR, { recursive: true });
    fileA = resolve(OUT_DIR, 'snapshot-old.json');
    fileB = resolve(OUT_DIR, 'snapshot-new.json');
    try {
      writeFileSync(fileA, JSON.stringify(A, null, 2) + '\n', 'utf8');
      writeFileSync(fileB, JSON.stringify(B, null, 2) + '\n', 'utf8');
    } catch (e) {
      console.log(`快照落盘失败（不影响比较）: ${e && e.message}`);
    }

    const cmp = compareSnapshots(A, B);
    diffs = cmp.diffs;
    stats = cmp.stats;
    compared = true;
    if (!diffs.length) {
      code = 0;
      console.log(`\nPASS  old 与 new 等价：${stats.leaves} 项叶子检查全部一致`);
      console.log(`      css.main ${A.css.main.length} 字符 · css.chat ${A.css.chat.length} 字符 · `
        + `styles ${Object.keys(A.styles).length} 选择器 × 24 属性 · panel ${A.panel && A.panel.initial ? A.panel.initial.panes.length : 0} 页签 · `
        + `hooks ${A.hooks.keys.length} 键 · dom.plate ${JSON.stringify(A.dom.plate)}`);
    } else {
      code = 1;
      console.log(`\nDIFF  old 与 new 不一致：${diffs.length} 条差异（共 ${stats.leaves} 项叶子检查）`);
      printDiffs(diffs);
      console.log(`\n快照: ${rel(fileA)}  ${rel(fileB)}`);
    }
  } catch (e) {
    code = 2;
    lastError = String((e && e.message) || e);
    console.log(`\nERROR ${lastError}`);
  } finally {
    console.log('\n[restore] 重新注入 old 恢复页面 …');
    let restored = false;
    try {
      await evaluate(cdp, oldExpr, 'restore 注入');
      await waitBooted(cdp, 'restore');
      restored = true;
      console.log('[restore] OK');
    } catch (e) {
      console.log(`[restore] 失败: ${e && e.message ? e.message : e}`);
    }
    await cdp.close();
    if (!restored && (code === 0 || !compared)) code = 2;

    // 报告始终落盘（含 ERROR 情况），放在恢复之后以便记录 restore 状态
    try {
      mkdirSync(OUT_DIR, { recursive: true });
      const reportPath = resolve(OUT_DIR, 'report.json');
      const report = compared
        ? buildReport({ oldPath, newPath, oldBytes, newBytes, oldSha, newSha, A, B, diffs, stats, restoreOk: restored })
        : {
          tool: 'cwpe-oracle',
          generatedAt: new Date().toISOString(),
          old: { path: oldPath, bytes: oldBytes, sha256: oldSha },
          new: { path: newPath, bytes: newBytes, sha256: newSha },
          verdict: 'ERROR',
          error: lastError,
          leaves: null,
          diffCount: null,
          byCategory: {},
          diffs: [],
          snapshots: {},
          restore: { ok: !!restored },
        };
      writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
      console.log(`[report] ${rel(reportPath)}  verdict=${report.verdict}  diffs=${report.diffCount == null ? '-' : report.diffCount}`);
    } catch (e) {
      console.log(`[report] 写入失败: ${e && e.message ? e.message : e}`);
    }
  }

  return code;
}

let code = 2;
try {
  code = await main();
} catch (e) {
  console.log(`\nERROR ${e && e.message ? e.message : e}`);
  code = 2;
}
await new Promise((r) => process.stdout.write('', r));
process.exit(code);