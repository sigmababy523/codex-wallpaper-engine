// 只监听，不重载：抓当前 app:// 页面接下来 N 秒内的 console / 异常。
// 用法: node tools/cdp-watch.mjs [seconds]
const port = process.env.CODEXP_CDP_PORT || 9229;
const waitMs = Number(process.argv[2] || 8000) ;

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
    events.push(`[exception] ${d.text} :: ${(d.exception?.description || '').split('\n').slice(0, 2).join(' | ')}`);
  }
  if (m.method === 'Runtime.consoleAPICalled') {
    events.push(`[console.${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 240));
  }
  if (m.method === 'Log.entryAdded') {
    const e = m.params.entry;
    events.push(`[log.${e.level}] ${e.text} ${e.url || ''}`.slice(0, 240));
  }
});
const send = (method, params = {}, timeoutMs = 15000) => new Promise((resolve, reject) => {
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

// 触发一次轻量渲染检查，让潜在错误暴露出来
const probe = await send('Runtime.evaluate', {
  expression: `JSON.stringify({ready:document.readyState,rootKids:document.getElementById('root')?.children.length??-1,txt:(document.body.innerText||'').slice(0,80),url:location.href})`,
  returnByValue: true,
}).catch(() => null);
console.log('probe:', probe?.result?.result?.value);

await new Promise((r) => setTimeout(r, waitMs));
console.log('--- events ---');
console.log(events.slice(0, 30).join('\n') || '(none)');
ws.close();
process.exit(0);