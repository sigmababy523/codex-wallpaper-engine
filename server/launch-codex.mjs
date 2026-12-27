/**
 * launch-codex.mjs — 让 Codex 带上调试端口（9229）启动，注入器才有门可进。
 *
 * 谁需要它：
 *   · 没装 Codex++ 的用户 —— 从图标点开的 Codex 没有 --remote-debugging-port；
 *   · 装了 Codex++ 的用户本来就有，这里会直接返回（端口已在）。
 *
 * 参数不是硬编码的：先读「正在跑的那个 Codex」的命令行，把它的开关全部保留，
 * 只替换我们管的那几个（调试端口 / allow-origins / 后台节流）。
 * 为什么必须这样：Codex++ 的虚拟账号模式会用
 *   --ignore-certificate-errors-spki-list=<hash>
 * 让 Codex 信任它自己的中间人证书。早期版本只带固定参数重启，这个开关被丢掉，
 * 客户端所有 chatgpt.com 请求证书失败，界面退回登录页 —— 虚拟账号模式直接失效。
 *
 * 虚拟账号模式下的启动策略（先做破坏性最小的）：
 *   1. 端口已经在了：什么都不做；
 *   2. 端口不在：先等 Codex++ 自己的接管（它会在 Codex 退出后带参数重起）；
 *   3. 等不到就点它界面上的「重启 Codex」（Codex 没跑时是「启动 Codex」）——
 *      Codex++ 只在它自己的启动流程里重建伪造登录态 + 证书参数，点它是唯一可靠入口；
 *   4. 还不行且带 --force：杀掉现有进程，用「原参数 + 我们的端口参数」走 AppX 激活，
 *      启动后再读一次页面横幅确认登录态是否真的带上了。
 *
 * 提权问题：管理员身份直接 spawn 会让 Codex 带提权令牌，它连不上自己的 host 服务，
 * 弹 "Connection for host ID local not found" 然后崩。提权时改成「写临时 VBS → 交给
 * explorer.exe 执行」：explorer 跑在普通用户会话里，拉起的 Codex 是中等完整性。
 *
 * 用法：
 *   node server/launch-codex.mjs                 启动（已在带端口运行则直接返回）
 *   node server/launch-codex.mjs --force         先关掉现有 Codex 再带端口启动
 *   node server/launch-codex.mjs --check         只报告状态，不启动
 *   node server/launch-codex.mjs --print-args    只打印将要使用的参数（排查兼容问题）
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activateCodex, codexMain, codexPlus, codexProcess, findCodexAlias, findCodexLauncher,
  isElevated, killCodex, launchViaCodexPlus, portOpen, waitPort,
} from './lib/win.mjs';
import { ui } from './i18n.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FORCE = process.argv.includes('--force');
const CHECK = process.argv.includes('--check');
const PRINT_ARGS = process.argv.includes('--print-args');
const DRY = process.argv.includes('--dry-run');
const PORT = Number(process.env.CODEXP_CDP_PORT || 9229);
const LOCK_PORT = Number(process.env.CODEXP_SUPERVISOR_PORT || 9324);
const ARGS_CACHE = join(ROOT, 'data', 'codex-args.json');

/** 我们自己要保证的开关。 */
const REQUIRED = [
  `--remote-debugging-port=${PORT}`,
  `--remote-allow-origins=http://127.0.0.1:${PORT}`,
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--do-not-de-elevate',
];

/** 这些由我们改写，不接受原进程的旧值（端口可能变、allow-origins 要跟端口一致）。 */
const MANAGED = [
  /^--remote-debugging-port(=|$)/,
  /^--remote-allow-origins(=|$)/,
  /^--disable-backgrounding-occluded-windows$/,
  /^--disable-renderer-backgrounding$/,
  /^--disable-background-timer-throttling$/,
  /^--do-not-de-elevate$/,
];

