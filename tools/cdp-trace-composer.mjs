// 抓「新会话 → 正式对话」切换瞬间，输入框周围那圈黑边是谁画的。
// 1) 回新会话页  2) 装 MutationObserver 采样  3) 点开一个历史对话  4) 打印采样
// 用法: node tools/cdp-trace-composer.mjs ["对话标题片段"]
const port = process.env.CODEXP_CDP_PORT || 9229;
const titleHint = process.argv[2] || '设计江夏里';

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
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, 30000);
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

// 1. 回新会话
console.log('-> 新会话:', await evalJs(`(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>(x.innerText||'').trim()==='新聊天');if(!b)return 'no button';b.click();return 'clicked'})()`));
await new Promise((r) => setTimeout(r, 2500));

// 2. 装采样器
const install = await evalJs(`(() => {
  const TRACE = (window.__CWPE_TRACE__ = []);
  const pseudo = (el) => {
    const out = {};
    for (const p of ['::before', '::after']) {
      const cs = getComputedStyle(el, p);
      const interesting = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none';
      if (interesting) out[p] = { bg: cs.backgroundColor, img: cs.backgroundImage.slice(0, 90), h: cs.height, shadow: cs.boxShadow.slice(0, 60) };
    }
    return out;
  };
  const seen = new Set();
  const sample = (tag) => {
    const nodes = document.querySelectorAll('[class*="Composer"],[class*="composer"],[class*="shiftWithTranscript"],[class*="app-shell-content-fade"],[class*="MainContentFade"],main,main > div,main + div');
    for (const el of nodes) {
      const cs = getComputedStyle(el);
      const dark = /rgba?\\(2[0-9], ?2[0-9], ?2[0-9]|rgba?\\(1[0-9], ?1[0-9], ?1[0-9]/i.test(cs.backgroundColor) || /rgb\\(2[0-9], 2[0-9]/.test(cs.backgroundColor);
      const ps = pseudo(el);
      const hasPseudo = Object.keys(ps).length > 0;
      if (!dark && !hasPseudo) continue;
      const r = el.getBoundingClientRect();
      const key = tag + '|' + String(el.className).slice(0, 70) + '|' + cs.backgroundColor + '|' + JSON.stringify(ps);
      if (seen.has(key)) continue;
      seen.add(key);
      TRACE.push({
        tag,
        cls: String(el.className).slice(0, 90),
        bg: cs.backgroundColor,
        img: cs.backgroundImage.slice(0, 80),
        radius: cs.borderRadius,
        shadow: cs.boxShadow.slice(0, 50),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        pseudo: ps,
      });
    }
  };
  sample('t0');
  const mo = new MutationObserver(() => sample('mut'));
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
  const raf = () => { sample('raf'); if (TRACE.length < 400) requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  setTimeout(() => mo.disconnect(), 8000);
  return 'observer installed, baseline=' + TRACE.length;
})()`);
console.log('->', install);

// 3. 点开历史对话
const click = await evalJs(`(()=>{const el=[...document.querySelectorAll('button,a,[role=button]')].find(x=>(x.innerText||'').includes(${JSON.stringify(titleHint)}));if(!el)return 'not found';el.click();return 'clicked: '+(el.innerText||'').trim().slice(0,30)})()`);
console.log('-> 打开对话:', click);
await new Promise((r) => setTimeout(r, 3000));

// 4. 取采样
const trace = await evalJs('JSON.stringify((window.__CWPE_TRACE__||[]).slice(0, 60))');
console.log('--- trace ---');
try {
  const arr = JSON.parse(trace);
  for (const t of arr) console.log(JSON.stringify(t));
} catch { console.log(trace); }
ws.close();
process.exit(0);