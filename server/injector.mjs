/**
 * injector.mjs — 把壁纸客户端注入 Codex 页面。
 *
 * 这一版只保留一条连接：直接连页面自己的 devtools ws（/json/list 里的
 * webSocketDebuggerUrl）。bypass、binding、新文档脚本、evaluate、重载全走它。
 *
 * 为什么砍掉「浏览器 ws + flatten session」那条老路：Codex 重启后 autoAttach 拿到的
 * session 和手动 attach 出来的 session 会互顶（同一个 target 两条 session），后拿到的那条
 * 一被登记，前一条的回复就再没人接手 —— 表现是 attach 成功、之后所有 session 命令一律
 * `timeout Runtime.addBinding` / `timeout Page.setBypassCSP`，日志里只剩「注入时机错过」。
 * 页面级 ws 没有 sessionId 这层，回复按 id 一一对上，这类竞态整个不存在（实测）。
 *
 * 注入时序（实测过的唯一可靠形态）：
 *   - CSP bypass 只对「bypass 之后创建的文档」生效；对当前文档无效。
 *   - 所以连上就 setBypassCSP，然后 addScriptToEvaluateOnNewDocument 把客户端注册进
 *     新文档，再把当前文档重载一次 —— 新文档带着 bypass 起来，客户端一开页就在，
 *     fetch/img 到 127.0.0.1:9327 都不拦。
 *   - 重载只对「刚启动的冷文档」做，且当前文档不是上一次修复产出的（防自触发循环）。
 *     老文档（用户在聊天）不动手，只挂「壁纸未加载 · 点此修复」胶囊，点一下走同一条路。
 */
import { appendFileSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildPayload, buildLegacyLoader, clientFile, readClient } from './inject-payload.mjs';
import { getUiLanguage } from './i18n.mjs';
import { rankCodexPages } from './lib/pages.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT_FILE = clientFile(HERE);
const LOG = join(HERE, '..', 'injector.log');
const APP_BASE = 'http://127.0.0.1:' + (process.env.CODEXP_WE_PORT || 9327);

const COLD_DOC_MS = 180000;        // 启动三分钟内的文档可以自动重载（不会打断长对话）
const REPAIR_COOLDOWN_MS = 300000; // 修过还是被拦 -> 五分钟内不再自动修
const MAX_AUTO_REPAIRS = 4;        // 单进程最多自动重载几次，兜底防循环
const RELOAD_READY_WAIT_MS = 6000; // 重载前最多等首屏导航落地的毫秒数
const BRIDGE = '__cwpeHost';       // 页面 -> 注入器的回传通道（胶囊点击）

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 原生态（零注入）闸门 ─────────────────────────────────────────────────────
// 用户切到原生后：客户端自己拆干净 + 注入器摘掉新文档脚本 / binding 并断开
// 全部 CDP 连接。宿主把原生态记在 data/native-mode.json（latch），下次启动
// 注入器先读它，原生就不连页面。恢复由 POST /cwpe/native {on:false} 触发：
// 宿主置 restore=true，注入器再接入时先把页面本地配置切回玻璃模式。
let nativeOn = false;
let nativeQuiesced = false;
let nativeBusy = false;
let restorePending = false;
let restoreEpoch = false;
const restoredTargets = new Set();

/** 把页面的本地配置从原生切回玻璃模式（恢复壁纸时由注入器在页面里执行）。 */
const RESTORE_EXPR = `(() => {
  // 先让页面里的上一代/休眠客户端彻底退场，并摘掉它的释放钩子：
  // 它的 flushCfgWrite 会把休眠前缓存的原生配置快照写回 localStorage，
  // 把刚切回的玻璃配置整份盖掉（恢复后又被弹回原生）。
  try { window.__CWPE_DISPOSE__?.(); } catch { /* ignore */ }
  try { window.__CWPE_DISPOSE__ = null; } catch { /* ignore */ }
  try {
    localStorage.removeItem('cwpe-native');
    const K = 'cwpe-config-v1';
    let c = {};
    try { c = JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch { c = {}; }
    c.cwpeMode = 'glass';
    c.cwpeWallpaper = true; c.glass = true; c.cwpeRadius = true;
    c.cwpeGlassPanels = true; c.cwpeGlassMsgs = true; c.cwpeGlassSidebar = true;
    c.cwpeGlassTitlebar = true; c.cwpeGlassComposer = true;
    localStorage.setItem(K, JSON.stringify(c));
    return 'ok';
  } catch { return 'err'; }
})()`;

const notifyRestoreDone = () => {
  restorePending = false;
  void fetch(`${APP_BASE}/cwpe/native`, {
    method: 'POST', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restoreDone: true }),
  }).catch(() => {});
};
/** 恢复请求：注入任何客户端代码之前，先把当前 target 的本地配置从原生切回玻璃模式。 */
async function ensureRestoreApplied(tag) {
  if (!restorePending || restoredTargets.has(curTargetId)) return true;
  if (!sock || sock.readyState !== 1) return false;
  const rr = await ev(RESTORE_EXPR, false, 5000);
  if (rr !== 'ok') { log(`恢复请求：切回配置失败（${String(rr).slice(0, 120)}）`); return false; }
  restoredTargets.add(curTargetId);
  log(`恢复请求：页面配置已切回玻璃模式（${tag}）`);
  return true;
}

async function fetchHostNative() {
  try {
    const r = await fetch(`${APP_BASE}/cwpe/native`, { cache: 'no-store', signal: AbortSignal.timeout(2000) });
    if (!r.ok) return null;
    const j = await r.json();
    return { on: j.on === true, restore: j.restore === true };
  } catch { return null; }
}

/** 摘掉所有窗口的新文档脚本 / binding，断开全部 CDP 连接；页面回到「没注入过」的状态。 */
async function quiesceNative(why) {
  if (nativeBusy) return;
  nativeBusy = true;
  try {
    const jobs = [];
    if (sock && sock.readyState === 1) {
      const id = scriptId;
      jobs.push((async () => {
        if (id) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 2500).catch(() => {});
        await send('Runtime.removeBinding', { name: BRIDGE }, 2500).catch(() => {});
        // removeBinding 后 Chromium 有时仍把 __cwpeHost 留在 window 上：补一刀删掉
        await send('Runtime.evaluate', { expression: "try{delete window.__cwpeHost}catch(e){}" }, 1500).catch(() => {});
      })());
    }
    for (const sat of satellites.values()) {
      if (sat.ws && sat.ws.readyState === 1) {
        const id = sat.scriptId;
        jobs.push((async () => {
          if (id) await satSend(sat, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 2500).catch(() => {});
          await satSend(sat, 'Runtime.removeBinding', { name: BRIDGE }, 2500).catch(() => {});
          await satSend(sat, 'Runtime.evaluate', { expression: "try{delete window.__cwpeHost}catch(e){}" }, 1500).catch(() => {});
        })());
      }
    }
    await Promise.allSettled(jobs);
    dropSock('native');
    for (const sat of satellites.values()) { try { sat.ws.close(); } catch { /* ignore */ } }
    satellites.clear();
    scriptId = null; scriptKey = '';
    liveScriptIds.clear();
    saveScriptStore({});
    nativeQuiesced = true;
    log(`原生模式（${why}）：已摘脚本 / 解绑 bridge / 断开全部 CDP，注入器静默`);
    // 静默期间把页面级账本清掉：恢复后按全新接入处理。
    firstAttach = true; autoRepairs = 0; lastRepairAt = 0; lastRepairDocBorn = 0;
    lastReloadAt = 0; lastRepairFailed = 0; injectFailStreak = 0;
  } finally { nativeBusy = false; }
}

