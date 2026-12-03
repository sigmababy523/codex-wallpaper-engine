// 给输入框的三层各刷一个半透明色，用连拍看「方角暗板」是哪一层。
// 用法: node tools/cdp-paint-layers.mjs [on|off]
const mode = (process.argv[2] || 'on').toLowerCase();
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
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, 30000);
  if (r.result?.exceptionDetails) return 'EXC ' + r.result.exceptionDetails.text;
  return r.result?.result?.value;
};
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

const css = `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutRoot"] {
  background: rgba(255, 0, 0, .45) !important; background-image: none !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"] {
  background: rgba(0, 255, 0, .45) !important; background-image: none !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutFooter"] {
  background: rgba(0, 0, 255, .45) !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutAttachments"] {
  background: rgba(255, 255, 0, .45) !important;
}
`;

const out = await evalJs(`(() => {
  const id = 'cwpe-probe-paint';
  document.getElementById(id)?.remove();
  ${mode === 'off' ? "return 'off';" : `
  const st = document.createElement('style');
  st.id = id; st.textContent = ${JSON.stringify(css)};
  (document.head || document.documentElement).appendChild(st);
  return 'on';
  `}
})()`);
console.log('paint:', out);
ws.close();
process.exit(0);