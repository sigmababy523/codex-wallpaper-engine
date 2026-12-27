// 自动更新的落尾步骤：静默运行安装包，装完重启壁纸服务栈。独立进程，不占着
// standalone 的事件循环；standalone 会被一起换掉，所以这里不能依赖它活着。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getUiLanguage, ui } from './i18n.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [installer, rootArg, version, oldPid] = process.argv.slice(2);
const root = rootArg || join(HERE, '..');
const resultFile = join(root, 'data', 'update-result.json');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function writeResult(obj) {
  try { writeFileSync(resultFile, JSON.stringify({ ...obj, version, time: Date.now() }), 'utf8'); } catch { /* ignore */ }
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function runInstaller() {
  return new Promise((resolve) => {
    let child;
    try {
      const args = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS', `/LANG=${getUiLanguage()}`];
      child = spawn(installer, args, { stdio: 'ignore', windowsHide: true });
    } catch (err) {
      resolve({ code: -1, error: String((err && err.message) || err) });
      return;
    }
    child.on('error', (err) => resolve({ code: -1, error: String((err && err.message) || err) }));
    child.on('exit', (code) => resolve({ code }));
  });
}

function stopStack() {
  return new Promise((resolve) => {
    const ps = `$root = ${psQuote(root)}; Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($root, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.CommandLine -match '(supervisor|injector|standalone|catalog-guard)\\.mjs' -and $_.ProcessId -ne ${process.pid} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    try {
      const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', ps], { stdio: 'ignore', windowsHide: true });
      c.on('error', () => resolve());
      c.on('exit', () => resolve());
    } catch { resolve(); }
  });
}

function startSupervisor() {
  const vbs = join(root, 'server', 'setup', 'launch-supervisor.vbs');
  if (!existsSync(vbs)) return;
  const wscript = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  try {
    const c = spawn(wscript, [vbs, root], { detached: true, stdio: 'ignore', windowsHide: true, cwd: root });
    c.unref();
  } catch { /* ignore */ }
}

(async () => {
  await wait(1200);
  const r = await runInstaller();
  if (r.code !== 0) {
    writeResult({ state: 'error', message: (r.error || ui(`安装程序退出码 ${r.code}`, `Installer exited with code ${r.code}`)).slice(0, 200) });
    return;
  }
  // 安装包已经落地到 Program Files；这次安装用的临时 setup 没用了，用户数据不在那里。
  try { unlinkSync(installer); } catch { /* ignore */ }
  // 新版 setup 已完成原位切换；旧安装包没有 hostPid，仍走原来的兜底流程。
  try {
    const info = JSON.parse(readFileSync(join(root, 'data', 'install.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (info.version === version && info.hostPid > 0 && info.hostPid !== Number(oldPid)) {
      process.kill(info.hostPid, 0);
      const res = await fetch('http://127.0.0.1:9327/cwpe/update/status', { signal: AbortSignal.timeout(3000) });
      if (res.ok && (await res.json()).current === version) return;
    }
  } catch { /* 服务异常时兜底重启 */ }
  await wait(400);
  await stopStack();
  await wait(1500);
  startSupervisor();
})();