/** 看宿主原生态；on=true 就拆，restore=true 就准备恢复（只在新一轮 restore 时置 pending）。 */
async function watchNative() {
  if (nativeBusy) return;
  const st = await fetchHostNative();
  if (!st) return;
  if (st.restore) {
    if (!restoreEpoch) {
      restoreEpoch = true;
      unquiesceNative('宿主恢复请求');
    }
    restorePending = true;
    return;
  }
  restoreEpoch = false;
  if (st.on) {
    if (!nativeOn) { nativeOn = true; }
    if (!nativeQuiesced) await quiesceNative('宿主原生态');
  } else if (nativeOn || nativeQuiesced) {
    unquiesceNative('宿主原生态已清');
  }
}

function unquiesceNative(why) {
  nativeOn = false; nativeQuiesced = false;
  closeChipConn();
  restoredTargets.clear();   // 新一轮恢复：每个 target 都要再切一次配置
  log(`${why}：恢复注入`);
}

// ── 原生模式下的返回入口 ─────────────────────────────────────────────────────
// 原生模式下客户端注入被摘掉、页面一重载就没有回玻璃的入口了。这里用一条独立的
// 轻量 CDP 连接只挂入口按钮的新文档脚本（不注入客户端、不碰页面配置），按钮与
// 玻璃模式的 .cwpe-entry 同一颗：右上 36×36 图标、同位、同悬停、同 tooltip，
// 只是全部内联样式（样式表已随客户端退场）。点击只 console.log 一个标记，注入器
// 收到后摘脚本、关连接，走正常恢复流程。
const NATIVE_CHIP_SRC = `(() => {
  try {
    const cur = document.querySelector('.cwpe-native-chip');
    if (cur && cur.__cwpeNativeChipWired) return;
    const ICON = '<svg class="Icon-X4VkKC" data-no-autosize="true" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><circle cx="5.7" cy="6.5" r="1.1"/><path d="M2.6 11.7l3-3 2.5 2.5 2.3-2.3 3 3"/></svg>';
    const zh = /^zh/i.test(navigator.language || 'zh');
    let anchor = null;
    const born = Date.now();
    const imp = (el, map) => { for (const k in map) el.style.setProperty(k, map[k], 'important'); return el; };
    const home = () => { const r = document.getElementById('root'); return r && r.isConnected ? r : (document.body || document.documentElement); };
    const headerEl = () => document.querySelector('[data-app-shell-titlebar="true"]') || document.querySelector('header.shell-header-controls');
    const headerAnchor = () => {
      const header = headerEl();
      if (!header) return null;
      const boxes = [];
      for (const el of header.querySelectorAll('[class*="capsule"]')) {
        if (el.classList.contains('cwpe-native-chip') || el.querySelector('.cwpe-native-chip')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 18) continue;
        if (r.top < 0 || r.top > 130) continue;
        if (r.right < innerWidth - 260 || r.right > innerWidth + 1) continue;
        if (!el.querySelector('button,[role="button"]') && !el.matches('button,[role="button"]')) continue;
        boxes.push(r);
      }
      boxes.sort((a, b) => b.right - a.right);
      let a = boxes[0];
      for (const r of boxes.slice(1)) {
        if (r.right >= a.left - 12 && r.left < a.left && Math.abs(r.top + r.bottom - a.top - a.bottom) < 10) a = r;
      }
      return a;
    };
    const headerClearLeft = (top, size, limit) => {
      let left = limit;
      const header = headerEl();
      if (!header) return left;
      const obs = [];
      for (const el of header.querySelectorAll('button, [role="button"], a[href], input, [role="status"]')) {
        if (el.closest('.cwpe-native-chip')) continue;
        const q = el.getBoundingClientRect();
        if (q.width < 16 || q.height < 16 || q.height > 60) continue;
        if (q.top >= top + size || q.bottom <= top) continue;
        obs.push(q);
      }
      for (const q of obs.sort((a, b) => b.right - a.right)) {
        if (q.right <= left - 4 || q.left >= left + size) continue;
        left = Math.max(8, Math.round(q.left - 6 - size));
      }
      return left;
    };
    const entryPos = () => {
      const size = 36;
      const head = headerAnchor();
      if (head) {
        const ht = Math.round((head.top + head.bottom) / 2 - size / 2);
        const hl = Math.max(8, headerClearLeft(ht, size, Math.round(head.left - 8 - size)));
        anchor = { right: innerWidth - hl, top: Math.max(4, Math.min(ht, innerHeight - size - 4)) };
      }
      if (anchor) return { left: Math.max(4, innerWidth - anchor.right), top: anchor.top };
      if (Date.now() - born < 6000) return null;
      const tb = document.querySelector('[data-app-shell-titlebar="true"]');
      const top = Math.max(40, Math.round((tb ? tb.getBoundingClientRect().bottom : 82) - 41));
      return { left: headerClearLeft(top, size, Math.max(4, innerWidth - size - 12)), top };
    };
    const place = (b) => {
      const p = entryPos();
      if (!p) { b.style.setProperty('visibility', 'hidden', 'important'); return; }
      b.style.removeProperty('visibility');
      if (b.dataset.px === String(p.left) && b.dataset.py === String(p.top)) {
        const m = b.getBoundingClientRect();
        const dx = Math.round(p.left - m.left), dy = Math.round(p.top - m.top);
        if (!dx && !dy) return;
        b.dataset.px = String(p.left + dx); b.dataset.py = String(p.top + dy);
        b.style.setProperty('left', (p.left + dx) + 'px', 'important');
        b.style.setProperty('top', (p.top + dy) + 'px', 'important');
        return;
      }
      b.dataset.px = String(p.left); b.dataset.py = String(p.top);
      b.style.setProperty('left', p.left + 'px', 'important');
      b.style.setProperty('top', p.top + 'px', 'important');
      const m = b.getBoundingClientRect();
      const dx = Math.round(p.left - m.left), dy = Math.round(p.top - m.top);
      if (dx || dy) {
        b.dataset.px = String(p.left + dx); b.dataset.py = String(p.top + dy);
        b.style.setProperty('left', (p.left + dx) + 'px', 'important');
        b.style.setProperty('top', (p.top + dy) + 'px', 'important');
      }
    };
    const add = () => {
      try {
        if (!document.body) return;
        let b = document.querySelector('.cwpe-native-chip');
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.className = 'cwpe-native-chip';
          b.setAttribute('aria-label', zh ? '壁纸' : 'Wallpaper');
          b.innerHTML = ICON;
          imp(b, {
            position: 'fixed', 'z-index': '2147483000', width: '36px', height: '36px', margin: '0', padding: '0',
            border: '0', 'border-radius': '8px', display: 'grid', 'place-items': 'center', background: 'transparent',
            color: 'inherit', cursor: 'pointer', outline: 'none', isolation: 'isolate', transition: 'background 100ms ease',
            '-webkit-app-region': 'no-drag',
          });
          const svg = b.querySelector('svg');
          if (svg) imp(svg, { width: '16px', height: '16px', display: 'block', position: 'relative', 'z-index': '1' });
          let tip = null, tipTimer = 0;
          const hideTip = () => { clearTimeout(tipTimer); if (tip) { tip.remove(); tip = null; } };
          const showTip = () => {
            clearTimeout(tipTimer);
            tipTimer = setTimeout(() => {
              if (!b.isConnected) return;
              const r = b.getBoundingClientRect();
              if (!r.width) return;
              if (!tip) {
                tip = document.createElement('div');
                tip.className = 'cwpe-native-chip-tip';
                tip.setAttribute('role', 'tooltip');
                tip.textContent = zh ? '壁纸' : 'Wallpaper';
                imp(tip, {
                  position: 'fixed', 'z-index': '2147483000', 'pointer-events': 'none', background: 'rgb(31,31,31)',
                  color: '#fff', 'border-radius': '16px', padding: '6px 12px', 'font-size': '14px', 'line-height': '18px',
                  'font-weight': '430', 'white-space': 'nowrap', 'box-shadow': '0 8px 18px rgba(15,23,42,.2)',
                  opacity: '0', transform: 'translateY(-2px)', transition: 'opacity 120ms ease, transform 120ms ease',
                });
                document.body.appendChild(tip);
              }
              const tw = tip.offsetWidth, th = tip.offsetHeight;
              let left = Math.round(r.left + r.width / 2 - tw / 2);
              let top = Math.round(r.bottom + 2);
              left = Math.max(8, Math.min(left, innerWidth - tw - 8));
              if (top + th > innerHeight - 8) top = Math.round(r.top - th - 2);
              tip.style.setProperty('left', left + 'px', 'important');
              tip.style.setProperty('top', top + 'px', 'important');
              tip.style.setProperty('opacity', '1', 'important');
              tip.style.setProperty('transform', 'none', 'important');
            }, 280);
          };
          b.onpointerenter = () => { b.style.setProperty('background', 'rgba(31,31,31,.08)', 'important'); showTip(); };
          b.onpointerleave = () => { b.style.setProperty('background', 'transparent', 'important'); hideTip(); };
          b.onpointerdown = hideTip;
          b.onfocus = showTip;
          b.onblur = hideTip;
          b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); hideTip(); try { console.log('cwpe-native-chip-restore'); } catch {} };
          home().appendChild(b);
        }
        if (b.__cwpeNativeChipWired) return;
        b.__cwpeNativeChipWired = true;
        place(b);
        const tick = () => {
          if (!b.isConnected) {
            // 客户端已回来（玻璃模式）→ 入口交给它，自己退场；否则多半是首屏
            // 清理扫掉了还没进 #root 的按钮，挂回根节点继续待命。
            if (document.documentElement.getAttribute('data-cwpe-client')) { clearInterval(pid); window.removeEventListener('resize', tick); hideTip(); return; }
            const h0 = home();
            if (h0) { h0.appendChild(b); place(b); }
            return;
          }
          const h = home();
          if (h && b.parentElement !== h) h.appendChild(b);
          if (!document.hidden) place(b);
        };
        window.addEventListener('resize', tick);
        const pid = setInterval(tick, 1000);
      } catch {}
    };
    if (document.body) add();
    else document.addEventListener('DOMContentLoaded', add, { once: true });
  } catch {}
})()`;

