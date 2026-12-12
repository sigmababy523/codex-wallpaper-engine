// 把仓库里的 server/wallpaper-page.js 注入正在运行的 Codex 页面。
// 用法: node tools/cdp-inject-file.mjs [源文件] [--no-reload]
// 依赖: CDP 9229（tools/native-launch.ps1 -Port 9229）
import { readFileSync } from 'node:fs';
import { buildPayload } from '../server/inject-payload.mjs';

const srcPath = process.argv.find((a) => a.endsWith('.js') && !a.startsWith('--')) || 'server/wallpaper-page.js';
const noReload = process.argv.includes('--no-reload');
const port = process.env.CODEXP_CDP_PORT || 9229;

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url)));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}, timeoutMs = 30000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((res) => ws.addEventListener('open', res));

await send('Page.setBypassCSP', { enabled: true }, 4000).catch(() => {});
await send('Runtime.enable', {}, 4000).catch(() => {});

if (!noReload) {
  await send('Page.reload', { ignoreCache: true }, 8000).catch(() => {});
  await new Promise((r) => setTimeout(r, 2600));
}

const src = readFileSync(srcPath, 'utf8');
const code = buildPayload(src, { assetKey: `local-${Date.now()}` });
const t0 = Date.now();
const res = await send('Runtime.evaluate', { expression: code, awaitPromise: false, timeout: 20000 }, 25000);
const ms = Date.now() - t0;

let state = null;
for (let i = 0; i < 24; i++) {
  const q = await send('Runtime.evaluate', {
    expression: `JSON.stringify({booted: !!window.__CWPE_BOOTED__, err: window.__CWPE_INJECT_ERROR__ || '', fabs: document.querySelectorAll('.cwpe-fab').length, layers: document.querySelectorAll('#cwpe-layer').length, gen: window.__CWPE_GEN__ || 0})`,
    returnByValue: true,
  }, 8000);
  try { state = JSON.parse(q.result.result.value); } catch { /* 页面切换中 */ }
  if (state && state.booted) break;
  await new Promise((r) => setTimeout(r, 250));
}

console.log(JSON.stringify({
  src: srcPath, bytes: src.length, evalMs: ms,
  exception: res.result?.exceptionDetails ? String(res.result.exceptionDetails.text).slice(0, 200) : '',
  state,
}, null, 2));
ws.close();
if (!state || !state.booted) process.exit(2);
