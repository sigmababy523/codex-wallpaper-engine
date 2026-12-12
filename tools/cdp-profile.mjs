import { setTimeout as delay } from 'node:timers/promises';

const LIST = 'http://127.0.0.1:9229/json/list';
const targets = await (await fetch(LIST)).json();
const page = targets.find((t) => t.type === 'page' && /^(app|chrome):\/\//.test(t.url) && t.webSocketDebuggerUrl);
if (!page) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
};
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res, rej) => pending.set(mid, { res, rej }));
}
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })).result?.value;

await send('Runtime.enable');
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 200 });
await send('Profiler.start');
await ev(`(function(){var b=Array.from(document.querySelectorAll('button')).find(function(x){return /侧边栏|sidebar/i.test(x.getAttribute('aria-label')||'')});if(b)b.click();return 1})()`);
await delay(900);
await ev(`(function(){var b=Array.from(document.querySelectorAll('button')).find(function(x){return /侧边栏|sidebar/i.test(x.getAttribute('aria-label')||'')});if(b)b.click();return 1})()`);
await delay(900);
const { profile } = await send('Profiler.stop');
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
const total = profile.samples.length;
for (const s of profile.samples) {
  const n = byId.get(s);
  if (!n) continue;
  const cf = n.callFrame;
  const key = (cf.functionName || '(anon)') + ' @ ' + (cf.url ? cf.url.split('/').pop() : '') + ':' + (cf.lineNumber + 1);
  self.set(key, (self.get(key) || 0) + 1);
}
const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${(v * 100 / total).toFixed(1)}%  ${v}  ${k}`);
console.log('samples', total, 'interval 200us');
console.log(rows.join('\n'));
ws.close();