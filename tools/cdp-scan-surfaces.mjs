// 扫描页面上所有「大面积、不透明、浮层」的元素 —— 用来找还没玻璃化的面板。
// 用法: node tools/cdp-scan-surfaces.mjs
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

const expr = `(() => {
  const out = [];
  const parse = (c) => {
    const m = /rgba?\\(([\\d.]+), ?([\\d.]+), ?([\\d.]+)(?:, ?([\\d.]+))?\\)/.exec(c);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('#cwpe-layer, .cwpe-panel, .cwpe-fab')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 220 || r.height < 140) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const bg = parse(cs.backgroundColor);
    if (!bg || bg.a < 0.6) continue;
    if ((bg.r + bg.g + bg.b) / 3 > 90) continue;      // 只要暗色
    const pos = cs.position;
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    // 浮层判据：fixed/absolute，或者圆角 + 阴影（卡片）
    const floating = pos === 'fixed' || pos === 'absolute' || (radius > 6 && cs.boxShadow !== 'none');
    if (!floating) continue;
    out.push({
      tag: el.tagName,
      cls: String(el.className).slice(0, 110),
      bg: cs.backgroundColor,
      radius: cs.borderTopLeftRadius,
      pos, z: cs.zIndex,
      shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 60),
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      depth: (() => { let d = 0, p = el; while (p && p !== document.body) { d++; p = p.parentElement; } return d; })(),
    });
  }
  // 同一块浮层会被判到多次（外层容器 + 内层底色），按面积从小到大保留前 12 个
  out.sort((a, b) => a.rect[2] * a.rect[3] - b.rect[2] * b.rect[3]);
  return JSON.stringify(out.slice(0, 12));
})()`;

const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, 30000);
const val = r.result?.result?.value;
try { for (const row of JSON.parse(val)) console.log(JSON.stringify(row)); } catch { console.log(val); }
ws.close();
process.exit(0);