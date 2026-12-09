// supervisor.mjs —— 常驻守护，只做三件事：
//   1. 保住 catalog-guard / 壁纸宿主 / 注入器三个子进程，掉了就拉起来
//   2. 盯住 Codex 有没有调试端口（9229），没有就补上 —— 否则注入器永远连不上页面
//   3. 记日志
//
// 关于第 2 条：Codex++ 启动 Codex 自带 --remote-debugging-port=9229，装了它的用户什么都不用做。
// 没装 Codex++、直接从图标点开的 Codex 拿不到这个端口，注入器就干等 —— 这就是"没注入"的真因。
// 现在趁 Codex 刚起来（默认 45 秒内）带端口重启它；起太久了（怕打断输入）只提示不动手。
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codexMain, hasImage, portOpen, ps } from './lib/win.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const LOG = join(ROOT, 'supervisor.log');
const log = (m) => {
  try { appendFileSync(LOG, new Date().toISOString() + ' ' + m + '\n'); } catch { /* ignore */ }
};

const HOST = join(HERE, 'standalone.mjs');
const INJECTOR = join(HERE, 'injector.mjs');
// Codex++ 每次启动 Codex 都会把 catalog 写成带裸 null 的数组，Codex 解析失败就不启动
// （页面全黑，壁纸自然没影）。它必须比 Codex 先起来，所以挂在这里。
const GUARD = join(HERE, 'catalog-guard.mjs');
const LAUNCHER = join(HERE, 'launch-codex.mjs');
const PORT = Number(process.env.CODEXP_CDP_PORT || 9229);
const LOCK_PORT = Number(process.env.CODEXP_SUPERVISOR_PORT || 9324);

/** 单实例闸门：抢到 9324 的那个才是正主。
 *  没有它，任务计划 + 启动文件夹两条自启同时生效时会互相 killOrphans 打架：
 *  新进程把旧进程的宿主/注入器杀光，旧进程下一轮又拉起来，来回对撞。 */
function acquireLock() {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(null));
    srv.listen(LOCK_PORT, '127.0.0.1', () => resolve(srv));
  });
}

function cfg() {
  try { return JSON.parse(readFileSync(join(ROOT, 'data', 'config.json'), 'utf8')); } catch { return {}; }
}
const AUTO_ATTACH = cfg().autoRelaunchCodex !== false;     // 默认开
const GRACE_SECONDS = Number(cfg().attachGraceSeconds || 45);

let hostPid = 0;
let injPid = 0;
let guardPid = 0;
let lastCodexUp = null;
const attachTries = new Map();   // codex pid -> 已尝试次数
let hintedPid = 0;
const backoff = new Map();       // name -> { at, until, tries }

const alive = (pid) => {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};

function start(file, name) {
  const b = backoff.get(name);
  if (b && b.until > Date.now()) return 0;
  try {
    const child = spawn(process.execPath, [file], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: HERE,
    });
    child.unref();
    log(`start ${name} pid=${child.pid}`);
    backoff.set(name, { at: Date.now(), until: 0, tries: (b ? b.tries : 0) + 1 });
    return child.pid;
  } catch (err) {
    log(`start ${name} failed: ${err.message}`);
    backoff.set(name, { at: Date.now(), until: Date.now() + 30000, tries: (b ? b.tries : 0) + 1 });
    return 0;
  }
}

/** 子进程起来几秒就没了（端口被占、依赖缺失）：退避 30 秒，别每轮重拉。 */
function noteDead(name, pid) {
  if (!pid) return;
  const b = backoff.get(name);
  if (b && Date.now() - b.at < 8000) {
    b.until = Date.now() + 30000;
    log(`${name} pid=${pid} 秒退，退避 30s（累计 ${b.tries} 次）`);
  }
}

function stop(pid, name) {
  if (!pid) return;
  try {
    execSync(`taskkill /PID ${pid} /F /T`, { windowsHide: true, timeout: 6000 });
    log(`stop ${name} pid=${pid}`);
  } catch { /* ignore */ }
}

