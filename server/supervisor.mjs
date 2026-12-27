// supervisor.mjs —— 常驻守护，只做三件事：
//   1. 保住 catalog-guard / 壁纸宿主 / 注入器三个子进程，掉了就拉起来
//   2. 盯住 Codex 有没有调试端口（9229），没有就补上 —— 否则注入器永远连不上页面
//   3. 记日志
//
// 关于第 2 条：Codex++ 启动 Codex 自带 --remote-debugging-port=9229，装了它的用户什么都不用做。
// 没装 Codex++、直接从图标点开的 Codex 拿不到这个端口，注入器就干等 —— 这就是"没注入"的真因。
// 现在趁 Codex 刚起来（默认 45 秒内）带端口重启它；起太久了（怕打断输入）只提示不动手。
import { appendFileSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { request as httpRequest } from 'node:http';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codexMain, hasImage, portOpen, ps } from './lib/win.mjs';
import { ui } from './i18n.mjs';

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
 *  新进程把旧进程的宿主/注入器杀光，旧进程下一轮又拉起来，来回对撞。
 *
 *  但「端口被占」不等于「守护在跑」：父进程继承句柄、别的程序撞上这个端口，都会让
 *  bind 失败而实际上没人看守。所以先问一句，只有回 GATE_MARK 的才算同行。 */
const GATE_MARK = 'codexwp-supervisor';
const PORT_FILE = join(ROOT, 'data', 'supervisor.port');

function gateAlive(port) {
  return new Promise((resolve) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/', method: 'GET', timeout: 500 }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { buf += d; if (buf.length > 200) req.destroy(); });
      res.on('end', () => resolve(buf.includes(GATE_MARK)));
      res.on('error', () => resolve(false));
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
    req.end();
  });
}

/**
 * 选主不能用「端口探测」一个人扛：500ms 的探测在机器忙的时候会假失败，
 * 于是后来的实例另绑 9325/9326 也自称 primary —— 三份 supervisor 各拉一套子进程，
 * 两个 injector 抢同一条 CDP，表现就是时好时坏、日志成对 start。
 * 这里改成 pid 文件 + 存活判定：只要文件里的 pid 还活着，后来者一律待命；
 * 主进程一死，文件里的 pid 立刻不可用，5 秒内接管。
 */
const LOCK_FILE = join(ROOT, 'data', 'supervisor.lock');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 锁里记的 pid 可能早被别的进程复用（比如浏览器、助手程序），
 *  只问「这个 pid 还活着吗」会永远待命：宿主机/注入器起不来，壁纸整片消失。
 *  所以再核对一次它是不是本目录的 supervisor.mjs；查询失败时仍按存活处理，不抢锁。 */
const LOCK_CHECK = new Map();
function isSupervisorProcess(pid) {
  if (pid === process.pid) return true;
  const hit = LOCK_CHECK.get(pid);
  if (hit && Date.now() - hit.at < 10000) return hit.ok;
  let ok = true;
  try {
    const raw = ps(`Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object CommandLine | ConvertTo-Json -Compress`, 8000);
    const list = JSON.parse(raw || '[]');
    const row = Array.isArray(list) ? list[0] : list;
    const cl = String((row && row.CommandLine) || '');
    if (cl) ok = cl.includes(ROOT) && /supervisor\.mjs/.test(cl);
  } catch { /* 查询失败：保持原判断 */ }
  LOCK_CHECK.set(pid, { at: Date.now(), ok });
  return ok;
}

function lockOwner() {
  try {
    const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim());
    return pid && alive(pid) && isSupervisorProcess(pid) ? pid : 0;
  } catch { return 0; }
}

async function acquireLock() {
  let announced = false;
  let waits = 0;
  for (;;) {
    const owner = lockOwner();
    if (owner && owner !== process.pid) {
      if (!announced) {
        log(`已有 supervisor pid=${owner} 在跑，本实例待命（5s 轮询接管）`);
        announced = true;
      }
      // 待命也有寿命：launch-codex 每次启动都会顺手拉一份，没人清的话越积越多。
      // 3 分钟内主进程还没死就自己退，真出事由 5 分钟的看门狗任务补位。
      if (++waits >= 36) { log('待命 3 分钟没人交接，本实例退出'); process.exit(0); }
      await sleep(5000);
      continue;
    }
    try { writeFileSync(LOCK_FILE, String(process.pid)); } catch { /* ignore */ }
    await sleep(60);
    if (lockOwner() === process.pid) break;
  }
  for (let i = 0; i < 8; i++) {
    const port = LOCK_PORT + i;
    const srv = await new Promise((resolve) => {
      const s = createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        res.end(GATE_MARK);
      });
      s.once('error', () => resolve(null));
      s.listen(port, '127.0.0.1', () => resolve(s));
    });
    if (srv) return { mine: true, port, srv };
  }
  return { mine: true, port: LOCK_PORT, srv: null };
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

/**
 * 上一任 supervisor 被强杀时子进程会留下：按「本目录 + 三个脚本名」清一遍。
 * 过滤放在 Node 里做，别塞进 PowerShell 的 -like：命令行走引号里再转义反斜杠
 * 很容易变成 `*E:\\AI\\...*` 这种匹配不上的模式，那样等于没清，最后会剩两份
 * injector 抢同一条 CDP 连接（注入全超时的老毛病）。
 */
