import { writeFileSync } from 'node:fs';

const list = await (await fetch('http://127.0.0.1:9229/json/list')).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id;
  pending.set(mid, { res, rej });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Animation.enable');
await send('Animation.setPlaybackRate', { playbackRate: 0.05 });
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 20, y: 18, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 20, y: 18, button: 'left', clickCount: 1 });
await new Promise((r) => setTimeout(r, 900));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('E:/AI/DSH/codexwp/data/nav/mid.png', Buffer.from(shot.data, 'base64'));
const st = await send('Runtime.evaluate', {
  expression: `(function(){var a=document.querySelector('aside.app-shell-left-panel');var p=document.getElementById('cwpe-plate');var b=document.getElementById('cwpe-plate-band');var f=document.getElementById('cwpe-plate-fillet');return JSON.stringify({sw:a?Math.round(a.getBoundingClientRect().width):null,plate:{w:p.style.width,top:p.style.top,h:p.style.height,clip:p.style.clipPath,rad:p.style.borderRadius},band:{d:b.style.display,h:b.style.height,clip:b.style.clipPath},fil:{d:f.style.display,l:f.style.left,t:f.style.top,w:f.style.width,h:f.style.height}})})()`,
  returnByValue: true,
});
await send('Animation.setPlaybackRate', { playbackRate: 1 });
console.log(st.result.value);
ws.close();