/** 保留原参数（含 Codex++ 的证书开关），去掉我们管的，再补上我们的。 */
function buildArgs(observed) {
  const keep = (observed || []).filter((a) => typeof a === 'string' && a && !MANAGED.some((re) => re.test(a)));
  const out = [];
  for (const a of [...keep, ...REQUIRED]) if (!out.includes(a)) out.push(a);
  return out;
}

/** 上次见到的 Codex 命令行：Codex 没在跑时，靠它把 Codex++ 的开关带回来。
 *  超过 7 天就当没有：Codex++ 换证书后旧的 spki 哈希会失效，宁可用默认参数。 */
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
function readArgsCache() {
  try {
    const rec = JSON.parse(readFileSync(ARGS_CACHE, 'utf8'));
    if (!Array.isArray(rec.args) || !rec.args.length) return null;
    if (!Number.isFinite(rec.at) || Date.now() - rec.at > CACHE_TTL_MS) return null;
    return rec;
  } catch { return null; }
}
function writeArgsCache(args) {
  try {
    if (!Array.isArray(args) || !args.length) return;
    mkdirSync(dirname(ARGS_CACHE), { recursive: true });
    writeFileSync(ARGS_CACHE, JSON.stringify({ at: Date.now(), args }, null, 2));
  } catch { /* ignore */ }
}

/** 提权时走 explorer + VBS 降权启动：explorer 在普通用户会话里，Codex 自然是中等完整性。
 *  窗口样式必须是 1（显示）：0 是 SW_HIDE，会把 Codex 主窗口一起藏掉，
 *  用户看到"点了没反应"，再点一次就多开一个实例。 */
