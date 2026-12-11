// 抓取页面指定矩形区域（可放大），用于圆角前后对比。
// 用法: node tools/cdp-clip.mjs <out.png> <x> <y> <w> <h> [scale]
import { writeFileSync } from 'node:fs';

const [out, x, y, w, h, scale] = process.argv.slice(2);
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
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id;
  waiters.set(mid, resolve);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((res) => ws.addEventListener('open', res));

const s = Number(scale || 4);
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  clip: { x: Number(x), y: Number(y), width: Number(w), height: Number(h), scale: s },
  captureBeyondViewport: true,
});
if (!shot.result || !shot.result.data) { console.log('shot failed', JSON.stringify(shot).slice(0, 300)); process.exit(1); }
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('saved', out, `${w}x${h} @${s}x`);
ws.close();