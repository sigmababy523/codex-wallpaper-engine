// tools/verify-inject-payload.mjs —— 注入载荷的单测（不需要 Codex / 不需要 CDP）。
//
// 为什么要有它：载荷是把 140KB 客户端源码拼成一条表达式再交给 CDP。这类拼接一旦出错
// （转义、语法、换代没清干净），失败方式全是「页面里什么也没发生」，日志只剩一句
// ERR Failed to fetch —— 排查成本极高。这里用 vm 沙箱把每条约束钉住：
//   1. 拼出来的东西必须是合法脚本（不合法就整个静默失效）
//   2. 执行时先清上一代状态（含 __CWPE_CLIENT_LIVE__ 闸门），再把源码原地跑起来
//   3. 源码抛错必须落到 __CWPE_INJECT_ERROR__，不能冒泡（否则注入器只看到 timeout）
//   4. 载荷里不能出现 eval / new Function（页面 CSP 禁）
//   5. assetKey 走 JSON.stringify，含引号/反斜杠也不能破坏表达式
//
// 用法：node tools/verify-inject-payload.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildPayload, buildLegacyLoader } from '../server/inject-payload.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = join(HERE, '..', 'server', 'wallpaper-page.js');

let passed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); return; }
  failures.push(name + (detail ? ' — ' + detail : ''));
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}

/** 最小 DOM 桩：只覆盖载荷外壳真正用到的东西（querySelectorAll / remove）。 */
function makeSandbox() {
  const queried = [];
  const removed = [];
  const doc = {
    body: null,
    querySelectorAll(sel) {
      queried.push(sel);
      return [{ sel, remove() { removed.push(sel); } }];
    },
    getElementById() { return null; },
    querySelector() { return null; },
  };
  const win = { document: doc };
  const ctx = {
    window: win,
    document: doc,
    console,
    setTimeout: () => 0,
    setInterval: () => 0,
    clearTimeout: () => {},
    clearInterval: () => {},
    fetch: () => Promise.reject(new Error('offline')),
  };
  vm.createContext(ctx);
  return { ctx, queried, removed, win };
}

function run(ctx, code, timeout = 5000) {
  return new vm.Script(code).runInContext(ctx, { timeout });
}

// ── 1. 空源码要报错，不能拼出一条什么都干不了的表达式 ───────────────────────
let threw = false;
try { buildPayload(''); } catch { threw = true; }
ok('空源码 -> 抛错', threw);

// ── 2/3/4. 外壳语义：清状态 -> 跑源码 -> 摘旧节点 ───────────────────────────
const FAKE = `
window.__RUNS__ = (window.__RUNS__ || 0) + 1;
if (window.__CWPE_ACTIVE__) window.__ACTIVE_LEAK__ = true;
if (window.__CWPE_CLIENT_LIVE__) window.__LIVE_LEAK__ = true;
window.__CWPE_ACTIVE__ = true;
window.__CWPE_CLIENT_LIVE__ = true;
`;
const code = buildPayload(FAKE, { assetKey: 'k1' });
ok('拼出来的表达式可编译', (() => { try { new vm.Script(code); return true; } catch { return false; } })());

const s1 = makeSandbox();
run(s1.ctx, code);
ok('执行后写入 assetKey', s1.win.__CWPE_ASSET_KEY__ === 'k1', String(s1.win.__CWPE_ASSET_KEY__));
ok('执行后 booted=false（由客户端自己翻 true）', s1.win.__CWPE_BOOTED__ === false);
ok('源码被执行到', s1.win.__RUNS__ === 1, String(s1.win.__RUNS__));
ok('执行前清掉 __CWPE_ACTIVE__', s1.win.__ACTIVE_LEAK__ === undefined);
ok('重置选择器全覆盖', s1.queried.length === 7 && new Set(s1.queried).size === 7, JSON.stringify(s1.queried));
ok('旧节点被摘掉', s1.removed.length === 7, JSON.stringify(s1.removed));

// 同一页面再注入一次（换代/重注入）：不能因为上一代留下的 __CWPE_ACTIVE__ 而跳过
run(s1.ctx, code);
ok('二次注入仍会执行', s1.win.__RUNS__ === 2, String(s1.win.__RUNS__));
ok('二次注入不带旧 active 标记', s1.win.__ACTIVE_LEAK__ === undefined);
// 客户端源码自带 `if (window.__CWPE_CLIENT_LIVE__) throw already running` 闸门，
// 外壳不清这个标记的话，DOM 被摘掉后的重注入会直接抛错、永远起不来。
ok('二次注入不带旧 LIVE 标记', s1.win.__LIVE_LEAK__ === undefined);
ok('源码执行后 LIVE 由客户端自己置 true', s1.win.__CWPE_CLIENT_LIVE__ === true);

// ── 5. 源码抛错必须留痕，不冒泡 ────────────────────────────────────────────
const s2 = makeSandbox();
let escaped = null;
try { run(s2.ctx, buildPayload('throw new Error("boom-42")')); } catch (e) { escaped = e; }
ok('源码异常不冒泡', escaped === null, escaped && escaped.message);
ok('异常写进 __CWPE_INJECT_ERROR__', String(s2.win.__CWPE_INJECT_ERROR__).includes('boom-42'), String(s2.win.__CWPE_INJECT_ERROR__));

// ── 6. assetKey 转义：引号 / 反斜杠 / 尖括号都不能把表达式拆坏 ───────────────
const nasty = 'a"b\\c</script>\n';
const s3 = makeSandbox();
run(s3.ctx, buildPayload('window.__N__ = 1;', { assetKey: nasty }));
ok('assetKey 原样往返', s3.win.__CWPE_ASSET_KEY__ === nasty, JSON.stringify(s3.win.__CWPE_ASSET_KEY__));

// ── 7. 真客户端：包起来之后仍可编译，且不含 eval ────────────────────────────
const clientSrc = readFileSync(CLIENT, 'utf8');
const realCode = buildPayload(clientSrc, { assetKey: 'real' });
let realOk = true;
let realErr = '';
try { new vm.Script(realCode); } catch (e) { realOk = false; realErr = e.message; }
ok(`真客户端 (${clientSrc.length}B) 包起来可编译`, realOk, realErr);
ok('载荷不含 eval / new Function（页面 CSP 禁）', !/\beval\s*\(|new\s+Function\s*\(/.test(realCode));
ok('外壳占位已全部替换', !realCode.includes('${source}') && realCode.includes(clientSrc) && realCode.includes('const key = "real"'));

// ── 8. 兜底加载器也要能编译（只在读不到源码时才会用到） ─────────────────────
const legacy = buildLegacyLoader('http://127.0.0.1:9327');
let legacyOk = true;
let legacyErr = '';
try { new vm.Script(legacy); } catch (e) { legacyOk = false; legacyErr = e.message; }
ok('兜底加载器可编译', legacyOk, legacyErr);
ok('兜底加载器指向 client.js', legacy.includes('/wallpaper-engine/client.js'));

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log('  - ' + f);
  process.exitCode = 1;
}
