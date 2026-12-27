/**
 * setup.mjs — 安装的四步，既是库也是 CLI。
 *
 * GUI（server/setup/install-gui.ps1）通过 `node setup.mjs --json` 逐段驱动；
 * 命令行直接跑 `node server/setup.mjs` 就是一次性装完并自检；
 * `--verify` 只自检不安装。
 *
 * 四步固定是这样，顺序不能换：
 *   1. 注册开机任务 + 给 Codex 开本地回环豁免（缺了就 fetch 不到 127.0.0.1）
 *   2. 起 supervisor / 宿主(9327) / 注入器
 *   3. 带调试端口启动 Codex
 *   4. 连 CDP 确认页面里真的有客户端
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codexMain, killCodex, portOpen, ps, waitPort } from './lib/win.mjs';
import { ui } from './i18n.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT_HOST = Number(process.env.CODEXP_WE_PORT || 9327);
const PORT_CDP = Number(process.env.CODEXP_CDP_PORT || 9229);
const PKG = 'OpenAI.Codex_2p2nqsd0c76g0';

/** 1. 注册任务 + 回环豁免。要求管理员权限。 */
function stepTasks(root = ROOT) {
  const installer = join(root, 'server', 'setup', 'install-tasks.ps1');
  if (!existsSync(installer)) return { ok: false, detail: ui('找不到 server\\setup\\install-tasks.ps1', 'Missing server\\setup\\install-tasks.ps1') };
  try {
    execFileSync(ps_exe(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installer, '-Root', root], {
      windowsHide: true, timeout: 120000,
    });
  } catch (err) {
    return { ok: false, detail: String(err && err.message || err).slice(0, 200) };
  }
  // 回环豁免单独复核：注册脚本可能因为权限或路径问题跳过它，缺了它页面拿不到数据。
  const listed = ps('CheckNetIsolation.exe LoopbackExempt -s 2>&1 | Out-String');
  if (listed.toLowerCase().includes(PKG.toLowerCase())) return { ok: true, detail: ui('计划任务已注册，回环豁免已在', 'Scheduled task registered; loopback exemption already present') };
  ps(`CheckNetIsolation.exe LoopbackExempt -a -n=${PKG}`);
  return { ok: true, detail: ui('计划任务已注册，已补上回环豁免', 'Scheduled task registered; loopback exemption added') };
}

function ps_exe() {
  return process.env.SystemRoot
    ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : 'powershell.exe';
}

/** 2. supervisor / 宿主 / 注入器就位。supervisor 会自己把另外两个拉起来。 */
async function stepStack(root = ROOT) {
  const running = ps("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { $_.CommandLine }");
  if (!/supervisor\.mjs/.test(running)) {
    const state = ps('schtasks /query /tn CodexPP-Supervisor /fo LIST 2>$null | Select-String Status');
    if (/Running|准备|就绪/i.test(state)) {
      ps('schtasks /run /tn CodexPP-Supervisor');
    } else {
      const node = process.execPath;
      spawn(node, [join(root, 'server', 'supervisor.mjs')], {
        detached: true, stdio: 'ignore', windowsHide: true, cwd: join(root, 'server'),
      }).unref();
    }
  }
  const ok = await waitPort(PORT_HOST, 30);
  return { ok, detail: ok ? ui(`壁纸宿主就绪（${PORT_HOST}）`, `Wallpaper host ready (${PORT_HOST})`) : ui(`壁纸宿主没起来（${PORT_HOST}）`, `Wallpaper host did not start (${PORT_HOST})`) };
}

/** 3. 带端口启动 Codex。已有端口就直接返回。 */
async function stepCodex(root = ROOT) {
  if (await portOpen(PORT_CDP)) return { ok: true, detail: ui(`Codex 已带调试端口在跑（${PORT_CDP}）`, `Codex is already running with the debug port (${PORT_CDP})`) };
  try {
    const out = execFileSync(process.execPath, [join(root, 'server', 'launch-codex.mjs'), '--force'], {
      encoding: 'utf8', timeout: 90000, cwd: join(root, 'server'),
    });
    const line = out.trim().split('\n').filter(Boolean).pop() || '';
    return { ok: await portOpen(PORT_CDP), detail: line.slice(0, 120) };
  } catch (err) {
    return { ok: false, detail: String(err && err.message || err).slice(0, 200) };
  }
}

/** 4. 页面里到底有没有客户端。最多等 30 秒。 */
async function stepVerify(seconds = 30) {
  let sawPage = false;
  for (let i = 0; i < seconds; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT_CDP}/json/list`, { signal: AbortSignal.timeout(900) })).json();
      const page = list.find((t) => t.type === 'page' && String(t.url).startsWith('app://'));
      if (!page) continue;
      sawPage = true;
      const booted = await new Promise((resolve) => {
        const sock = new WebSocket(page.webSocketDebuggerUrl);
        const timer = setTimeout(() => { try { sock.close(); } catch { /* ignore */ } resolve(false); }, 6000);
        sock.onopen = () => sock.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '!!window.__CWPE_BOOTED__', returnByValue: true } }));
        sock.onmessage = (ev) => {
          try {
            const m = JSON.parse(ev.data);
            if (m.id === 1) {
              clearTimeout(timer);
              try { sock.close(); } catch { /* ignore */ }
              resolve(!!(m.result && m.result.result && m.result.result.value));
            }
          } catch { /* ignore */ }
        };
        sock.onerror = () => { clearTimeout(timer); resolve(false); };
      });
      if (booted) return { ok: true, detail: ui('注入成功：页面里已经有壁纸客户端', 'Injection succeeded: the wallpaper client is now in the page') };
    } catch { /* ignore */ }
  }
  return {
    ok: false,
    detail: sawPage
      ? ui('页面在，但客户端没进来（看 injector.log）', 'The page is there, but the client did not load (check injector.log)')
      : ui('CDP 上没有 app:// 页面 —— Codex 可能停在登录/加载页，登录后注入器会自动补上', 'No app:// page on CDP — Codex may be on the login/loading page; the injector will fill in after login'),
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const verifyOnly = process.argv.includes('--verify');
  const noStart = process.argv.includes('--no-start');   // 安装窗口里取消勾选「启动 Codex」时用
  const say = (s) => console.log(s);
  const line = (r) => console.log(`  ${r.ok ? '[ok]' : ui('[失败]', '[failed]')} ${r.detail}`);
  let failed = 0;

  if (!verifyOnly) {
    say(ui('1/4 注册开机自启 + 本地回环豁免', '1/4 Register auto-start + local loopback exemption'));
    const r1 = stepTasks(ROOT); line(r1); if (!r1.ok) { process.exit(1); }
  }
  say(ui('2/4 启动后台服务（supervisor / 宿主 / 注入器）', '2/4 Start background services (supervisor / host / injector)'));
  const r2 = await stepStack(ROOT); line(r2); if (!r2.ok) failed++;
  if (!failed && !noStart) {
    say(ui('3/4 启动 Codex（带调试端口）', '3/4 Start Codex (with debug port)'));
    const r3 = await stepCodex(ROOT); line(r3); if (!r3.ok) failed++;
  }
  if (!failed && !noStart) {
    say(ui('4/4 自检注入结果', '4/4 Verify injection'));
    const r4 = await stepVerify(); line(r4); if (!r4.ok) failed++;
  }
  process.exit(failed ? 2 : 0);
}

export { killCodex, codexMain };