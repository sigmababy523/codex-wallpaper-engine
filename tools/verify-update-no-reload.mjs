// tools/verify-update-no-reload.mjs —— 更新后「主界面不显示」的回归守卫。
//
// 根因：更新后新旧客户端交接走的是 location.reload() / Page.reload。Codex 的渲染器
// 重载后要重新等宿主启动握手（appServices.startup.whenReady），这一步在已有窗口里
// 经常迟迟不回，主界面就卡在启动图形上（body[data-desktop-starting] + startup-loader），
// 只能重启 Codex。修法是：更新后一律就地换客户端（swapClient / 重注载荷），页面不重载。
//
// 这里把约束钉在源码 + 构建产物 + 载荷行为上：
//   1. 客户端源码与构建产物里不能再有 location.reload
//   2. watchInstall 成功分支不再刷新页面
//   3. 注入器 prepare / probe / satellite 的「客户端更新」走 swapClient（就地换新），不调 repairReload
//   4. repairReload 顶部有「主界面正常就跳过重载」的守卫
//   5. 载荷行为：同页面旧 key 存活时，新 key 会先释放旧实例再跑新源码；同 key 存活则跳过
//
// 用法：node tools/verify-update-no-reload.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildPayload } from '../server/inject-payload.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const INJECTOR = readFileSync(join(ROOT, 'server', 'injector.mjs'), 'utf8');
const CLIENT_SRC = readFileSync(join(ROOT, 'src', 'wallpaper-page.src.js'), 'utf8');
const CLIENT_BUNDLE = readFileSync(join(ROOT, 'server', 'wallpaper-page.js'), 'utf8');

let passed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); return; }
  failures.push(name + (detail ? ' — ' + detail : ''));
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function section(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  if (a < 0) return '';
  const b = src.indexOf(endMarker, a + startMarker.length);
  return b < 0 ? src.slice(a) : src.slice(a, b);
}

