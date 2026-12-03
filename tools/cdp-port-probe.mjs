/**
 * cdp-port-probe.mjs —— 对任意 CDP 端口做一次「bypass + 注入加载器」验证。
 * 用途：确认原生启动（不经过 Codex++）的 Codex 也能被注入。
 * 用法：node tools/cdp-port-probe.mjs 9333
 */
const PORT = Number(process.argv[2] || 9333);
const BASE = process.env.CODEXP_WE_PORT || 9327;

const LOADER = `(async () => {
  try {
    const res = await fetch('http://127.0.0.1:${BASE}/wallpaper-engine/client.js?_=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return 'HTTP ' + res.status;
    const src = await res.text();
    window.__CWPE_ACTIVE__ = false;
    window.__CWPE_BOOTED__ = false;
    for (const sel of ['#cwpe-layer', '#cwpe-style', '.cwpe-fab', '.cwpe-panel']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    (0, eval)(src);
    return 'ok ' + src.length;
  } catch (e) { return 'ERR ' + (e && e.message); }
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pickPage() {
  for (let i = 0; i < 20; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
      if (page) return page;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return null;
}

const page = await pickPage();
if (!page) { console.log('no app:// page on', PORT); process.exit(2); }
console.log('page:', page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (!m.id || !waiters.has(m.id)) return;
  const { resolve, reject } = waiters.get(m.id);
  waiters.delete(m.id);
  m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
};
const send = (method, params = {}, timeoutMs = 15000) => new Promise((resolve, reject) => {
  const n = ++id;
  waiters.set(n, { resolve, reject });
  ws.send(JSON.stringify({ id: n, method, params }));
  setTimeout(() => { if (waiters.has(n)) { waiters.delete(n); reject(new Error('timeout ' + method)); } }, timeoutMs);
});

await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws open failed')); });
await send('Page.enable').catch(() => {});
console.log('bypass:', JSON.stringify(await send('Page.setBypassCSP', { enabled: true }).catch((e) => e.message)));
// 新文档脚本 + 重载：已加载文档拿不到 bypass，重载是唯一可靠路径（这也是 injector 里那条路）。
const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: LOADER }).catch((e) => ({ identifier: null }));
console.log('script id:', identifier);
await send('Page.reload', { ignoreCache: false }).catch((e) => console.log('reload:', e.message));
for (let i = 0; i < 30; i++) {
  await sleep(1000);
  const st = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }).catch(() => null);
  if (st && st.result && st.result.value === 'complete') break;
}
const probe = await send('Runtime.evaluate', {
  expression: "JSON.stringify({ booted: !!window.__CWPE_BOOTED__, fab: document.querySelectorAll('.cwpe-fab').length, layer: !!document.querySelector('#cwpe-layer'), items: document.querySelectorAll('.cwpe-item').length })",
  returnByValue: true,
}).catch((e) => ({ result: { value: 'ERR ' + e.message } }));
console.log('state:', probe.result && probe.result.value);
ws.close();