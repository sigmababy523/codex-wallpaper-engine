// 重载 app:// 页面并收集 console / 未捕获异常，用于排查 "ChatGPT hit a snag"。
// 用法: node tools/cdp-console.mjs
const port = process.env.CODEXP_CDP_PORT || 9229;
const waitMs = Number(process.argv[2] || 12000);

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
if (!page) { console.log('no app:// page'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const waiters = new Map();
const events = [];
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    events.push(`[exception] ${d.text} ${(d.exception?.description || '').split('\n').slice(0, 3).join(' | ')}`);
  }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
    events.push(`[console.${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 300));
  }
  if (m.method === 'Log.entryAdded') {
    const e = m.params.entry;
    events.push(`[log.${e.level}] ${e.text} ${e.url || ''}`.slice(0, 300));
  }
});
const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const t = setTimeout(() => { waiters.delete(mid); reject(new Error('timeout ' + method)); }, timeoutMs);
  waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
});

await send('Runtime.enable').catch(() => {});
await send('Log.enable').catch(() => {});
await send('Page.enable').catch(() => {});
await send('Page.reload', { ignoreCache: false }, 15000).catch((e) => console.error('reload:', e.message));
await new Promise((r) => setTimeout(r, waitMs));

const probe = await send('Runtime.evaluate', {
  expression: `JSON.stringify({ready:document.readyState,txt:(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,200),fab:!!document.querySelector('.cwpe-fab'),booted:!!window.__CWPE_BOOTED__})`,
  returnByValue: true,
}).catch((e) => ({ error: e.message }));
console.log('--- events ---');
console.log(events.slice(0, 40).join('\n') || '(none)');
console.log('--- probe ---');
console.log(probe.result?.result?.value ?? JSON.stringify(probe).slice(0, 300));
ws.close();
process.exit(0);