let chipConn = null;

function chipRpc(conn, method, params = {}, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const id = ++conn.seq;
    const timer = setTimeout(() => {
      if (conn.waiters.has(id)) { conn.waiters.delete(id); reject(new Error('chip timeout ' + method)); }
    }, timeoutMs);
    timer.unref?.();
    const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
    conn.waiters.set(id, { resolve: done(resolve), reject: done(reject) });
    try { conn.ws.send(JSON.stringify({ id, method, params })); }
    catch (e) { conn.waiters.delete(id); clearTimeout(timer); reject(e); }
  });
}

function closeChipConn() {
  const c = chipConn;
  chipConn = null;
  if (!c) return;
  try { c.ws.close(); } catch { /* ignore */ }
  c.waiters.forEach((w) => { try { w.reject(new Error('chip closed')); } catch { /* ignore */ } });
  c.waiters.clear();
}

async function openChipConn() {
  if (chipConn && chipConn.ws.readyState === 1) return true;
  const pages = await listPages();
  const page = pages[0];
  if (!page || !page.webSocketDebuggerUrl) return false;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const opened = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 3000);
    ws.onopen = () => { clearTimeout(t); resolve(true); };
    ws.onerror = () => { clearTimeout(t); resolve(false); };
  });
  if (!opened) { try { ws.close(); } catch { /* ignore */ } return false; }
  const c = { ws, seq: 0, waiters: new Map(), scriptId: null };
  chipConn = c;
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && c.waiters.has(m.id)) {
      const w = c.waiters.get(m.id); c.waiters.delete(m.id);
      if (m.error) w.reject(new Error(JSON.stringify(m.error))); else w.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      const args = (m.params && m.params.args) || [];
      if (args.some((a) => a && a.value === 'cwpe-native-chip-restore')) void requestNativeRestoreFromChip();
    }
  };
  ws.onclose = () => {
    if (chipConn === c) chipConn = null;
    c.waiters.forEach((w) => { try { w.reject(new Error('chip closed')); } catch { /* ignore */ } });
    c.waiters.clear();
  };
  await chipRpc(c, 'Page.enable', {}, 3000).catch(() => {});
  await chipRpc(c, 'Runtime.enable', {}, 3000).catch(() => {});
  const r = await chipRpc(c, 'Page.addScriptToEvaluateOnNewDocument', { source: NATIVE_CHIP_SRC }, 4000).catch(() => null);
  c.scriptId = (r && r.identifier) || null;
  await chipRpc(c, 'Runtime.evaluate', { expression: NATIVE_CHIP_SRC, returnByValue: true }, 3000).catch(() => {});
  return true;
}

async function nativeChipTick() {
  if (!nativeOn) { closeChipConn(); return; }
  if (chipConn && chipConn.ws.readyState === 1) return;
  closeChipConn();
  await openChipConn();
}

async function requestNativeRestoreFromChip() {
  log('原生胶囊：恢复壁纸请求');
  const c = chipConn;
  chipConn = null;
  if (c) {
    if (c.scriptId) await chipRpc(c, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: c.scriptId }, 1500).catch(() => {});
    try { c.ws.close(); } catch { /* ignore */ }
    c.waiters.forEach((w) => { try { w.reject(new Error('chip closed')); } catch { /* ignore */ } });
    c.waiters.clear();
  }
  restorePending = true; restoreEpoch = true;
  unquiesceNative('原生胶囊点击');
  try {
    await fetch(`${APP_BASE}/cwpe/native`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":false}',
      signal: AbortSignal.timeout(2000),
    });
  } catch { /* ignore */ }
}

setInterval(() => { void watchNative(); }, 1200);

/** 单实例：同一个 injector.mjs 只留一个进程。
 *  宿主看护和 standalone 心跳看护会各自拉起注入器，多出来的实例同时连页面、
 *  同时重载，会把 Codex 启动导航打断（ERR_ABORTED，表现为启动报错）。 */
