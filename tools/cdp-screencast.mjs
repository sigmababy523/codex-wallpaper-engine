import { mkdirSync, writeFileSync } from 'node:fs';

const args = new Map(process.argv.slice(2).map((a) => {
  const i = a.indexOf('=');
  return i < 0 ? [a.replace(/^--/, ''), '1'] : [a.slice(2, i), a.slice(i + 1)];
}));
const OUT = args.get('out') || 'E:/AI/DSH/codexwp/data/nav/sc';
const THROTTLE = Number(args.get('throttle') || 0);
const CLICK = String(args.get('click') || '20,18').split(',').map(Number);
const WAIT = Number(args.get('ms') || 1500);

const list = await (await fetch('http://127.0.0.1:9229/json/list')).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
if (!page) throw new Error('no app page');

mkdirSync(OUT, { recursive: true });
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const frames = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
    return;
  }
  if (msg.method === 'Page.screencastFrame') {
    frames.push({ ts: msg.params.metadata.timestamp, data: msg.params.data });
    send('Page.screencastFrameAck', { sessionId: msg.params.sessionId }).catch(() => {});
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id;
  pending.set(mid, { res, rej });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Page.enable');
if (THROTTLE) await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1442, maxHeight: 992, everyNthFrame: 1 });
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: CLICK[0], y: CLICK[1], button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: CLICK[0], y: CLICK[1], button: 'left', clickCount: 1 });
await new Promise((r) => setTimeout(r, WAIT));
await send('Page.stopScreencast');
if (THROTTLE) await send('Emulation.setCPUThrottlingRate', { rate: 1 });
ws.close();
frames.forEach((f, i) => writeFileSync(`${OUT}/f${String(i).padStart(3, '0')}.jpg`, Buffer.from(f.data, 'base64')));
console.log(JSON.stringify({ frames: frames.length, span: frames.length ? frames[frames.length - 1].ts - frames[0].ts : 0 }));