// ── 1. 客户端里不能再有整页刷新 ─────────────────────────────────────────────
ok('客户端源码无 location.reload', !/location\.reload\s*\(/.test(CLIENT_SRC));
ok('客户端构建产物无 location.reload', !/location\.reload\s*\(/.test(CLIENT_BUNDLE));

const watch = section(CLIENT_SRC, 'function watchInstall(', 'function watchPrepare(');
ok('watchInstall 存在', watch.length > 0);
ok('watchInstall 成功分支不刷新页面', !/location\.reload|正在刷新/.test(watch), '仍含刷新逻辑');
ok('watchInstall 成功分支就地交班文案', watch.includes('已更新到 v'));
ok('watchInstall 成功分支复位 updateBusy', /st\.current === version[\s\S]{0,400}updateBusy = false/.test(watch));

const chip = section(CLIENT_SRC, 'function showCspChip(', 'const AUTO_REPAIR_KEY');
ok('胶囊无宿主时的兜底不刷新页面', !/location\.reload/.test(chip));
ok('胶囊无宿主时的兜底给重启提示', chip.includes('重启 Codex'));

// ── 2. 注入器「客户端更新」一律就地换新 ──────────────────────────────────────
ok('存在 swapClient 就地换新', /async function swapClient\(/.test(INJECTOR));
const swap = section(INJECTOR, 'async function swapClient(', 'async function installBridge(');
ok('swapClient 不重载页面', !/Page\.reload|repairReload/.test(swap));
ok('swapClient 换代后校验 key', /st\.key === want/.test(swap));

const prepare = section(INJECTOR, 'async function prepare(', '// 连接是单飞的');
ok('prepare 存在', prepare.length > 0);
ok('prepare 的健康分支调用 swapClient', /st\.key !== want[\s\S]{0,200}swapClient\(/.test(prepare));
ok('prepare 不再调用 repairReload(客户端更新)', !/repairReload\('客户端更新'/.test(prepare));

const probe = section(INJECTOR, 'async function probeAndRepair(', '// ── 宿主看护');
ok('probeAndRepair 补换新', /st\.key !== want[\s\S]{0,200}swapClient\(/.test(probe));

const sat = section(INJECTOR, 'async function satinate(', 'async function syncSatellites(');
ok('satellite 更新就地换新', /st\.key !== want[\s\S]{0,600}satEval\(sat, p\.code/.test(sat));

// ── 3. repairReload 顶部守卫 ────────────────────────────────────────────────
const repair = section(INJECTOR, 'async function repairReload(', '// 登录 / 授权页判定');
ok('repairReload 存在', repair.length > 0);
const guardAt = repair.indexOf('跳过重载');
const reloadAt = repair.indexOf("send('Page.reload'");
ok('repairReload 顶部有主界面健康守卫', guardAt > 0 && guardAt < reloadAt, `guard=${guardAt} reload=${reloadAt}`);
ok('守卫条件 = 客户端已在且未被 CSP 挡', /now && now\.booted && !now\.blocked/.test(repair));
ok('守卫命中直接 return false', /跳过重载[\s\S]{0,200}return false;/.test(repair));

// ── 4. 载荷行为：旧 key 存活时新 key 就地换代 ───────────────────────────────
function makeSandbox() {
  const attrs = new Map();
  const docEl = {
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
  };
  const live = { style: false, entry: false };
  const doc = {
    documentElement: docEl,
    readyState: 'complete',
    body: null,
    getElementById(id) { return id === 'cwpe-style' && live.style ? { id } : null; },
    querySelector(sel) { return sel === '.cwpe-entry' && live.entry ? { sel } : null; },
    querySelectorAll() { return []; },
  };
  const win = { document: doc };
  const ctx = {
    window: win, document: doc, console,
    setTimeout: () => 0, setInterval: () => 0, clearTimeout: () => {}, clearInterval: () => {},
    fetch: () => Promise.reject(new Error('offline')),
  };
  vm.createContext(ctx);
  return { ctx, win, doc, attrs, live };
}
const SOURCE = (tag) => `
  window.__RUNS__ = (window.__RUNS__ || []).concat(${JSON.stringify(tag)});
  window.__CWPE_ACTIVE__ = true;
  window.__CWPE_BOOTED__ = true;
  window.__DISPOSED__ = window.__DISPOSED__ || [];
  window.__CWPE_DISPOSE__ = () => { window.__DISPOSED__.push(${JSON.stringify(tag)}); window.__CWPE_BOOTED__ = false; window.__CWPE_ACTIVE__ = false; };
`;

const s = makeSandbox();
// 第一代：k1
vm.runInContext(buildPayload(SOURCE('k1'), { assetKey: 'k1' }), s.ctx, { timeout: 5000 });
s.live.style = true; s.live.entry = true;   // 模拟 k1 已 boot 出样式与入口
ok('k1 注入后 booted', s.win.__CWPE_BOOTED__ === true && s.win.__CWPE_ASSET_KEY__ === 'k1');

// 升级：页面 k1 还活着，磁盘上是 k2 → 必须就地换新
s.win.__RUNS__ = [];
vm.runInContext(buildPayload(SOURCE('k2'), { assetKey: 'k2' }), s.ctx, { timeout: 5000 });
ok('k2 换代：旧实例被释放', Array.isArray(s.win.__DISPOSED__) && s.win.__DISPOSED__.includes('k1'), JSON.stringify(s.win.__DISPOSED__));
ok('k2 换代：新源码跑起来', Array.isArray(s.win.__RUNS__) && s.win.__RUNS__.includes('k2'));
ok('k2 换代：页面 key 变 k2', s.win.__CWPE_ASSET_KEY__ === 'k2' && s.attrs.get('data-cwpe-client') === 'k2');
ok('k2 换代：booted 由新客户端写回', s.win.__CWPE_BOOTED__ === true);

// 同一 key 已存活：重复注入必须跳过（不能再起一代）
s.win.__RUNS__ = [];
vm.runInContext(buildPayload(SOURCE('k2'), { assetKey: 'k2' }), s.ctx, { timeout: 5000 });
ok('同 key 存活时跳过重注', Array.isArray(s.win.__RUNS__) && s.win.__RUNS__.length === 0);

if (failures.length) {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
console.log(`\n${passed} passed, 0 failed`);