function killSiblingInjectors() {
  try {
    const self = fileURLToPath(import.meta.url);
    const cmd = `$self='${self.replace(/'/g, "''")}'; `
      + `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | `
      + `Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -and $_.CommandLine.IndexOf($self) -ge 0 } | `
      + `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const killed = String(out || '').trim().split(/\s+/).filter(Boolean);
    if (killed.length) log(`发现重复注入器 pid=${killed.join(',')}，已结束，只保留本进程 ${process.pid}`);
  } catch { /* 查询失败就照常跑 */ }
}
killSiblingInjectors();
const short = (u) => String(u || '').slice(0, 40);

function log(m) {
  const line = `${new Date().toISOString()} ${m}`;
  try { appendFileSync(LOG, line + '\n'); } catch { /* ignore */ }
  console.log(line);
}

// 端口固定 9229：Codex++ 和 launch-codex.mjs 都用这个。
function debugPort() {
  const env = Number(process.env.CODEXP_CDP_PORT);
  return Number.isInteger(env) && env > 0 ? env : 9229;
}

// 哪些页面算「Codex 主界面」。原版 / 第三方供应商 / 虚拟账号 / 保留账号四种模式
// 下渲染进程都是 Codex 自己的 Electron 壳，但壳的来源不一定只有 app:// 一种：
// 老版本和部分打包是 file://，Codex++ 的插件市场/内嵌页在 https://localhost。
// 壁纸注入只依赖 CDP（Runtime.evaluate / addScript / setBypassCSP），跟 URL scheme 无关，
// 所以这里不按 scheme 排除，只排除 devtools / 扩展 / data: 这些不可能承载主界面的页。
const isCodexPage = (u) => {
  if (typeof u !== 'string' || !u) return false;
  if (/^(devtools:|chrome-extension:|chrome:|about:|data:|blob:)/i.test(u)) return false;
  return /^(app:\/\/|file:\/\/|https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/)/i.test(u);
};

// ── 注入载荷 ─────────────────────────────────────────────────────────────────
// 源码跟着文件走：改了 wallpaper-page.js 就自动换代，不用重启注入器。
let payloadCache = { key: 'init', code: '', mode: 'legacy', size: 0 };

function clientPayload() {
  const lang = getUiLanguage();
  let st = null;
  try { st = statSync(CLIENT_FILE); } catch { st = null; }
  if (!st) {
    const missingKey = 'missing:' + lang;
    if (payloadCache.key !== missingKey) {
      payloadCache = { key: missingKey, lang, code: buildLegacyLoader(APP_BASE, lang), mode: 'legacy', size: 0 };
      log('读不到 wallpaper-page.js -> 退回页面内 fetch 加载器');
    }
    return payloadCache;
  }
  const key = `${st.size}:${Math.round(st.mtimeMs)}:${lang}`;
  if (payloadCache.key === key) return payloadCache;
  try {
    const src = readClient(CLIENT_FILE);
    const code = buildPayload(src, { assetKey: key, lang });
    new vm.Script(code);   // 语法自检：带语法错的载荷会整个静默失效
    payloadCache = { key, lang, code, mode: 'inline', size: src.length };
    log(`客户端源码就绪：inline ${src.length}B（${lang}）`);
  } catch (err) {
    payloadCache = { key, lang, code: buildLegacyLoader(APP_BASE, lang), mode: 'legacy', size: 0 };
    log(`客户端源码不可用（${err.message}）-> 退回页面内 fetch 加载器`);
  }
  return payloadCache;
}

// ── 页面状态 ─────────────────────────────────────────────────────────────────
const STATE_EXPR = `(() => {
  const booted = !!window.__CWPE_BOOTED__ || (!!document.getElementById('cwpe-style') && !!document.querySelector('.cwpe-entry'));
  const healthy = booted && !window.__CWPE_CSP_BLOCKED__;
  const text = healthy ? '' : document.body?.innerText || '';
  return JSON.stringify({
  booted,
  bridge: typeof window.__cwpeHost,
  key: window.__CWPE_ASSET_KEY__ || document.documentElement?.getAttribute('data-cwpe-client') || '',
  blocked: window.__CWPE_CSP_BLOCKED__ === true,
  chip: !!document.querySelector('.cwpe-csp-chip'),
  error: window.__CWPE_INJECT_ERROR__ || '',
  ready: document.readyState,
  ageMs: Math.max(0, Math.round(Date.now() - (performance.timeOrigin || Date.now()))),
  docBornAt: Math.round(performance.timeOrigin || Date.now()),
  // 应用级错误页（「ChatGPT 遇到了问题 / 未能加载账户信息」）：账号模式不匹配、登录态半死时出现。
  // 这种页重载一百次也没用，别耗自动修复次数，只挂胶囊等用户处理账号。
  errPage: /(遇到了问题|未能加载|无法加载|Something went wrong|failed to load)/i.test(text),
  // 冷文档 = 还没渲染出内容。别只看 #root：Codex 各版本/各模式的挂载节点不一定是 #root，
  // 一旦取不到就一直算“冷”，自动修复会在 4 次后彻底放弃，表现就是某些模式下永远只有胶囊。
  cold: !healthy && (document.readyState !== 'complete' || text.replace(/\\s+/g, '').length < 20),
  draftLen: healthy ? 0 : (() => {
    const a = document.activeElement;
    if (!a) return 0;
    if (a.isContentEditable) return String(a.innerText || '').trim().length;
    if (/^(INPUT|TEXTAREA)$/.test(a.tagName)) return String(a.value || '').trim().length;
    return 0;
  })(),
  title: document.title || ''
  });
})()`;

const FETCH_PROBE_EXPR = `(async () => {
  try {
    const r = await fetch(${JSON.stringify(APP_BASE + '/wallpaper-engine/inventory')} + '?_=' + Date.now(), { cache: 'no-store' });
    return r.ok ? 'ok' : 'http ' + r.status;
  } catch (e) { return 'blocked'; }
})()`;

// ── 一条页面 ws ──────────────────────────────────────────────────────────────
let sock = null;
let sockUrl = '';
let seq = 0;
const waiters = new Map();
let scriptId = null;       // addScriptToEvaluateOnNewDocument 的 identifier
let scriptKey = '';
let lastReloadAt = 0;
let lastRepairAt = 0;      // 上次「bypass + 重载」的时间戳
let lastRepairFailed = 0;  // 上次「重载了但照样被拦」的时间戳
let lastRepairDocBorn = 0; // 上次重载「造出来的」那个文档的 bornAt
let lastSwapAt = 0;        // 上次「就地换客户端」的时间戳
let curTargetId = '';      // 当前连着的 CDP target（Codex 换实例就会变）
let firstAttach = false;   // 这个 target 的第一次接入 = 用户刚点开 Codex
let autoRepairs = 0;
let injectFailStreak = 0;
let hostOk = false;
let lastBlockedNote = '';
let loadingSince = 0;      // 最近一次 loadEventFired 的时间戳

function send(method, params = {}, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (!sock || sock.readyState !== 1) { reject(new Error('no page ws')); return; }
    const id = ++seq;
    const timer = setTimeout(() => {
      if (waiters.has(id)) { waiters.delete(id); reject(new Error('timeout ' + method)); }
    }, timeoutMs);
    const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
    waiters.set(id, { resolve: done(resolve), reject: done(reject) });
    try { sock.send(JSON.stringify({ id, method, params })); }
    catch (err) { waiters.delete(id); clearTimeout(timer); reject(err); }
  });
}

async function ev(expression, awaitPromise = false, timeoutMs = 8000) {
  try {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, timeoutMs);
    if (r && r.exceptionDetails) {
      const ex = r.exceptionDetails;
      return 'EXC ' + String((ex.exception && (ex.exception.description || ex.exception.value)) || ex.text || '');
    }
    return r && r.result ? r.result.value : undefined;
  } catch (err) { return 'ERR ' + err.message; }
}

async function readState() {
  const raw = await ev(STATE_EXPR, false, 5000);
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function listPages() {
  try {
    const res = await fetch(`http://127.0.0.1:${debugPort()}/json/list`, { signal: AbortSignal.timeout(1500) });
    const list = await res.json();
    // /json/list 的字段叫 id，ws 地址在 webSocketDebuggerUrl（直接连它，不用 attachToTarget）。
    // 主窗排序在 lib/pages.mjs：虚拟账号模式下会多开 detached-window 之类，不能盲取 [0]。
    return rankCodexPages((list || []).filter((t) => isCodexPage(t && t.url)));
  } catch { return []; }
}

function dropSock(why) {
  const s = sock;
  sock = null; sockUrl = ''; scriptId = null; scriptKey = '';
  waiters.forEach((w) => { try { w.reject(new Error('closed: ' + why)); } catch { /* ignore */ } });
  waiters.clear();
  try { s && s.close(); } catch { /* ignore */ }
}

async function injectNow(tag) {
  if (nativeOn) { log(`${tag} 跳过：原生态（不注入）`); return false; }
  if (!(await ensureRestoreApplied(tag))) return false;
  const p = clientPayload();
  const legacy = p.mode === 'legacy';
  const out = await ev(p.code, legacy, legacy ? 25000 : 12000);
  const text = String(out ?? '');
  if (text.startsWith('EXC ') || text.startsWith('ERR ')) {
    log(`${tag} 失败：${text.slice(0, 160)}`);
    return false;
  }
  log(`${tag} -> ${p.mode}${text ? ' ' + text.slice(0, 40) : ''}`);
  if (restorePending) notifyRestoreDone();
  return true;
}

/**
 * 页面还好好活着时换客户端：就地重注，绝不重载页面。
 * Codex 的渲染器重载后会重新向宿主等启动握手（appServices.startup.whenReady），
 * 这一步在已有窗口里经常迟迟不回，主界面就卡在启动图形上，只能重启 Codex。
 * 已加载的文档里旧客户端有释放钩子，重注就是一次干净的换班。
 */
