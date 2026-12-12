// 通过 CDP 让页面硬刷新，再等外壳挂载。用法：node tools/cdp-reload.mjs [超时秒]
const timeoutSec = Number(process.argv[2] || 40);
const port = process.env.CODEXP_CDP_PORT || 9229;
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url))) || list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url)));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++seq; waiters.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((r) => ws.addEventListener('open', r));

await send('Page.enable');
await send('Page.reload', { ignoreCache: true });

const t0 = Date.now();
let ok = false;
let last = null;
while (Date.now() - t0 < timeoutSec * 1000) {
  await new Promise((r) => setTimeout(r, 1000));
  const res = await send('Runtime.evaluate', {
    expression: "JSON.stringify({hdr:!!document.querySelector('[class*=\"navigation-header\"]'),entry:!!document.querySelector('[data-cwpe-entry]'),ready:document.readyState})",
    returnByValue: true,
  });
  last = res.result && res.result.result && res.result.result.value;
  try {
    const v = JSON.parse(last || '{}');
    if (v.hdr && v.entry && v.ready === 'complete') { ok = true; break; }
  } catch {}
}
console.log(JSON.stringify({ ok, last, seconds: Math.round((Date.now() - t0) / 1000) }));
ws.close();
