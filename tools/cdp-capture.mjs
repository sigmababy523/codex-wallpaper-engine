// 用 CDP 直接截页面（和 DOM 同一瞬间），避免窗口截图与 rect 对不上。
// 用法: node tools/cdp-capture.mjs out.png [x y w h]   （可选裁剪，CSS 像素）
import { writeFileSync } from 'node:fs';
const port = process.env.CODEXP_CDP_PORT || 9229;
const out = process.argv[2] || 'shots/cdp-shot.png';
const clip = process.argv.length >= 7
  ? { x: +process.argv[3], y: +process.argv[4], width: +process.argv[5], height: +process.argv[6], scale: 2 }
  : null;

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
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) }, 30000);
const data = r.result?.data;
if (!data) { console.log('capture failed', JSON.stringify(r).slice(0, 200)); process.exit(1); }
writeFileSync(out, Buffer.from(data, 'base64'));
console.log('wrote ' + out + (clip ? ` clip=${JSON.stringify(clip)}` : ''));
ws.close();
process.exit(0);