async function swapClient(why, prevKey) {
  const p = clientPayload();
  const want = (p && p.key) || '';
  lastSwapAt = Date.now();
  log(`客户端已更新（页面 ${prevKey || '无 key'} -> 磁盘 ${want}）：就地换新，不重载页面（${why}）`);
  const ok = await injectNow('客户端就地换新');
  if (!ok) return false;
  const st = await waitReady(8000) || await readState();
  const good = !!(st && st.booted && !st.blocked && (!want || st.key === want));
  if (good) log(`客户端换新完成：页面 ${st.key || '?'}（未重载页面）`);
  else log(`客户端换新后状态异常：${JSON.stringify(st || {}).slice(0, 160)}`);
  return good;
}

async function installBridge() {
  try { await send('Runtime.addBinding', { name: BRIDGE }, 4000); return true; }
  catch (err) { log(`binding 注册失败：${err.message}`); return false; }
}

/**
 * 新文档脚本的登记表。CDP 的 addScriptToEvaluateOnNewDocument 挂在 target 上，
 * 进程重启后 identifier 就丢了，旧脚本却还在 —— 下次重载会跑两代客户端，
 * 入口被互相摘来摘去（看见的就是闪）。所以把 id 落到磁盘，重连时先摘旧的。
 */
const SCRIPT_STORE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'document-scripts.json');
const liveScriptIds = new Set();   // 本进程自己登记、还在用的那几份

function readScriptStore() {
  try { const o = JSON.parse(readFileSync(SCRIPT_STORE, 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
function saveScriptStore(obj) {
  try { mkdirSync(dirname(SCRIPT_STORE), { recursive: true }); writeFileSync(SCRIPT_STORE, JSON.stringify(obj), 'utf8'); } catch { /* ignore */ }
}
async function dropStaleScripts(targetId) {
  if (!targetId) return;
  const store = readScriptStore();
  const ids = Array.isArray(store[targetId]) ? store[targetId] : [];
  const stale = ids.filter((id) => !liveScriptIds.has(id));
  for (const id of stale) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 3000).catch(() => {});
  if (stale.length) log(`摘掉 ${stale.length} 份上代遗留的新文档脚本`);
  const keep = ids.filter((id) => liveScriptIds.has(id));
  if (keep.length) store[targetId] = keep; else delete store[targetId];
  saveScriptStore(store);
}
function rememberScript(targetId, id) {
  if (!targetId || !id) return;
  liveScriptIds.add(id);
  const store = readScriptStore();
  const ids = Array.isArray(store[targetId]) ? store[targetId] : [];
  if (!ids.includes(id)) ids.push(id);
  store[targetId] = ids;
  saveScriptStore(store);
}

/** 新文档脚本：换源码就换一份，旧的先摘掉，避免同文档跑两遍。 */
async function ensureDocumentScript() {
  const p = clientPayload();
  if (scriptId && scriptKey === p.key) return true;
  if (scriptId) {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }, 4000).catch(() => {});
    liveScriptIds.delete(scriptId);
    scriptId = null;
  }
  try {
    const r = await send('Page.addScriptToEvaluateOnNewDocument', { source: p.code }, 8000);
    scriptId = (r && r.identifier) || '1';
    scriptKey = p.key;
    rememberScript(curTargetId, scriptId);
    return true;
  } catch (err) {
    log(`注册新文档脚本失败：${err.message}`);
    return false;
  }
}

/** 等当前文档就绪（不重载）。 */
async function waitReady(ms = 12000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const st = await readState();
    if (st && st.ready === 'complete' && !st.cold) return st;
    await sleep(400);
  }
  return null;
}

/**
 * 重载前必须等首屏导航落地：文档还在 loading 时 Page.reload 会把
 * app://-/index.html?restoreLastRoute=1 的首次导航打断（ERR_ABORTED），
 * Codex 回退到兜底页甚至启动失败。最多等 ms，超时就放弃这一轮。
 */
async function waitDocumentComplete(ms = RELOAD_READY_WAIT_MS) {
  let rs = '';
  const until = Date.now() + ms;
  for (;;) {
    rs = String(await ev('document.readyState', false, 3000) || '');
    if (rs === 'complete') return { ok: true, rs };
    if (Date.now() >= until) return { ok: false, rs: rs || 'unknown' };
    await sleep(250);
  }
}

/**
 * 唯一 100% 的修法：先 bypass，再重载。bypass 只对之后创建的文档生效，
 * 所以顺序不能反。重载后必须等新文档真的落地（timeOrigin 变了）再验收，
 * 否则读到的是旧文档的 blocked —— 拿这个假信号再重载就成死循环了。
 */
async function repairReload(why, { docBornAt = 0, force = false } = {}) {
  if (nativeOn) return false;
  if (restorePending) return false;
  // 主界面正常（客户端已在、没被 CSP 挡）时没有要修的东西：重载 Codex 渲染器有风险
  // —— 渲染器重载后要重新等宿主启动握手，迟迟不回就卡在启动图形上，只能重启 Codex。
  const now = await readState().catch(() => null);
  if (now && now.booted && !now.blocked) {
    log(`跳过重载（${why}）：页面主界面正常（客户端已在），重载会打断宿主启动握手`);
    return false;
  }
  if (Date.now() - lastReloadAt < 8000) return false;
  if (!force) {
    // 防自触发：只对「我们刚重载出来的那个文档」死心 —— 用 bornAt 精确比对。
    // 别拿时间先后猜：Codex 换实例时新文档必然比上一轮修复晚，用时间比会把
    // 「新实例的冷文档」误判成「bypass 没罩住」，于是该修的不修，只剩胶囊。
    if (docBornAt && docBornAt === lastRepairDocBorn) {
      if (Date.now() - lastRepairFailed > REPAIR_COOLDOWN_MS) {
        lastRepairFailed = Date.now();
        log(`上次重载出来的文档仍被拦（age=${Math.round((Date.now() - docBornAt) / 1000)}s）：停止自动重载 5 分钟，只留胶囊`);
      }
      return false;
    }
    if (autoRepairs >= MAX_AUTO_REPAIRS) {
      log(`自动重载已达上限（${autoRepairs} 次），改为只挂胶囊`);
      return false;
    }
  }
  const ready = await waitDocumentComplete();
  if (!ready.ok) {
    log(`跳过重载（${why}）：首屏仍在加载 readyState=${ready.rs}，交给下一轮探测`);
    return false;
  }
  lastReloadAt = Date.now();
  lastRepairAt = Date.now();
  if (!force) autoRepairs++;

  let bypassed = false;
  try { await send('Page.setBypassCSP', { enabled: true }, 4000); bypassed = true; }
  catch (err) { log(`修复前开 bypass 失败（照试重载）：${err.message}`); }

  try { await sleep(350); await send('Page.reload', { ignoreCache: false }, 8000); }
  catch (err) { log(`修复重载失败：${err.message}`); return false; }
  log(`已重载修复（${why}，bypass=${bypassed}）`);

  const before = docBornAt || 0;
  const deadline = Date.now() + 20000;
  let bornNow = before;
  while (Date.now() < deadline) {
    await sleep(500);
    const n = Number(await ev('Math.round(performance.timeOrigin || 0)', false, 4000));
    if (Number.isFinite(n) && n > 0) {
      bornNow = n;
      if (n !== before) break;
    }
  }
  await sleep(1200);
  lastRepairDocBorn = bornNow;
  const net = String(await ev(FETCH_PROBE_EXPR, true, 8000)).slice(0, 40);
  if (net === 'ok') {
    lastRepairFailed = 0;
    log(`修复结果：新文档已能连到宿主（born ${Math.round((Date.now() - bornNow) / 1000)}s 前）`);
    return true;
  }
  lastRepairFailed = Date.now();
  log(`修复结果：页面 fetch 仍是 ${net} —— bypass 对这个文档无效，进入 5 分钟冷却`);
  return false;
}

