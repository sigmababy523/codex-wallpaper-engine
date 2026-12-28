// tools/verify-auto-preview-cleanup.mjs —— 自动预览无头浏览器生命周期守卫测试。
//
// 为什么要有它：自动预览每批会起一个无头 Edge/Chrome（约 14 个进程、独立
// %TEMP%\cwpe-preview-* 配置目录）。旧实现只用 Browser.close + child.kill，
// 遇到 launcher 交接/宿主异常退出/清理失败时进程和目录会一直堆积（用户现场
// 出现 200+ Edge 进程、452 个残留配置目录）。这里钉住：
//   1) 按 profile 命令行找回并 /T /F 杀整棵进程树；
//   2) 每批启动前先清扫残留，清不干净就不允许再开新浏览器；
//   3) 关闭后验证进程与目录真的消失，否则报失败并退避；
//   4) 没有可用素材源的条目不再反复触发无意义启动。
//
// 用法：node tools/verify-auto-preview-cleanup.mjs
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { __test as t } from '../server/auto-preview.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(HERE, '..', 'server', 'auto-preview.mjs'), 'utf8');

let passed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); return; }
  failures.push(name + (detail ? ' — ' + detail : ''));
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}

/* ── static guards ───────────────────────────────────────────────────────── */
ok('profile 前缀是 cwpe-preview-', /const PROFILE_PREFIX = 'cwpe-preview-';/.test(SRC));
ok('进程扫描按 profile 命令行匹配', SRC.includes('Get-CimInstance Win32_Process') && SRC.includes('CWPE_SCAN_NEEDLE'));
ok('Windows 结束进程树使用 taskkill /T /F', /killTree\(pid\)[\s\S]{0,400}'taskkill'[\s\S]{0,160}'\/T'[\s\S]{0,160}'\/F'/.test(SRC));
ok('进程存活判断用 kill(pid, 0)', /const pidAlive = \(pid\) => \{[\s\S]{0,160}process\.kill\(pid, 0\)/.test(SRC));
ok('存在孤儿清扫函数 sweepOrphans', /async function sweepOrphans/.test(SRC));
ok('孤儿清扫会删除残留 profile 目录', /async function sweepOrphans[\s\S]*?readdirSync\(tmpdir\(\)\)[\s\S]*?await rm\(/.test(SRC));
ok('关闭浏览器会按 profile 复扫进程', /async function releaseBrowserSession[\s\S]*?listPreviewProcesses\(session\.profile\)/.test(SRC));
ok('关闭后验证进程与目录，返回成功布尔', /const ok = !processesLeft && dirRemoved;[\s\S]{0,260}return ok;/.test(SRC));
ok('进程退出钩子同步硬杀活跃浏览器', /process\.once\('exit'[\s\S]{0,600}killTreeSync/.test(SRC));
ok('启动前先 ensureClean 并拒绝叠加新浏览器', /if \(!\(await ensureClean\('prelaunch'\)\)\) \{[\s\S]{0,120}return;/.test(SRC)
  && /async function ensureClean[\s\S]*?sweepOrphans[\s\S]*?if \(swept\.ok\)/.test(SRC));
ok('清理未完成时退避且重置清扫节流', /if \(!cleanupOk\) \{[\s\S]{0,120}lastSweepAt = 0;[\s\S]{0,120}delay = 60000;/.test(SRC));
ok('无可用的素材源不进入候选', /hasCaptureSource\(w\)/.test(SRC));
ok('候选按 id 去重', /seen\.has\(id\)/.test(SRC));
ok('不再有只杀直接子进程的裸 child.kill', !SRC.includes("child.kill('SIGKILL')"));

/* ── pure helpers ────────────────────────────────────────────────────────── */
ok('hasCaptureSource: scene 需要 live/video 源',
  t.hasCaptureSource({ type: 'scene', sceneLiveSrc: 'a' }) === true
  && t.hasCaptureSource({ type: 'scene', sceneVideo: 'b' }) === true
  && t.hasCaptureSource({ type: 'scene' }) === false);
ok('hasCaptureSource: web 需要 webLiveSrc',
  t.hasCaptureSource({ type: 'web', webLiveSrc: 'a' }) === true
  && t.hasCaptureSource({ type: 'web', sceneLiveSrc: 'a' }) === false);
ok('hasCaptureSource: video 需要 media',
  t.hasCaptureSource({ type: 'video', media: 'a' }) === true
  && t.hasCaptureSource({ type: 'video' }) === false
  && t.hasCaptureSource({ type: 'application' }) === false);

/* ── 只认浏览器进程：命令行里出现前缀的宿主机/终端不能被误杀 ─────────────── */
const N = 'cwpe-preview-AbC123';
const edgeRow = { pid: 4242, name: 'msedge.exe', cmd: `"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --headless=new --user-data-dir=C:\\Temp\\${N} --remote-debugging-port=0` };
const chromeRow = { pid: 4243, name: 'chrome.exe', cmd: `chrome.exe --user-data-dir=C:\\Temp\\${N}` };
const hostRow = { pid: 4244, name: 'DSH Desktop.exe', cmd: `"C:\\Program Files\\DSH\\DSH Desktop.exe" --workspace C:\\Temp\\${N}` };
const shellRow = { pid: 4245, name: 'pwsh.exe', cmd: `pwsh -Command node tools/verify.js --profile ${N}` };
const browserNoProfileRow = { pid: 4246, name: 'msedge.exe', cmd: 'msedge.exe https://example.com' };
ok('识别预览用 Edge', t.isPreviewBrowserRow(edgeRow, N) === true);
ok('识别预览用 Chrome', t.isPreviewBrowserRow(chromeRow, N) === true);
ok('非浏览器进程即使命令行含前缀也不匹配', t.isPreviewBrowserRow(hostRow, N) === false && t.isPreviewBrowserRow(shellRow, N) === false);
ok('浏览器命令行缺少 user-data-dir 时不匹配', t.isPreviewBrowserRow(browserNoProfileRow, N) === false);
ok('过滤不看进程自身', t.isPreviewBrowserRow(edgeRow, N) === true && t.isPreviewBrowserRow({ pid: process.pid, name: 'msedge.exe', cmd: edgeRow.cmd }, N) === false);
ok('POSIX 侧同样只认浏览器', t.isPreviewBrowserRow({ pid: 5001, name: '/opt/google/chrome/chrome', cmd: `/opt/google/chrome/chrome --user-data-dir=/tmp/${N}` }, N, true) === true
  && t.isPreviewBrowserRow({ pid: 5002, name: '/usr/bin/node', cmd: `node -e "console.log('${N}')"` }, N, true) === false);

/* ── live lifecycle (only when Edge/Chrome is installed) ─────────────────── */
const browser = t.findBrowser();
if (!browser) {
  console.log('skip dynamic: no Edge/Chrome on this machine');
} else {
  try {
    const s1 = await t.launchBrowser(browser, () => {});
    const procs1 = await t.listPreviewProcesses(s1.profile);
    ok('启动后的无头浏览器可被 profile 找到', procs1.length >= 1, `matched=${procs1.length}`);
    const swept = await t.sweepOrphans(() => {});
    const after1 = await t.listPreviewProcesses(s1.profile);
    ok('孤儿清扫会结束遗漏的整组浏览器', swept.ok === true && after1.length === 0, `after=${after1.length}`);
    ok('孤儿清扫会删掉遗漏的临时目录', !existsSync(s1.profile));
    try { s1.cdp.close(); } catch { /* ignored */ }
  } catch (err) {
    ok('孤儿清扫动态验证', false, String(err && err.stack || err).slice(0, 300));
  }

  try {
    const s2 = await t.launchBrowser(browser, () => {});
    const closed = await t.closeBrowser(s2, () => {});
    const after2 = await t.listPreviewProcesses(s2.profile);
    ok('closeBrowser 返回清理成功', closed === true);
    ok('closeBrowser 后没有残留进程', after2.length === 0, `after=${after2.length}`);
    ok('closeBrowser 后配置目录已删除', !existsSync(s2.profile));
  } catch (err) {
    ok('正常关闭动态验证', false, String(err && err.stack || err).slice(0, 300));
  }

  try {
    const clean = await t.sweepOrphans(() => {});
    ok('没有残留时 sweepOrphans 正常返回', clean.ok === true && clean.remaining === 0);
  } catch (err) {
    ok('空清扫验证', false, String(err && err.stack || err).slice(0, 300));
  }
}

if (failures.length) {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
console.log(`\n${passed} passed, 0 failed`);
