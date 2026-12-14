// 通用 CDP 目标操作：按 URL 子串选目标（含 webview），eval 表达式文件或截图。
// 用法:
//   node tools/cdp-target.mjs eval  <urlSubstr> <exprFile>
//   node tools/cdp-target.mjs list
//   node tools/cdp-target.mjs shot  <urlSubstr> <outPng>
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const port = process.env.CODEXP_CDP_PORT || 9229;
const [, , cmd, arg1, arg2] = process.argv;
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();

if (cmd === 'list') {
  for (const t of list) console.log([t.type, t.id, String(t.url).slice(0, 120), String(t.title).slice(0, 70)].join(' | '));
  process.exit(0);
}

const target = list.find((t) => String(t.url).includes(arg1) && (t.type === 'page' || t.type === 'webview'));
if (!target) { console.log('no target matching', arg1); process.exit(2); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0; const waiters = new Map();
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++seq; waiters.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

if (cmd === 'shot') {
  const out = resolve(arg2 || 'data/shot.png');
  const res = await send('Page.captureScreenshot', { format: 'png' });
  if (!res.result) { console.log('shot failed', JSON.stringify(res.error || res)); process.exit(1); }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(res.result.data, 'base64'));
  console.log('saved', out);
} else if (cmd === 'reload') {
  await send('Page.enable');
  const r = await send('Page.reload', { ignoreCache: true });
  console.log('reload', r.error ? JSON.stringify(r.error) : 'ok');
  await new Promise((res) => setTimeout(res, 3000));
  const st = await send('Runtime.evaluate', { expression: 'document.readyState + " " + location.href', returnByValue: true });
  console.log(st.result?.result?.value);
} else {
  const expr = readFileSync(arg2, 'utf8');
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  const out = r.result?.result?.value;
  console.log(out === undefined ? JSON.stringify(r.result).slice(0, 800) : (typeof out === 'string' ? out : JSON.stringify(out, null, 2)));
  if (r.result?.exceptionDetails) console.log('EXC', r.result.exceptionDetails.text, r.result.exceptionDetails.exception?.description?.slice(0, 300));
}
ws.close();
process.exit(0);