// 登录 / 授权页判定：只认「真有登录表单」这一条，不看 title、也不靠「有没有导航」。
// 1) Codex 的 document.title 是当前会话标题，聊过「连接我的 GitHub 账号」之后标题就长这样；
// 2) 第三方供应商 / 保留账号模式下首屏可能是供应商向导、空项目页，本来就没有 nav，
//    用「没 nav + 出现登录字样」判会把正常页面误判成登录页，从此不再自动修复。
// 判据收敛成唯一的硬信号：可见的密码输入框。登录页一定有，聊天页/向导页一定没有。
const LOGIN_PROBE = `(() => {
  const pw = Array.from(document.querySelectorAll('input[type="password"]'))
    .some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  return JSON.stringify({ pw, href: location.href.slice(0, 80), title: (document.title || '').slice(0, 40) });
})()`;

async function isLoginView() {
  const r = await send('Runtime.evaluate', { expression: LOGIN_PROBE, returnByValue: true }, 4000).catch(() => null);
  const v = r && r.result && r.result.value;
  if (!v) return false;
  try { return JSON.parse(v).pw === true; } catch { return false; }
}

/** 连上（或换到新 target）之后的第一轮准备。 */
async function prepare() {
  await send('Page.enable', {}, 4000).catch(() => {});
  await send('Page.setLifecycleEventsEnabled', { enabled: true }, 4000).catch(() => {});
  // 恢复请求：先把页面本地配置从原生切回玻璃（确认落盘），再走正常注入。
  let restoredNow = false;
  if (restorePending && !restoredTargets.has(curTargetId)) {
    restoredNow = await ensureRestoreApplied('prepare');
    if (!restoredNow) return;
  }
  // bypass 先设：之后这个 target 的任何导航都会带着它，重载后的新文档才干净。
  const bypassed = await send('Page.setBypassCSP', { enabled: true }, 4000).then(() => true).catch((err) => {
    log(`CSP bypass 失败：${err.message}`);
    return false;
  });
  await installBridge();
  await ensureDocumentScript();

  // 冷启动快速通道：刚连上时文档还在加载（没有客户端、没在打字），
  // 不等它 complete、也不做一遍注定被 CSP 拦掉的 inline 注入 ——
  // 直接 bypass + 重载，新文档带着 bypass 和文档脚本一次到位。
  const quick = await readState();
  if (!restoredNow && quick && !quick.booted && !quick.blocked && !quick.draftLen && quick.ageMs < COLD_DOC_MS) {
    if (await repairReload(`冷启动直载 age=${quick.ageMs}ms`, { docBornAt: quick.docBornAt })) return;
  }

  const st = await waitReady(15000) || await readState();
  if (!st) { log('页面状态读不到（文档还在导航），交给探测循环'); return; }
  if (st.booted && !st.blocked) {
    // 客户端换了（升级插件、改模板）：老客户端一直活着就不会重注，改了半天看不到效果。
    // 就地换新，不重载：重载 Codex 渲染器会让启动握手卡住，主界面不显示（更新后必现的那个）。
    const want = clientPayload().key;
    if (want && st.key !== want) {
      await swapClient('更新后首轮准备', st.key);
      return;
    }
    log(`客户端已在（bypass=${bypassed}）`);
    if (restorePending) notifyRestoreDone();
    return;
  }

  // 登录 / 授权页：Codex 掉登录态（虚拟账号模式没接上、或证书参数丢了）时出现。
  // 这种页面只就地注入，不自动重载 —— 重载会把登录跳转打断，用户看到的是一遍遍刷新。
  if (await isLoginView()) {
    await injectNow('登录页就地注入');
    log(`登录页（${short(st.title)}）：不自动重载，等登录态恢复后再接管`);
    return;
  }

  // 应用级错误页（账号模式不匹配 / 供应商没接上 / 宿主刚好在重启）：重载不会自愈，
  // 只会打断页面。就地注入 + 胶囊，把自动修复次数留给真正的 CSP 拦。
  if (st.errPage) {
    await injectNow('错误页就地注入');
    log(`页面停在应用级错误页（${short(st.title)}）：不自动重载，只挂胶囊`);
    return;
  }

  // 第一次接到这个 target（= 用户刚点开 Codex）且已经被拦：直接重载，不等打字判定。
  // Codex 的输入框默认就是 contenteditable 且常驻焦点，按「有没有焦点」判打字永远为真，
  // 自动修复就永远不触发 —— 这是重启后壁纸不出现的真根因。刚开 App 时草稿必然为空。
  if (st.blocked && firstAttach && !st.draftLen) {
    if (await repairReload(`首次接入就被拦 age=${st.ageMs}ms`, { docBornAt: st.docBornAt, force: true })) return;
  }

  // 冷文档（Codex 刚起来 / 页面刚建）：bypass + 重载，几秒后壁纸自己出来。
  // 用户正在输入框里打字时绝不重载：宁可留胶囊让他自己点。
  if (!restoredNow && st.docBornAt && st.ageMs < COLD_DOC_MS && (st.cold || st.blocked) && !st.draftLen) {
    await injectNow('启动冷文档');
    if (await repairReload(`冷文档 age=${st.ageMs}ms`, { docBornAt: st.docBornAt })) return;
  }
  await injectNow('page ready');
  if (restoredNow) {
    restorePending = false;
    void fetch(`${APP_BASE}/cwpe/native`, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restoreDone: true }),
    }).catch(() => {});
    log('恢复请求：注入完成（不重载页面）');
    return;
  }
  // 就地注入跑在「没 bypass 的老文档」里：客户端 booted 了，但它去拉宿主会被 CSP 拦。
  // 等它真拉一次再判，别把修复推迟到 15 秒后的探测轮。
  const after = await sleep(1200).then(() => readState()).catch(() => null);
  if (!restoredNow && after && after.blocked && after.ageMs < COLD_DOC_MS && !after.draftLen) {
    if (await repairReload(`注入后被拦 age=${after.ageMs}ms`, { docBornAt: after.docBornAt })) return;
  }
  if (st.blocked) log(`这个文档已被 CSP 挡住（${short(st.title) || 'app://'}）：胶囊已挂出，点一下即修复`);
  log(`prepared bypass=${bypassed} blocked=${!!st.blocked} booted=${st.booted}`);
}

// 连接是单飞的：探测循环和连接看护会同时进 openPage，各连一条 ws 会让
// prepare 跑两遍（日志里出现成对的 connected / 客户端已在），还会互相把 sock 顶掉。
let opening = null;

function openPage() {
  if (!opening) opening = openPageOnce().finally(() => { opening = null; });
  return opening;
}

