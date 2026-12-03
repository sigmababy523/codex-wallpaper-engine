// 在「切换瞬间」对输入框四角/四边做元素栈采样（含输入框内部的子节点），
// 找出那圈方角暗色板是谁。
// 用法: node tools/cdp-probe-stack.mjs ["对话标题片段"]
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

const PROBE = `(() => {
  const root = [...document.querySelectorAll('[class*="ComposerLayoutRoot"]')].find(n => n.getBoundingClientRect().width > 0);
  if (!root) return 'no composer';
  const r = root.getBoundingClientRect();
  const pts = {
    tl: [r.x + 2, r.y + 2], tr: [r.right - 2, r.y + 2],
    bl: [r.x + 2, r.bottom - 2], br: [r.right - 2, r.bottom - 2],
    top: [r.x + r.width / 2, r.y + 2], left: [r.x + 2, r.y + r.height / 2],
    outsideTop: [r.x + r.width / 2, r.y - 6],
  };
  const out = { rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], stacks: {} };
  for (const [k, [x, y]] of Object.entries(pts)) {
    out.stacks[k] = document.elementsFromPoint(x, y).slice(0, 6).map(e => {
      const cs = getComputedStyle(e);
      return { cls: String(e.className).slice(0, 55), bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? '' : cs.backgroundImage.slice(0, 30), rad: cs.borderRadius, z: cs.zIndex };
    });
  }
  return JSON.stringify(out);
})()`;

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

// 点击后在不同时刻采样
const clickP = send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  .then(() => send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }));
await clickP;

for (const delay of [60, 150, 300, 700, 1800]) {
  await new Promise((r) => setTimeout(r, delay));
  const s = await evalJs(PROBE);
  console.log(`\n=== +${delay}ms ===`);
  try {
    const o = JSON.parse(s);
    console.log('rect', JSON.stringify(o.rect));
    for (const [k, st] of Object.entries(o.stacks)) {
      const dark = st.filter((e) => /rgba?\((\\d+), ?(\\d+), ?(\\d+)/.test(e.bg) && e.bg !== 'rgba(0, 0, 0, 0)');
      if (dark.length) console.log(' ', k, JSON.stringify(dark.slice(0, 3)));
    }
  } catch { console.log(s); }
}
ws.close();
process.exit(0);