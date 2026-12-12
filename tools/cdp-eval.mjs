// 用全局 WebSocket（Node 22+）连 CDP，对 app:// 页面执行 JS。
// 用法: node tools/cdp-eval.mjs "document.title"
//       node tools/cdp-eval.mjs --file expr.js    （表达式里有引号时走这个，省得跟 shell 打架）
import { readFileSync } from 'node:fs';
const expr = process.argv[2] === '--file'
  ? readFileSync(process.argv[3], 'utf8')
  : (process.argv[2] || 'document.title');
const port = process.env.CODEXP_CDP_PORT || 9229;

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url))) || list.find((t) => t.type === 'page' && String(t.url).startsWith('app://') && !/avatar-overlay|detached-window/.test(String(t.url)));
if (!page) {
  console.log('no app:// page target');
  process.exit(0);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m;
  try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.id && waiters.has(m.id)) {
    const w = waiters.get(m.id);
    waiters.delete(m.id);
    w.resolve(m);
  }
});
const send = (method, params = {}, timeoutMs = 25000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, { resolve: (m) => { clearTimeout(t); resolve(m); } });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

const r = await send('Runtime.evaluate', {
  expression: expr,
  returnByValue: true,
  awaitPromise: true,
  userGesture: true,
});
const out = r.result?.result?.value ?? r.result?.result?.description ?? r.result;
console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
if (r.result?.exceptionDetails) console.error('EXC', JSON.stringify(r.result.exceptionDetails).slice(0, 800));
ws.close();
process.exit(0);
