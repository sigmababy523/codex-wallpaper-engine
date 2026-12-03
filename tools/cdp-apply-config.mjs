// 把外观配置写进 app:// 页面的 localStorage，然后 reload 让客户端带着新配置重启。
// 用法: node tools/cdp-apply-config.mjs 外观配置/cwpe-config-v1.json
import { readFileSync } from 'node:fs';

const file = process.argv[2] || '外观配置/cwpe-config-v1.json';
const raw = readFileSync(file, 'utf8').trim();
JSON.parse(raw); // 先校验，坏 JSON 不往页面里塞
const port = process.env.CODEXP_CDP_PORT || 9229;

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

const set = await send('Runtime.evaluate', {
  expression: `(()=>{localStorage.setItem('cwpe-config-v1', ${JSON.stringify(raw)});return localStorage.getItem('cwpe-config-v1').length})()`,
  returnByValue: true,
});
console.log('localStorage bytes:', set.result?.result?.value);

await send('Page.enable').catch(() => {});
await send('Page.reload', { ignoreCache: false }, 15000).catch((e) => console.error('reload:', e.message));

for (let i = 0; i < 25; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try {
    const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000);
    if (r.result?.result?.value === 'complete') break;
  } catch { /* context torn down mid-reload */ }
}

const probe = await send('Runtime.evaluate', {
  expression: `JSON.stringify({ready:document.readyState,fab:!!document.querySelector('.cwpe-fab'),layer:!!document.querySelector('#cwpe-layer'),panel:!!document.querySelector('.cwpe-panel'),booted:!!window.__CWPE_BOOTED__,active:!!window.__CWPE_ACTIVE__,cfgLen:(localStorage.getItem('cwpe-config-v1')||'').length,glass:document.documentElement.getAttribute('data-cwpe-glass')||null})`,
  returnByValue: true,
});
console.log(probe.result?.result?.value ?? JSON.stringify(probe.result));
ws.close();
process.exit(0);