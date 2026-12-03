// 按文本找元素，把它和其祖先链的类名/背景/圆角/定位打出来，用于给新面板加玻璃。
// 用法: node tools/cdp-find-surface.mjs "输出内容" ["子智能体" ...]
const port = process.env.CODEXP_CDP_PORT || 9229;
const needles = process.argv.slice(2);
if (!needles.length) { console.log('用法: node tools/cdp-find-surface.mjs <文本> [文本...]'); process.exit(1); }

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

const expr = `(() => {
  const needles = ${JSON.stringify(needles)};
  const out = [];
  const seen = new Set();
  const all = [...document.querySelectorAll('div,section,aside,header,article')];
  for (const n of needles) {
    const hit = all.find((el) => (el.innerText || '').trim().startsWith(n));
    if (!hit) { out.push({ needle: n, found: false }); continue; }
    out.push({ needle: n, found: true, chain: (() => {
      const arr = [];
      let p = hit, d = 0;
      while (p && d < 9) {
        const cs = getComputedStyle(p);
        const r = p.getBoundingClientRect();
        const key = String(p.className) + '|' + cs.backgroundColor;
        if (!seen.has(key) && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || d < 4)) {
          seen.add(key);
          arr.push({
            d, tag: p.tagName, cls: String(p.className).slice(0, 90),
            bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? '' : cs.backgroundImage.slice(0, 40),
            radius: cs.borderRadius, pos: cs.position, z: cs.zIndex,
            rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
            bgBlend: cs.backgroundBlendMode, filter: cs.backdropFilter,
          });
        }
        p = p.parentElement; d++;
      }
      return arr;
    })() });
  }
  return JSON.stringify(out);
})()`;

const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, 30000);
const val = r.result?.result?.value;
try {
  const arr = JSON.parse(val);
  for (const item of arr) {
    console.log('=== ' + item.needle + (item.found ? ' ===' : ' (未找到)'));
    for (const row of item.chain || []) {
      console.log(JSON.stringify(row));
    }
  }
} catch { console.log(val); }
ws.close();
process.exit(0);