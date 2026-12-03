/**
 * lib/win.mjs — 三个进程（setup / launch-codex / supervisor）共用的 Windows 小工具。
 *
 * 抽出来的原因：这三处原来各自抄了一份 ps() / portOpen() / isElevated() / codexMain()，
 * 改一处漏两处（回环豁免的 bug 就是这么来的）。现在只有这一份实现。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PS_EXE = process.env.SystemRoot
  ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  : 'powershell.exe';

/** 跑一段 PowerShell，返回 trim 过的 stdout；失败返回空串（不抛）。 */
export function ps(script, timeout = 20000) {
  try {
    return execFileSync(PS_EXE, ['-NoProfile', '-Command', script], {
      encoding: 'utf8', windowsHide: true, timeout,
    }).trim();
  } catch { return ''; }
}

/** 9229 这类端口有没有人监听。纯 socket 探测，不起子进程。 */
export function portOpen(port, timeout = 700) {
  return new Promise((resolve) => {
    // 延迟引入，避免只用 ps() 的调用方也要付模块加载代价
    import('node:net').then(({ connect }) => {
      const sock = connect({ host: '127.0.0.1', port });
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        try { sock.destroy(); } catch { /* ignore */ }
        resolve(v);
      };
      sock.setTimeout(timeout);
      sock.once('connect', () => finish(true));
      sock.once('timeout', () => finish(false));
      sock.once('error', () => finish(false));
    }).catch(() => resolve(false));
  });
}

export async function waitPort(port, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

export function isElevated() {
  return ps('([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)') === 'True';
}

/** Codex 的 exe 路径：先问 AppX，再扫 WindowsApps 目录。找不到返回空串。 */
export function findCodexExe() {
  const loc = ps('(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation');
  if (loc) {
    const exe = `${loc}\\app\\ChatGPT.exe`;
    if (ps(`Test-Path '${exe}'`) === 'True') return exe;
  }
  const fallback = ps("Get-ChildItem 'C:\\Program Files\\WindowsApps' -Directory -Filter 'OpenAI.Codex_*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName");
  return fallback ? `${fallback}\\app\\ChatGPT.exe` : '';
}

/**
 * Codex 的「应用执行别名」（App Execution Alias）—— 启动它才带着包身份。
 *
 * 为什么要用它而不是直接跑 WindowsApps 里的 ChatGPT.exe：
 *   直接跑 exe 会绕开 AppX 激活，进程没有包身份。之后用户点原来的图标时，系统把那个
 *   无身份的进程当成「应用实例」，它注册的 host 通道对不上，就弹
 *   `Connection for host ID local not found`；而且单实例互斥认不到，点几次就多开几个实例。
 *   走别名 = 和点图标同一套注册流程，单实例、host、IPC 全对得上。
 */
export function findCodexAlias() {
  const root = join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps');
  // 注意：AppX 别名是重解析点，fs.existsSync 会去解析目标然后返回 false，
  // 只能用 lstat 判断它存在。
  const exists = (p) => { try { lstatSync(p); return true; } catch { return false; } };
  const direct = join(root, 'chatgpt-desktop.exe');
  if (exists(direct)) return direct;
  // 别名可能改名：在包别名目录里找任意 .exe
  const out = ps(`Get-ChildItem '${root}\\OpenAI.Codex_*' -Filter *.exe -File -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName`);
  return out && exists(out) ? out : '';
}

/** 启动 Codex 时优先用它：别名 → 直接 exe（老版本没有别名时兜底）。 */
export function findCodexLauncher() {
  return findCodexAlias() || findCodexExe();
}

/** Codex 的 AUMID（包族名!AppId）—— AppX 激活接口要的就是它。 */
export function codexAumid() {
  const pfn = ps('(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).PackageFamilyName');
  return pfn ? `${pfn}!App` : '';
}

/**
 * 用 AppX 激活接口启动 Codex，并把参数原样带进命令行。
 *
 * 为什么不 spawn exe：绕过 AppX 激活的进程没有包身份，用户点原来的图标时系统会
 * 另起一个实例，还会弹 `Connection for host ID local not found`；多点是多开。
 * ActivateApplication 走的是和点图标同一条注册路径，所以「带调试端口」和「是本体实例」
 * 同时成立。
 *
 * @returns {{ ok: boolean, detail: string }}
 */
export function activateCodex(extraArgs = '') {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'activate-appx.ps1');
  const aumid = codexAumid();
  if (!aumid) return { ok: false, detail: 'no-aumid' };
  try {
    const out = execFileSync(PS_EXE, [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
      '-Aumid', aumid, '-Arguments', extraArgs,
    ], { encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim();
    return { ok: out.startsWith('OK'), detail: out };
  } catch (err) {
    return { ok: false, detail: String((err && err.message) || err) };
  }
}

/** Codex 主进程（排除 --type= 的渲染/GPU 子进程）：{ pid, age } 或 null。 */
export function codexMain() {
  const out = ps([
    "$p = Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" -ErrorAction SilentlyContinue |",
    "  Where-Object { $_.CommandLine -notlike '*--type=*' } | Select-Object -First 1",
    'if (-not $p) { "" } else { $age = [int]((Get-Date) - $p.CreationDate).TotalSeconds; "$($p.ProcessId) $age" }',
  ].join('\n'));
  if (!out) return null;
  const [pid, age] = out.split(/\s+/).map(Number);
  return pid ? { pid, age: Number.isFinite(age) ? age : 0 } : null;
}

export function killCodex() {
  ps('Stop-Process -Name ChatGPT -Force -ErrorAction SilentlyContinue');
}

/** tasklist 有没有这个镜像名（Codex++ 是 Codex++.exe，Codex 本体是 ChatGPT.exe）。 */
export function hasImage(image) {
  try {
    const out = execFileSync('tasklist', ['/NH', '/FI', `IMAGENAME eq ${image}`], {
      encoding: 'utf8', windowsHide: true, timeout: 6000,
    });
    return out.toLowerCase().includes(image.toLowerCase());
  } catch { return false; }
}

/** 本机 node 候选：随包 runtime → Program Files → PATH。找不到返回空串。 */
export function findNode(root) {
  const hits = [
    join(root, 'runtime', 'node.exe'),
    'C:\\Program Files\\nodejs\\node.exe',
  ];
  for (const p of hits) if (existsSync(p)) return p;
  const onPath = ps('(Get-Command node -ErrorAction SilentlyContinue).Source');
  return onPath && existsSync(onPath) ? onPath : '';
}