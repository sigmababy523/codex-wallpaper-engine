/**
 * launch-codex.mjs — 让 Codex 带上调试端口（9229）启动，注入器才有门可进。
 *
 * 谁需要它：
 *   · 没装 Codex++ 的用户 —— 从图标点开的 Codex 没有 --remote-debugging-port；
 *   · 装了 Codex++ 的用户本来就有，这里会直接返回（端口已在）。
 *
 * 参数串是从 Codex++ 启动的真实进程命令行抄来的，一字不差。
 *
 * 提权问题：管理员身份直接 spawn 会让 Codex 带提权令牌，它连不上自己的 host 服务，
 * 弹 "Connection for host ID local not found" 然后崩。提权时改成「写临时 VBS → 交给
 * explorer.exe 执行」：explorer 跑在普通用户会话里，拉起的 Codex 是中等完整性。
 *
 * 用法：
 *   node server/launch-codex.mjs           启动（已在带端口运行则直接返回）
 *   node server/launch-codex.mjs --force   先关掉现有 Codex 再带端口启动
 *   node server/launch-codex.mjs --check   只报告状态，不启动
 */
import { spawn } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activateCodex, codexMain, findCodexAlias, findCodexLauncher, isElevated, killCodex, portOpen, waitPort } from './lib/win.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const FORCE = process.argv.includes('--force');
const CHECK = process.argv.includes('--check');
const PORT = Number(process.env.CODEXP_CDP_PORT || 9229);
const LOCK_PORT = Number(process.env.CODEXP_SUPERVISOR_PORT || 9324);

const ARGS = [
  `--remote-debugging-port=${PORT}`,
  `--remote-allow-origins=http://127.0.0.1:${PORT}`,
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--do-not-de-elevate',
];

/** 提权时走 explorer + VBS 降权启动：explorer 在普通用户会话里，Codex 自然是中等完整性。
 *  窗口样式必须是 1（显示）：0 是 SW_HIDE，会把 Codex 主窗口一起藏掉，
 *  用户看到"点了没反应"，再点一次就多开一个实例。 */
function launchViaExplorer(exe) {
  const vbs = join(ROOT, 'data', 'launch-codex-tmp.vbs');
  const quote = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const body = [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run ${quote(quote(exe) + ' ' + ARGS.join(' '))}, 1, False`,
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

/** 守护不在就顺手拉起来（9324 是它的单实例闸门）。
 *  这样「双击桌面 Codex 壁纸」一条路径就够，不用指望计划任务还在 ——
 *  那个任务被别的卸载程序顺手删过一次，壁纸就整夜没起来。 */
async function ensureSupervisor() {
  if (await portOpen(LOCK_PORT)) return true;
  try {
    spawn(process.execPath, [join(HERE, 'supervisor.mjs')], {
      detached: true, stdio: 'ignore', windowsHide: true, cwd: HERE,
    }).unref();
    return await waitPort(LOCK_PORT, 10);
  } catch {
    return false;
  }
}

if (CHECK) {
  console.log(JSON.stringify({ exe, viaAlias, cdp, pid: main && main.pid, elevated }));
  process.exit(cdp ? 0 : 2);
}

if (!exe) {
  console.log('找不到 Codex 安装（Get-AppxPackage 里没有 OpenAI.Codex）。先装一次 Codex 桌面版。');
  process.exit(1);
}
await ensureSupervisor();
if (cdp) {
  console.log(`Codex 已经带着调试端口在跑（${PORT}），注入器能连上，不用再启动。`);
  process.exit(0);
}
if (main) {
  if (!FORCE) {
    console.log('Codex 正在运行，但没有调试端口（不是本工具启动的）。关掉它再启动，或加 --force 让本工具重启它。');
    process.exit(3);
  }
  console.log('先关掉现有的 Codex…');
  killCodex();
  await new Promise((r) => setTimeout(r, 1500));
}

// 首选：AppX 激活接口（等同点图标，参数照样带上）。这条路径下 Codex 是「本体实例」，
// 之后用户点原来的图标只会把窗口叫到前面，不会另起一个，也不会弹 host 连接错误。
const act = activateCodex(ARGS.join(' '));
console.log('激活：' + act.detail);
let vbs = '';
if (!act.ok) {
  console.log('AppX 激活没有成功，回退直接启动：' + exe);
  try {
    if (elevated) {
      console.log('（当前是管理员身份 —— 走 explorer 降权启动，避免 Codex 连不上自己的 host 服务）');
      vbs = launchViaExplorer(exe);
    } else {
      spawn(exe, ARGS, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    }
  } catch (err) {
    console.log('启动失败：' + (err && err.message || err));
    process.exit(1);
  }
}

const ok = await waitPort(PORT, 20);
if (vbs && existsSync(vbs)) { try { unlinkSync(vbs); } catch { /* ignore */ } }

if (ok) {
  console.log(`已启动，调试端口 ${PORT} 就绪，注入器会自动接管。`);
  process.exit(0);
}
console.log(`Codex 起来了，但 ${PORT} 端口还没就绪（可能被杀软/策略拦了）。稍等几秒或重启一次。`);
process.exit(4);