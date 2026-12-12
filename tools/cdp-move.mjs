// 只移动鼠标（不点击），用于触发 hover 态。
// 用法: node tools/cdp-move.mjs <x> <y>
const [x, y] = process.argv.slice(2).map(Number);
const port = process.env.CODEXP_CDP_PORT || 9229;
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url)));
if (!page) { console.log('no app:// page'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiters.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((r) => ws.addEventListener('open', r));
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 });
console.log('moved', x, y);
ws.close();