const ORPHAN_SCRIPT = /(catalog-guard|injector|standalone)\.mjs/;
function killOrphans() {
  const raw = ps(`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress`, 15000);
  let list = [];
  try { list = JSON.parse(raw || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = list ? [list] : [];
  const killed = [];
  for (const p of list) {
    const cl = String(p.CommandLine || '');
    if (!cl.includes(ROOT) || !ORPHAN_SCRIPT.test(cl)) continue;
    if (Number(p.ProcessId) === process.pid) continue;
    try {
      execSync(`taskkill /PID ${p.ProcessId} /F /T`, { windowsHide: true, timeout: 6000 });
      killed.push(p.ProcessId);
    } catch { /* ignore */ }
  }
  if (killed.length) log('orphans: killed ' + killed.join(','));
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
  const msg = ui([
    'Codex 正在运行，但没有开调试端口，壁纸注入不进去。',
    '',
    '修法一（装过 Codex++）：点 Codex++ 界面的「重启 Codex」。',
    '修法二：关掉 Codex，双击桌面「Codex 壁纸」图标重新打开。',
    '',
    '虚拟账号模式下会自动走 Codex++ 那条路：它启动 Codex 时除了调试端口还带',
    '--ignore-certificate-errors-spki-list，缺了它 Codex 会掉回登录页。',
  ].join('\n'), [
    'Codex is running, but its debug port is off, so the wallpaper cannot be injected.',
    '',
    'Fix 1 (if Codex++ is installed): click "Restart Codex" in the Codex++ window.',
    'Fix 2: close Codex, then double-click the "Codex Wallpaper" desktop icon to reopen it.',
    '',
    'Virtual-account mode goes through Codex++: when it launches Codex it also passes',
    '--ignore-certificate-errors-spki-list; without it Codex falls back to the login page.',
  ].join('\n'));
  const title = ui('Codex++ 壁纸引擎', 'Codex++ Wallpaper Engine');
  try {
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('${msg.replace(/'/g, "''")}','${title.replace(/'/g, "''")}')`],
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

  // Codex++ 管理器的真实镜像名是 codex-plus-plus.exe（Tauri 打包），
  // 老写法 'Codex++.exe' 永远匹配不到，等于没在判断 Codex++ 在不在。
  const up = hasImage('codex-plus-plus.exe') || hasImage('Codex++.exe') || hasImage('ChatGPT.exe');
  if (up !== lastCodexUp) {
    lastCodexUp = up;
    log(`codex up=${up}`);
  }
  if (!up || !AUTO_ATTACH) return;
  if (await portOpen(PORT)) return;
  const info = codexMain();
  if (!info) return;
  // 只管「运行多久」是不够的：用户先开 Codex、几分钟后 supervisor 才被看门狗拉起来时，
  // age 早就超过 grace，原来只会弹一个提示框 —— 那就等于「普通模式永远不注入」。
  // 改成按 pid 记账：同一个 pid 最多修两轮，修不动才提示，既不无限重启也不会漏。
  if ((attachTries.get(info.pid) || 0) >= 2) { hintOnce(info.pid); return; }
  tryAttach(info);
}

const shutdown = () => {
  stop(hostPid, 'host');
  stop(injPid, 'injector');
  stop(guardPid, 'catalog-guard');
  try {
    if (Number(readFileSync(LOCK_FILE, 'utf8').trim()) === process.pid) unlinkSync(LOCK_FILE);
  } catch { /* ignore */ }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// 一条没接住的反常就整条链静默消失，是这一轮「突然不注入」的第二个来源：
// 首轮 tick() 没有 catch，端口查询抛一次异常 node 就直接退出，日志里只剩半行。
process.on('unhandledRejection', (e) => log('unhandled rejection: ' + (e && e.message || e)));
process.on('uncaughtException', (e) => log('uncaught exception: ' + (e && e.message || e)));

/**
 * 抢占网关。拿不到就在原地等，不要退出 —— 这是「壁纸突然不注入」的主因：
 * 开机任务与启动文件夹快捷方式同时拉起两个实例，先到的占住 9324，后到的直接
 * process.exit(0)；先到的那份往往是从某个会话 shell 里起的，shell 一关它就没了，
 * 于是整条链没有任何东西在跑，用户自己点开的 Codex（不带调试端口）再没人补端口。
 * 现在后到的那份作为待命进程留着，前一份死了 15 秒内接管。
 */
/**
 * 抢占：acquireLock 内部已经把「主进程还活着」的情况处理成原地待命，
 * 这里只需要等它返回 —— 返回就说明本进程是唯一的主。
 */
const lock = await acquireLock();
try { writeFileSync(PORT_FILE, String(lock.port)); } catch { /* ignore */ }
log('supervisor started (gate=' + lock.port + ' autoAttach=' + AUTO_ATTACH + ' grace=' + GRACE_SECONDS + 's)');
killOrphans();
ensureLoopbackExempt();
/**
 * 同一时刻只跑一轮 tick。tick 里有 await（查端口/查进程），上一轮还没走完下一轮就进来了：
 * 两边都看到 injector 还没起来，就会各拉一份，两份抢同一条 CDP 连接 —— 这是
 * 「日志里成对出现 start injector」和注入超时的来源。
 */
let ticking = false;
async function tickGuarded() {
  if (ticking) return;
  ticking = true;
  try {
    await tick();
  } catch (e) {
    log('tick error: ' + (e && e.message || e));
  } finally {
    ticking = false;
  }
}
tickGuarded();
setInterval(tickGuarded, 5000);