async function openPageOnce() {
  if (nativeOn) return false;
  const pages = await listPages();
  const page = pages[0];
  if (!page || !page.webSocketDebuggerUrl) return false;
  if (sock && sock.readyState === 1 && sockUrl === page.webSocketDebuggerUrl) return true;
  dropSock('retarget');

  const s = new WebSocket(page.webSocketDebuggerUrl);
  const opened = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 3000);
    s.onopen = () => { clearTimeout(timer); resolve(true); };
    s.onerror = () => { clearTimeout(timer); resolve(false); };
  });
  if (!opened) { try { s.close(); } catch { /* ignore */ } return false; }

  sock = s; sockUrl = page.webSocketDebuggerUrl;
  s.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && waiters.has(m.id)) {
      const w = waiters.get(m.id);
      waiters.delete(m.id);
      m.error ? w.reject(new Error(JSON.stringify(m.error))) : w.resolve(m.result);
      return;
    }
    if (m.method === 'Page.loadEventFired') {
      if (nativeOn) return;
      if (restorePending && !restoredTargets.has(curTargetId)) return;
      loadingSince = Date.now();
      // binding 不跨导航存活；新文档脚本是 target 级的，导航后仍在。
      installBridge().then(() => ensureDocumentScript()).catch(() => {});
      // 新文档如果没吃到新文档脚本（极少见），这里补一次就地注入。
      readState().then((st) => {
        if (st && !st.booted && Date.now() - loadingSince < 30000) injectNow('load 兜底');
      }).catch(() => {});
    }
    // 页面里点了胶囊「修复」：先 bypass 再重载，这条是 100% 生效的那条路。
    if (m.method === 'Runtime.bindingCalled' && m.params && m.params.name === BRIDGE) {
      let msg = null;
      try { msg = JSON.parse(String(m.params.payload || '')); } catch { /* raw */ }
      const kind = (msg && msg.t) || 'unknown';
      if (kind === 'repair') {
        log('页面请求修复（胶囊）-> bypass + 重载');
        repairReload('用户点胶囊', { force: true }).catch((err) => log(`修复失败：${err.message}`));
      } else if (kind === 'native') {
        if (msg.on !== false) {
          nativeOn = true;
          // 页面自己也会 POST 一次，但页面可能被 CSP 挡住 fetch；注入器这边兜底写 latch。
          void fetch(`${APP_BASE}/cwpe/native`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}',
          }).catch(() => {});
          log('页面请求原生（一键原生）-> 摘脚本 / 解绑 / 断开 CDP');
          void quiesceNative('页面请求原生');
        } else {
          unquiesceNative('页面请求恢复');
        }
      }
    }
  };
  s.onclose = () => { if (sock === s) { sock = null; sockUrl = ''; log('page ws closed; reconnect later'); } };
  s.onerror = () => { /* close handler takes over */ };
  if (page.id !== curTargetId) {
    // 换了 target = Codex 换了实例：上一实例的修复账本全部作废，否则新实例的冷文档
    // 会被当成「bypass 没罩住」而放弃修复。
    curTargetId = page.id;
    firstAttach = true;
    autoRepairs = 0; lastRepairAt = 0; lastRepairDocBorn = 0; lastReloadAt = 0; lastRepairFailed = 0;
  }
  log(`connected page ${short(page.url)} (${page.id.slice(0, 8)})`);

  await send('Page.enable', {}, 4000).catch(() => {});
  await dropStaleScripts(curTargetId).catch((err) => log(`清旧脚本失败：${err.message}`));
  prepare().catch((err) => log(`prepare 失败：${err.message}`));
  return true;
}

// ── 多窗口：主连接只管排第一的页面，其余 Codex 窗口（「新建窗口」）各挂一条轻量连接 ──
const satellites = new Map();   // wsUrl -> { ws, url, targetId, waiters, counter, scriptId, scriptKey }

function satSend(sat, method, params = {}, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    if (!sat.ws || sat.ws.readyState !== 1) { reject(new Error('satellite closed')); return; }
    const id = ++sat.counter;
    const timer = setTimeout(() => {
      if (sat.waiters.has(id)) { sat.waiters.delete(id); reject(new Error('satellite timeout ' + method)); }
    }, timeoutMs);
    const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
    sat.waiters.set(id, { resolve: done(resolve), reject: done(reject) });
    try { sat.ws.send(JSON.stringify({ id, method, params })); }
    catch (err) { sat.waiters.delete(id); clearTimeout(timer); reject(err); }
  });
}

async function satEval(sat, expression, timeoutMs = 8000) {
  try {
    const r = await satSend(sat, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (r && r.exceptionDetails) return 'EXC ' + String(r.exceptionDetails.text || '');
    return r && r.result ? r.result.value : undefined;
  } catch (err) { return 'ERR ' + err.message; }
}

async function satState(sat) {
  const raw = await satEval(sat, STATE_EXPR, 5000);
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function satInstall(sat) {
  const p = clientPayload();
  await satSend(sat, 'Page.enable', {}, 4000).catch(() => {});
  await satSend(sat, 'Page.setBypassCSP', { enabled: true }, 4000).catch(() => {});
  await satSend(sat, 'Runtime.addBinding', { name: BRIDGE }, 4000).catch(() => {});
  try {
    const r = await satSend(sat, 'Page.addScriptToEvaluateOnNewDocument', { source: p.code }, 8000);
    sat.scriptId = (r && r.identifier) || '';
    sat.scriptKey = p.key;
  } catch (err) { log(`satellite 新文档脚本失败：${err.message}`); }
}

async function satinate(sat) {
  let restoredNow = false;
  if (restorePending && !restoredTargets.has(sat.targetId)) {
    await satEval(sat, RESTORE_EXPR, 5000);
    restoredTargets.add(sat.targetId);
    restoredNow = true;
    log(`恢复请求：satellite 配置已切回玻璃模式 ${short(sat.url)}`);
  }
  await satInstall(sat);
  if (restoredNow) {
    const p0 = clientPayload();
    const out = await satEval(sat, p0.code, p0.mode === 'legacy' ? 25000 : 12000);
    const t = String(out ?? '');
    log(t.startsWith('EXC ') || t.startsWith('ERR ') ? `satellite 恢复注入失败：${t.slice(0, 160)}` : `恢复请求：satellite 注入完成 ${short(sat.url)}`);
    return;
  }
  const st = await satState(sat);
  const p = clientPayload();
  const want = (p && p.key) || '';
  if (st && st.booted && !st.blocked) {
    if (want && st.key !== want) {
      // 更新后其它窗口，同样就地换新，不重载（重载会把窗口的启动握手打断）。
      log(`satellite 客户端已更新（${st.key || '无 key'} -> ${want}）：就地换新，不重载窗口`);
      const out = await satEval(sat, p.code, p.mode === 'legacy' ? 25000 : 12000);
      const t = String(out ?? '');
      log(t.startsWith('EXC ') || t.startsWith('ERR ') ? `satellite 换新失败：${t.slice(0, 160)}` : `satellite 已就地换新 ${short(sat.url)}`);
      return;
    }
    log(`satellite 已在 ${short(sat.url)}`);
    return;
  }
  // 新建窗口是冷文档：bypass + 新文档脚本 + 重载，让客户端在带 bypass 的新文档里起来。
  // 与主窗口一样，首屏导航没完成时不能重载，否则会把这次导航打断。
  let rs = '';
  const until = Date.now() + RELOAD_READY_WAIT_MS;
  for (;;) {
    rs = String(await satEval(sat, 'document.readyState', 3000) || '');
    if (rs === 'complete') break;
    if (Date.now() >= until) { log(`satellite 跳过重载：首屏仍在加载 readyState=${rs || 'unknown'}`); return; }
    await sleep(250);
  }
  await satSend(sat, 'Page.reload', { ignoreCache: false }, 8000).catch((err) => log(`satellite 重载失败：${err.message}`));
}

async function syncSatellites(pagesArg) {
  if (nativeOn) return;
  if (restorePending) return;
  const pages = pagesArg || await listPages();
  const wanted = pages.filter((p) => {
    if (!p || !p.webSocketDebuggerUrl) return false;
    if (sockUrl && p.webSocketDebuggerUrl === sockUrl) return false;
    return true;
  });
  const wantedUrls = new Set(wanted.map((p) => p.webSocketDebuggerUrl));
  for (const [url, sat] of satellites) {
    if (!wantedUrls.has(url)) {
      try { sat.ws.close(); } catch { /* ignore */ }
      satellites.delete(url);
    }
  }
  for (const page of wanted) {
    const url = page.webSocketDebuggerUrl;
    if (satellites.has(url)) continue;
    const s = new WebSocket(url);
    const opened = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 3000);
      s.onopen = () => { clearTimeout(timer); resolve(true); };
      s.onerror = () => { clearTimeout(timer); resolve(false); };
    });
    if (!opened) { try { s.close(); } catch { /* ignore */ } continue; }
    const sat = { ws: s, url, targetId: page.id, waiters: new Map(), counter: 0, scriptId: '', scriptKey: '' };
    satellites.set(url, sat);
    s.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.id && sat.waiters.has(m.id)) {
        const w = sat.waiters.get(m.id);
        sat.waiters.delete(m.id);
        m.error ? w.reject(new Error(JSON.stringify(m.error))) : w.resolve(m.result);
        return;
      }
      if (m.method === 'Page.loadEventFired') {
        if (nativeOn || restorePending) return;
        // 导航后 binding 不存活，新文档脚本仍在；补 binding + 兜底注入
        satSend(sat, 'Runtime.addBinding', { name: BRIDGE }, 4000).catch(() => {});
        satState(sat).then(async (st) => {
          const p = clientPayload();
          const want = (p && p.key) || '';
          if (st && st.booted && !st.blocked && (!want || st.key === want)) return;
          const out = await satEval(sat, p.code, p.mode === 'legacy' ? 25000 : 12000);
          const t = String(out ?? '');
          log(t.startsWith('EXC ') || t.startsWith('ERR ') ? `satellite 补注入失败：${t.slice(0, 160)}` : `satellite 补注入 ${short(page.url)}`);
        }).catch(() => {});
      }
    };
    s.onclose = () => {
      if (satellites.get(url) === sat) { satellites.delete(url); log(`satellite ws closed ${short(page.url)}`); }
    };
    s.onerror = () => { /* close handler takes over */ };
    log(`satellite connected ${short(page.url)} (${page.id.slice(0, 8)})`);
    satinate(sat).catch((err) => log(`satellite 初始化失败：${err.message}`));
  }
}

