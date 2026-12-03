// 试验性补丁：把输入框内部的布局行（footer / attachments / adaptive footer）
// 强制透明、并把子层圆角收成与卡片一致。用来验证「黑色方角板」是否消失。
// 用法: node tools/cdp-probe-fix.mjs [on|off]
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

const S = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';
const css = [
  // 布局行不该有底色：底色只留给卡片本体（ComposerLayoutRoot）
  S + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) :is([class*="ComposerLayoutFooter"], [class*="ComposerLayoutAttachments"], [class*="AnimatedAdaptiveFooter"])'
    + ' { background-color: transparent !important; background-image: none !important; }',
  // 子层圆角继承卡片：16px 的 body 会在 22px 卡片角上露出四个暗楔形
  S + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }',
].join('\n');

const out = await evalJs(`(() => {
  const id = 'cwpe-probe-fix';
  document.getElementById(id)?.remove();
  ${mode === 'off' ? "return 'off';" : `
  const st = document.createElement('style');
  st.id = id; st.textContent = ${JSON.stringify(css)};
  (document.head || document.documentElement).appendChild(st);
  return 'on';
  `}
})()`);
console.log('probe-fix:', out);
ws.close();
process.exit(0);