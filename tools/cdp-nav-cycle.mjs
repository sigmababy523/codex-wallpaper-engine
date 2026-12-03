// 依次：回新会话 -> 等 2s -> 点开指定对话。给连拍脚本制造「切换瞬间」。
// 用法: node tools/cdp-nav-cycle.mjs ["标题片段"]
const port = process.env.CODEXP_CDP_PORT || 9229;
const hint = process.argv[2] || '设计江夏里';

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
const send = (method, params = {}, timeoutMs = 30000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, 30000);
  return r.result?.result?.value;
};
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

const clickAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

console.log('新会话:', await evalJs(`(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>(x.innerText||'').trim()==='新聊天');if(!b)return 'no btn';b.click();return 'ok'})()`));
await new Promise((r) => setTimeout(r, 2200));

const rect = await evalJs(`(()=>{
  const el=[...document.querySelectorAll('aside *')].find(n=>{
    const t=(n.innerText||'').trim();
    return t.startsWith(${JSON.stringify(hint)}) && n.getBoundingClientRect().width>100;
  });
  if(!el) return null;
  const r=el.getBoundingClientRect();
  return {x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2)};
})()`);
console.log('目标:', JSON.stringify(rect));
if (!rect) process.exit(0);
await clickAt(rect.x, rect.y);
console.log('clicked at', new Date().toISOString());
await new Promise((r) => setTimeout(r, 3000));
console.log('done', new Date().toISOString());
ws.close();
process.exit(0);