// ── 探测与修复 ───────────────────────────────────────────────────────────────
async function probeAndRepair(pagesArg) {
  if (nativeOn) return false;
  if (restorePending && !(await ensureRestoreApplied('probe'))) return false;
  const pages = pagesArg || await listPages();
  if (!pages.length) { dropSock('no page'); return false; }
  if (!sock || sock.readyState !== 1 || sockUrl !== pages[0].webSocketDebuggerUrl) {
    const ok = await openPage();
    if (!ok) return false;
  }

  const st = await readState();
  if (!st) { injectFailStreak++; log(`probe: 页面无响应（第 ${injectFailStreak} 次）`); return false; }
  if (st.booted && !st.blocked) {
    injectFailStreak = 0;
    lastBlockedNote = '';
    if (st.bridge !== 'function') installBridge().catch(() => {});
    if (st.chip) ev('window.__CWPE_CSP_CHIP__ && window.__CWPE_CSP_CHIP__(false)', false, 4000).catch(() => {});
    // 健康页面上的客户端版本落后（更新后连接晚到、换新没赶上）：就地换新补一次，节流 15s。
    const want = clientPayload().key;
    if (want && st.key !== want && Date.now() - lastSwapAt > 15000) {
      log(`probe: 页面客户端版本落后（${st.key || '无 key'} -> ${want}）`);
      await swapClient('probe 补换新', st.key);
    }
    return true;
  }

  injectFailStreak++;
  log(`probe: 页面仍无客户端（${JSON.stringify(st).slice(0, 160)}），第 ${injectFailStreak} 次`);

  if (!st.booted) await injectNow('probe 补注入');
  if (st.bridge !== 'function') await installBridge();

  if (st.blocked && hostOk) {
    if (await isLoginView() || st.errPage) {
      await ev('window.__CWPE_CSP_CHIP__ && window.__CWPE_CSP_CHIP__(true)', false, 4000).catch(() => {});
      const kind = st.errPage ? 'errpage' : 'login';
      if (lastBlockedNote !== kind) {
        lastBlockedNote = kind;
        log(st.errPage
          ? `应用级错误页被拦（${short(st.title)}）：保留胶囊，不自动重载 —— 先把账号模式理顺再点修复`
          : `登录页被拦（${short(st.title)}）：保留胶囊，不自动重载`);
      }
      return false;
    }
    // 冷文档：自己修（bypass + 重载）；用户在用的老文档只留胶囊。
    if (st.ageMs < COLD_DOC_MS && !st.draftLen && Date.now() - lastRepairAt > REPAIR_COOLDOWN_MS / 6) {
      if (await repairReload(`探测发现被拦 age=${st.ageMs}ms`, { docBornAt: st.docBornAt })) return true;
    }
    await ev('window.__CWPE_CSP_CHIP__ && window.__CWPE_CSP_CHIP__(true)', false, 4000).catch(() => {});
    const note = `注入时机错过（bypass 晚于文档创建）：${short(st.title) || 'app://'} 里壁纸被页面 CSP 挡住`;
    if (note !== lastBlockedNote) {
      lastBlockedNote = note;
      log(note);
      log('  自动修复：先开 bypass 再重载（输入框草稿为空时自动做；有草稿才留胶囊）。');
    }
    return false;
  }
  return false;
}

// ── 宿主看护 + 心跳 ──────────────────────────────────────────────────────────
const STANDALONE = join(HERE, 'standalone.mjs');
let hostDownSince = 0;
async function checkHost() {
  let healthy = false;
  try {
    const res = await fetch(`${APP_BASE}/cwpe/health`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    healthy = res.ok;
  } catch { healthy = false; }
  hostOk = healthy;
  if (healthy) { hostDownSince = 0; return; }
  if (!hostDownSince) hostDownSince = Date.now();
  if (Date.now() - hostDownSince < 10000) return;
  log('host down -> spawning standalone.mjs');
  try {
    const child = spawn(process.execPath, [STANDALONE], { detached: true, stdio: 'ignore', windowsHide: true, cwd: HERE });
    child.unref();
  } catch (err) { log(`spawn host failed: ${err.message}`); }
}
// 启动先看宿主原生态：on=true 就直接静默，连一次页面都不碰。
await watchNative();
checkHost();
setInterval(checkHost, 15000);

// 向宿主报活：宿主 45 秒收不到心跳会重新拉起本进程（双向看护）。
setInterval(() => {
  fetch(`${APP_BASE}/wallpaper-engine/injector-alive`, { method: 'POST', cache: 'no-store' }).catch(() => {});
}, 10000);

// 探测节奏：启动后 60 秒内 2 秒一次（覆盖 Codex 启动那段竞态），之后 15 秒；
// 连续失败退避到 60 秒。节奏一律按进程启动时间算，别拿单轮耗时算。
const PROCESS_STARTED_AT = Date.now();
async function loopProbe() {
  if (nativeOn) { setTimeout(loopProbe, 3000); return; }
  const startedAt = Date.now();
  const pages = await listPages();   // 一轮只问一次 /json/list，探测与伴生窗共用
  try { await probeAndRepair(pages); } catch (err) { log(`probe 异常：${err.message}`); }
  try { await syncSatellites(pages); } catch (err) { log(`satellite 异常：${err.message}`); }
  const fast = Date.now() - PROCESS_STARTED_AT < 60000 ? 2000 : 15000;
  const delay = injectFailStreak >= 4 ? 60000 : fast;
  if (Date.now() - startedAt > 30000) log(`probe 单轮耗时 ${Date.now() - startedAt}ms`);
  setTimeout(loopProbe, delay);
}
loopProbe();

// 连接看护：页面还没起来时 150ms 起步退避重试，别让一次卡住的握手拖死重连。
let backoff = 150;
for (;;) {
  try {
    if (nativeOn) { await nativeChipTick(); await sleep(700); backoff = 150; continue; }
    if (!sock || sock.readyState !== 1) {
      const ok = await openPage();
      if (!ok) { await sleep(backoff); backoff = Math.min(backoff * 2, 1000); continue; }
      backoff = 150;
    }
    await sleep(1000);
  } catch (err) {
    log(`loop error: ${err.message}`);
    dropSock('loop error');
    await sleep(backoff);
    backoff = Math.min(backoff * 2, 1000);
  }
}

