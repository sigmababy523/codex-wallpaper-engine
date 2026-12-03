// 抓一张 app:// 页面截图，用来肉眼验收壁纸/玻璃是否生效。
// 用法: node tools/cdp-shot.mjs out.png
import { writeFileSync } from 'node:fs';

const out = process.argv[2] || 'shot.png';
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

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
const data = shot.result?.data;
if (!data) { console.log('no screenshot data', JSON.stringify(shot).slice(0, 300)); process.exit(1); }
writeFileSync(out, Buffer.from(data, 'base64'));
console.log('wrote', out);
ws.close();
process.exit(0);