/** 上一任 supervisor 被强杀时子进程会留下：按「本目录 + 三个脚本名」清一遍。 */
function killOrphans() {
  const script = [
    `$me = ${process.pid}`,
    `Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |`,
    `  Where-Object { $_.ProcessId -ne $me -and $_.CommandLine -like '*${ROOT.replace(/\\/g, '\\\\')}*' -and`,
    `    ($_.CommandLine -like '*catalog-guard.mjs*' -or $_.CommandLine -like '*injector.mjs*' -or $_.CommandLine -like '*standalone.mjs*') } |`,
    '  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "killed $($_.ProcessId)" }',
  ].join('\n');
  const out = ps(script, 15000);
  if (out) log('orphans: ' + out.replace(/\s+/g, ' ').slice(0, 200));
}

/** 回环豁免自愈：没有它，页面 fetch 不到 127.0.0.1:9327，表现就是"没有入口"。 */
function ensureLoopbackExempt() {
  const pkg = 'OpenAI.Codex_2p2nqsd0c76g0';
  const listed = ps('CheckNetIsolation.exe LoopbackExempt -s 2>&1 | Out-String');
  // 注意：CheckNetIsolation 打印的是全小写包名
  if (listed.toLowerCase().includes(pkg.toLowerCase())) return;
  ps(`CheckNetIsolation.exe LoopbackExempt -a -n=${pkg}`);
  log('loopback exempt 缺失 -> 已补上（' + pkg + '）');
}

function hintOnce(pid) {
  if (hintedPid === pid) return;
  hintedPid = pid;
  log(`codex pid=${pid} 无调试端口且已运行超过 ${GRACE_SECONDS}s —— 只提示不重启`);
  const msg = [
    'Codex 正在运行，但没有开调试端口，壁纸注入不进去。',
    '',
    '原因：这次是从图标/开始菜单直接打开的 Codex，没带 --remote-debugging-port。',
    '修法：关掉 Codex，双击桌面「Codex 壁纸」图标重新打开（会带端口启动）。',
  ].join('\n');
  try {
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('${msg.replace(/'/g, "''")}','Codex++ 壁纸引擎')`],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* ignore */ }
}

function tryAttach(info) {
  const tries = (attachTries.get(info.pid) || 0) + 1;
  attachTries.set(info.pid, tries);
  log(`codex pid=${info.pid} age=${info.age}s 无 9229，第 ${tries} 次带端口重启`);
  try {
    const out = execFileSync(process.execPath, [LAUNCHER, '--force'], {
      encoding: 'utf8', windowsHide: true, timeout: 90000, cwd: HERE,
    });
    log('attach: ' + out.replace(/\s+/g, ' ').slice(0, 300));
  } catch (err) {
    log('attach failed: ' + String(err && err.message || err).replace(/\s+/g, ' ').slice(0, 300));
  }
}

async function tick() {
  if (!alive(guardPid)) { noteDead('catalog-guard', guardPid); guardPid = start(GUARD, 'catalog-guard'); }
  // 宿主先看 9327：上一任 supervisor 的宿主可能还活着（supervisor 被杀时子进程会留下），
  // 这时再拉一个只会 EADDRINUSE 秒退。
  if (!alive(hostPid)) {
    noteDead('host', hostPid);
    hostPid = (await portOpen(9327)) ? 0 : start(HOST, 'host');
  }
  if (!alive(injPid)) { noteDead('injector', injPid); injPid = start(INJECTOR, 'injector'); }

  const up = hasImage('Codex++.exe') || hasImage('ChatGPT.exe');
  if (up !== lastCodexUp) {
    lastCodexUp = up;
    log(`codex up=${up}`);
  }
  if (!up || !AUTO_ATTACH) return;
  if (await portOpen(PORT)) return;
  const info = codexMain();
  if (!info) return;
  if (info.age > GRACE_SECONDS || (attachTries.get(info.pid) || 0) >= 2) { hintOnce(info.pid); return; }
  tryAttach(info);
}

const shutdown = () => {
  stop(hostPid, 'host');
  stop(injPid, 'injector');
  stop(guardPid, 'catalog-guard');
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const lock = await acquireLock();
if (!lock) process.exit(0);   // 已有 supervisor 在跑：静默退出，别抢子进程
log('supervisor started (autoAttach=' + AUTO_ATTACH + ' grace=' + GRACE_SECONDS + 's)');
killOrphans();
ensureLoopbackExempt();
tick();
setInterval(() => { tick().catch((e) => log('tick error: ' + (e && e.message || e))); }, 5000);