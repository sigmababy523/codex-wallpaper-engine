// 在 app:// 页面上发一次真实鼠标点击（CDP Input 域），用于点 React 组件。
// 用法: node tools/cdp-click.mjs <x> <y>
const [x, y] = process.argv.slice(2).map(Number);
const port = process.env.CODEXP_CDP_PORT || 9229;
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url))) || list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url)));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id;
  waiters.set(mid, resolve);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((res) => ws.addEventListener('open', res));
const base = { x, y, button: 'left', clickCount: 1, buttons: 1 };
await send('Input.dispatchMouseEvent', Object.assign({ type: 'mouseMoved' }, { x, y, buttons: 0 }));
await new Promise((r) => setTimeout(r, 60));
await send('Input.dispatchMouseEvent', Object.assign({ type: 'mousePressed' }, base));
await new Promise((r) => setTimeout(r, 40));
await send('Input.dispatchMouseEvent', Object.assign({ type: 'mouseReleased' }, base));
console.log('clicked', x, y);
ws.close();
