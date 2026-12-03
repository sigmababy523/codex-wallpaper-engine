// 对比「切换瞬间」与「稳定后」输入框祖先链的计算样式，找出只在前几帧存在的元素。
// 用法: node tools/cdp-catch-black-edge.mjs ["对话标题片段"]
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
const send = (method, params = {}, timeoutMs = 40000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, 40000);
  if (r.result?.exceptionDetails) return 'EXC ' + r.result.exceptionDetails.text;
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

// 每帧记录祖先链（浅层 + 输入框外层容器 + 角点命中）
console.log('采样器:', await evalJs(`(() => {
  const TR = (window.__CWPE_EDGE__ = []);
  let frames = 0;
  const chain = () => {
    const root = [...document.querySelectorAll('[class*="ComposerLayoutRoot"]')].find(n => n.getBoundingClientRect().width > 0);
    if (!root) return null;
    const out = [];
    let p = root, d = 0;
    while (p && d < 9) {
      const cs = getComputedStyle(p);
      const r = p.getBoundingClientRect();
      out.push({
        d, tag: p.tagName, cls: String(p.className).slice(0, 60),
        bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? '' : cs.backgroundImage.slice(0, 40),
        radius: cs.borderRadius, shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 40),
        z: cs.zIndex, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      });
      p = p.parentElement; d++;
    }
    const cr = root.getBoundingClientRect();
    const corners = {};
    for (const [name, x, y] of [['tl', cr.x + 1, cr.y + 1], ['tr', cr.right - 1, cr.y + 1], ['bl', cr.x + 1, cr.bottom - 1], ['br', cr.right - 1, cr.bottom - 1]]) {
      corners[name] = document.elementsFromPoint(x, y).slice(0, 3).map(e => {
        const cs2 = getComputedStyle(e);
        return e.tagName + '|' + String(e.className).slice(0, 40) + '|' + cs2.backgroundColor + '|r' + cs2.borderRadius;
      });
    }
    return { f: frames, chain: out, corners };
  };
  const step = () => {
    frames++;
    if (frames <= 3 || frames % 3 === 0) {
      const c = chain();
      if (c) TR.push(c);
    }
    if (frames < 90) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return 'ok';
})()`));

await clickAt(rect.x, rect.y);
await new Promise((r) => setTimeout(r, 2200));

const raw = await evalJs('JSON.stringify(window.__CWPE_EDGE__||[])');
const frames = JSON.parse(raw);
// 只打印与最后一帧不同的链
const last = JSON.stringify(frames[frames.length - 1]?.chain || []);
console.log('--- 变化帧 ---');
for (const f of frames) {
  const sig = JSON.stringify(f.chain);
  if (sig !== last) console.log('frame', f.f, JSON.stringify(f.corners));
}
console.log('--- 末帧链 ---');
console.log(JSON.stringify(frames[frames.length - 1]?.chain || [], null, 1).slice(0, 2600));
ws.close();
process.exit(0);