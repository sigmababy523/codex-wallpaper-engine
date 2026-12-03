// 录一段屏幕帧（CDP screencast），用来抓"只闪一帧"的问题。
// 用法: node tools/cdp-screencast.mjs <输出目录> <毫秒> [quality]
// 输出: <目录>/f00001.jpg … + frames.json（每帧的 timestamp）
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] || 'shots/cast';
const durationMs = Number(process.argv[3] || 3000);
const quality = Number(process.argv[4] || 80);
const port = process.env.CODEXP_CDP_PORT || 9229;

mkdirSync(outDir, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
const frames = [];
let idx = 0;

ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.method === 'Page.screencastFrame') {
    const { data, metadata, sessionId } = m.params;
    idx += 1;
    const name = `f${String(idx).padStart(5, '0')}.jpg`;
    try { writeFileSync(join(outDir, name), Buffer.from(data, 'base64')); } catch { /* ignore */ }
    frames.push({ i: idx, t: metadata && metadata.timestamp, ts: Date.now() });
    ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId } }));
    return;
  }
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

await send('Page.enable');
await send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: 1400, maxHeight: 1000, everyNthFrame: 1 });
console.log(`recording ${durationMs} ms -> ${outDir}`);
await new Promise((r) => setTimeout(r, durationMs));
await send('Page.stopScreencast');
writeFileSync(join(outDir, 'frames.json'), JSON.stringify(frames, null, 1), 'utf8');
console.log(`captured ${frames.length} frames`);
ws.close();
process.exit(0);