function launchViaExplorer(exe, args) {
  const vbs = join(ROOT, 'data', 'launch-codex-tmp.vbs');
  const quote = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const body = [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run ${quote(quote(exe) + ' ' + args.join(' '))}, 1, False`,
    '',
  ].join('\r\n');
  writeFileSync(vbs, '\ufeff' + body, 'utf16le');
  spawn('explorer.exe', [vbs], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return vbs;
}

const exe = findCodexLauncher();
const viaAlias = !!findCodexAlias();
const cdp = await portOpen(PORT);
const main = codexMain();
const elevated = isElevated();
const live = codexProcess();
const plus = codexPlus();
const cached = readArgsCache();
if (live && live.args && live.args.length) writeArgsCache(live.args);

/** 参数来源：正在跑的进程 > 上次缓存 > 只有必需项。 */
const argSource = live && live.args.length ? 'running' : (cached ? 'cache' : 'default');
const args = buildArgs(live && live.args.length ? live.args : (cached ? cached.args : []));

/** 守护不在就顺手拉起来（9324 是它的单实例闸门，抢不到会退到 9325+，端口写在 data/supervisor.port）。
 *  这样「双击桌面 Codex 壁纸」一条路径就够，不用指望计划任务还在 ——
 *  那个任务被别的卸载程序顺手删过一次，壁纸就整夜没起来。 */
const GATE_MARK = 'codexwp-supervisor';
function gatePort() {
  try {
    const p = Number(readFileSync(join(ROOT, 'data', 'supervisor.port'), 'utf8').trim());
    if (p > 0 && p < 65536) return p;
  } catch { /* ignore */ }
  return LOCK_PORT;
}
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
async function ensureSupervisor() {
  if (await gateAlive(gatePort())) return true;
  try {
    spawn(process.execPath, [join(HERE, 'supervisor.mjs')], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: HERE,
    }).unref();
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      if (await gateAlive(gatePort())) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** 读 Codex 页面顶部那条登录态横幅：'ok' | 'no-auth' | 'unknown'。
 *  虚拟账号没接上时 Codex 不报错、只是发不出消息，用户看不出原因，所以启动完直接判一次。 */
async function authBanner() {
  if (typeof WebSocket !== 'function') return 'unknown';
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const pages = list.filter((p) => p.type === 'page' && String(p.url).startsWith('app://'));
    if (!pages.length) return 'unknown';
    pages.sort((a, b) => Number(b.url.includes('index.html')) - Number(a.url.includes('index.html')));
    const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
    const verdict = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve('unknown'), 5000);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression: 'document.body.innerText.includes("账户身份验证不可用") ? "no-auth" : "ok"',
            returnByValue: true,
          },
        }));
      });
      ws.addEventListener('message', (e) => {
        const m = JSON.parse(e.data);
        if (m.id === 1) { clearTimeout(timer); resolve(m.result?.result?.value || 'unknown'); }
      });
      ws.addEventListener('error', () => { clearTimeout(timer); resolve('unknown'); });
    });
    try { ws.close(); } catch { /* ignore */ }
    return verdict;
  } catch {
    return 'unknown';
  }
}

async function reportAuth() {
  await new Promise((r) => setTimeout(r, 6000));
  const health = await authBanner();
  if (health === 'no-auth') {
    console.log(ui('注意：Codex 里出现「账户身份验证不可用」——虚拟登录态没带上，点 Codex++ 的「重启 Codex」重开一次即可。', 'Note: "Account authentication unavailable" appeared in Codex — the virtual login state was not carried over. Click "Restart Codex" in Codex++ once.'));
    return false;
  }
  if (health === 'ok') console.log(ui('虚拟账号登录态正常。', 'Virtual account login state is OK.'));
  return true;
}

if (PRINT_ARGS) {
  console.log(args.join(' '));
  process.exit(0);
}

if (DRY) {
  // 只报「会怎么启动」，不动进程。排查虚拟账号模式兼容问题时先跑这个。
  const strategy = cdp ? 'noop'
    : (plus.running ? 'codexplus-takeover'
      : (main ? (FORCE ? 'self-restart' : 'refuse-no-port') : 'activate'));
  console.log(JSON.stringify({
    strategy, argSource, cdp, pid: main && main.pid,
    codexPlus: { running: plus.running, virtualAccount: plus.virtualAccount },
    args,
  }, null, 2));
  process.exit(0);
}

if (CHECK) {
  console.log(JSON.stringify({
    exe, viaAlias, cdp, pid: main && main.pid, elevated,
    codexPlus: { running: plus.running, virtualAccount: plus.virtualAccount },
    argSource, args,
  }));
  process.exit(cdp ? 0 : 2);
}

if (!exe) {
  console.log(ui('找不到 Codex 安装（Get-AppxPackage 里没有 OpenAI.Codex）。先装一次 Codex 桌面版。', 'Codex installation not found (no OpenAI.Codex in Get-AppxPackage). Install the Codex desktop app first.'));
  process.exit(1);
}
await ensureSupervisor();
if (cdp) {
  console.log(ui(`Codex 已经带着调试端口在跑（${PORT}），注入器能连上，不用再启动。`, `Codex is already running with the debug port (${PORT}); the injector can connect, no need to start it again.`));
  process.exit(0);
}

let ok = false;

// 只要 Codex++ 在跑，启动权就交给它 —— 与账号模式无关。
// 虚拟账号：伪造登录态（auth.json + 本地网关）和 MITM 证书参数（--ignore-certificate-errors-spki-list）
// 都在它启动 Codex 的那条流程里铺；第三方供应商：网关环境变量和 config.toml 重写也在那里；
// 保留账号：它只管给本地登录态放行，同样不该由我们杀重开。所以我们只做两步：等它、点它。
if (plus.running) {
  // 1) 先等：Codex 刚退出时 Codex++ 会自己接管重起（先裸拉一个再带参数重起），别抢在它前面动手。
  if (await waitPort(PORT, main ? 12 : 6)) {
    console.log(ui(`Codex 已经带着调试端口在跑（${PORT}），不用再启动。`, `Codex is already running with the debug port (${PORT}); no need to start it again.`));
    process.exit(0);
  }

  // 2) 再点：Codex++ 窗口里的「重启 Codex」（Codex 没跑时是「启动 Codex」）。
  //    这是虚拟账号模式下唯一能重建登录态的入口；UIA 按钮名随状态变，脚本里两种都认。
  const clicked = launchViaCodexPlus();
  console.log(ui('让 Codex++ 重启 Codex：', 'Asking Codex++ to restart Codex: ') + clicked.detail);
  if (clicked.ok && await waitPort(PORT, 30)) {
    console.log(ui(`已由 Codex++ 拉起，调试端口 ${PORT} 就绪，注入器会自动接管。`, `Started by Codex++; debug port ${PORT} is ready and the injector will take over.`));
    await reportAuth();
    process.exit(0);
  }

  if (main) {
    console.log(ui('Codex 在跑，但没有调试端口，Codex++ 也没把它接管回来。', 'Codex is running without a debug port, and Codex++ did not take it over.'));
    console.log(ui('点 Codex++ 窗口里的「重启 Codex」一次即可 —— 虚拟账号模式的登录态和证书参数只在它自己的启动流程里重建。', 'Click "Restart Codex" in the Codex++ window once — virtual-account login state and certificate arguments are only rebuilt in its own launch flow.'));
    if (!FORCE) process.exit(3);
    console.log(ui('（--force）现在关掉现有 Codex，用保留下来的 spki 参数自行启动…', '(--force) Closing the existing Codex now and launching it with the preserved spki arguments…'));
    killCodex();
    await new Promise((r) => setTimeout(r, 2500));
  }
  console.log(ui('Codex++ 没把 Codex 带起来，回退到自行启动（若提示登录态不可用，点一次「重启 Codex」）。', 'Codex++ did not start Codex; falling back to a direct launch (if login state is unavailable, click "Restart Codex" once).'));
} else if (main) {
  if (!FORCE) {
    console.log(ui('Codex 正在运行，但没有调试端口（不是本工具启动的）。关掉它再启动，或加 --force 让本工具重启它。', 'Codex is running without a debug port (not started by this tool). Close it and start again, or add --force to let this tool restart it.'));
    process.exit(3);
  }
  console.log(ui(`先关掉现有的 Codex…（参数来源：${argSource}）`, `Closing the existing Codex first… (argument source: ${argSource})`));
  killCodex();
  await new Promise((r) => setTimeout(r, 1500));
}

if (!ok) {
  // 首选：AppX 激活接口（等同点图标，参数照样带上）。这条路径下 Codex 是「本体实例」，
  // 之后用户点原来的图标只会把窗口叫到前面，不会另起一个，也不会弹 host 连接错误。
  const act = activateCodex(args.join(' '));
  console.log(ui('激活：', 'Activating: ') + act.detail);
  let vbs = '';
  if (!act.ok) {
    console.log(ui('AppX 激活没有成功，回退直接启动：', 'AppX activation failed; falling back to a direct launch: ') + exe);
    try {
      if (elevated) {
        console.log(ui('（当前是管理员身份 —— 走 explorer 降权启动，避免 Codex 连不上自己的 host 服务）', '(Running as administrator — launching through explorer with reduced privileges so Codex can reach its host service)'));
        vbs = launchViaExplorer(exe, args);
      } else {
        spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
      }
    } catch (err) {
      console.log(ui('启动失败：', 'Failed to start: ') + (err && err.message || err));
      process.exit(1);
    }
  }
  ok = await waitPort(PORT, 20);
  if (vbs && existsSync(vbs)) { try { unlinkSync(vbs); } catch { /* ignore */ } }
}

if (ok) {
  console.log(ui(`已启动，调试端口 ${PORT} 就绪，注入器会自动接管。`, `Started; debug port ${PORT} is ready and the injector will take over.`));
  if (plus.virtualAccount) await reportAuth();
  process.exit(0);
}
console.log(ui(`Codex 起来了，但 ${PORT} 端口还没就绪（可能被杀软/策略拦了）。稍等几秒或重启一次。`, `Codex started, but port ${PORT} is not ready yet (it may be blocked by antivirus or policy). Wait a few seconds or restart once.`));
process.exit(4);

