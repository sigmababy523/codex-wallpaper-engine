// 量「同一段壁纸、不同帧率档」的 CPU 占用：先切 15fps 抽帧副本，再切原片（显示器档）。
// 用法: node tools/measure-fps-load.mjs
const port = process.env.CODEXP_CDP_PORT || 9229;

async function cdpEval(expression) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
  if (!page) throw new Error('no app:// page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const waiters = new Map();
  ws.addEventListener('message', (ev) => {
    let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
    if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const mid = ++id;
    const t = setTimeout(() => reject(new Error('timeout ' + method)), 30000);
    waiters.set(mid, (m) => { clearTimeout(t); resolve(m); });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  ws.close();
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
}

const { execFileSync } = await import('node:child_process');
const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

function cpuSample() {
  const script = [
    "$p = Get-Process ChatGPT -ErrorAction SilentlyContinue;",
    "if (-not $p) { '0 1'; exit }",
    "$t = 0.0; foreach ($x in $p) { $t += $x.TotalProcessorTime.TotalMilliseconds }",
    "$c = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors;",
    "\"$t $c\"",
  ].join(' ');
  const out = execFileSync(ps, ['-NoProfile', '-Command', script]).toString().trim().split(/\s+/);
  return { ms: Number(out[0]) || 0, cores: Number(out[1]) || 1 };
}

async function measure(label, seconds) {
  const a = cpuSample();
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const b = cpuSample();
  const pct = ((b.ms - a.ms) / (seconds * 1000) / b.cores) * 100;
  const v = await cdpEval(`(() => { const v = document.querySelector('#cwpe-layer video'); return v ? { src: String(v.currentSrc).includes('/cwpe/transcoded/') ? 'transcoded' : 'original', paused: v.paused, playing: !v.paused } : null; })()`);
  console.log(`${label}: CPU ${pct.toFixed(2)}% of ${b.cores} cores  |  video=${JSON.stringify(v)}`);
  return pct;
}

const setFps = async (chip) => {
  await cdpEval(`(async () => {
    const b = document.querySelector('#cwpe-fps [data-fps="${chip}"]');
    if (!b) return 'no chip';
    b.click();
    await new Promise(r => setTimeout(r, 2000));
    // 确保真的在播（暂停档会写 state.playing=false）
    const v = document.querySelector('#cwpe-layer video');
    if (v && v.paused) { try { await v.play(); } catch (e) {} }
    await new Promise(r => setTimeout(r, 1500));
    const v2 = document.querySelector('#cwpe-layer video');
    return v2 ? { src: String(v2.currentSrc).includes('/cwpe/transcoded/') ? 'transcoded' : 'original', paused: v2.paused } : 'no-video';
  })()`);
  await new Promise((r) => setTimeout(r, 1500));
};

console.log('--- 15fps 抽帧副本 ---');
await setFps('15');
const a = await measure('15fps', 8);

console.log('--- 原片（显示器档，源 60fps）---');
await setFps('max');
const b = await measure('60fps', 8);

console.log(`\n结论：15fps ${a.toFixed(2)}% vs 60fps ${b.toFixed(2)}%  →  省 ${(b - a).toFixed(2)} 个百分点（${b > 0 ? Math.round((1 - a / b) * 100) : 0}%）`);