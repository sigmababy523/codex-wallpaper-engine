// 一次性验证：setBypassCSP + reload 之后，Codex 页面还能不能正常渲染。
// 用法: node tools/cdp-test-bypass-reload.mjs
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

const b = await send('Page.setBypassCSP', { enabled: true }, 6000).catch((e) => ({ error: e.message }));
console.log('bypass:', JSON.stringify(b).slice(0, 120));
await send('Page.reload', { ignoreCache: false }, 12000).catch((e) => console.log('reload err', e.message));

for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const r = await send('Runtime.evaluate', {
    expression: 'JSON.stringify({t:Math.round(performance.now()/1000),txt:(document.body.innerText||"").replace(/\\s+/g," ").length,rootKids:document.getElementById("root")?.children.length??-1})',
    returnByValue: true,
  }, 6000).catch(() => null);
  console.log('t+' + (i + 1) * 2 + 's', r?.result?.result?.value);
}
ws.close();
process.exit(0);