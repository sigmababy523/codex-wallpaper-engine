// tools/verify-reload-guard.mjs —— 注入器「重载前等首屏导航完成」的静态守卫测试。
//
// 为什么要有它：页面上「加载中断」的复查（Codex 打不开）很难在单测里复现，
// 但回归的源头只有一个——Page.reload 被放在 readyState 还在 loading 的时候发出去。
// 这里把源文件上的约束钉住：所有 Page.reload 之前必须经过 waitDocumentComplete /
// satellite 的 readyState 轮询，任何新增的裸 reload 都会失败。
//
// 用法：node tools/verify-reload-guard.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(HERE, '..', 'server', 'injector.mjs'), 'utf8');

let passed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); return; }
  failures.push(name + (detail ? ' — ' + detail : ''));
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}

const reloads = [...SRC.matchAll(/'Page\.reload'/g)].map((m) => m.index);
ok('恰好两处 Page.reload 调用（主窗口 + satellite）', reloads.length === 2, `实际 ${reloads.length} 处`);

const helper = SRC.indexOf('async function waitDocumentComplete');
ok('存在 waitDocumentComplete 守卫', helper > 0);
ok('守卫读取 document.readyState', /waitDocumentComplete[\s\S]*?document\.readyState/.test(SRC));

const mainCall = SRC.indexOf('const ready = await waitDocumentComplete()');
const mainReload = SRC.indexOf("send('Page.reload'");
ok('主窗口 reload 前调用 waitDocumentComplete', mainCall > 0 && mainCall < mainReload, `call=${mainCall} reload=${mainReload}`);
ok('守卫超时后跳过重载并交回探测循环', /if \(!ready\.ok\)[\s\S]{0,160}return false;/.test(SRC));

const satinateAt = SRC.indexOf('async function satinate');
const satBlock = satinateAt >= 0 ? SRC.slice(satinateAt) : '';
ok('satellite reload 前轮询 readyState 到 complete', /document\.readyState[\s\S]{0,420}Page\.reload/.test(satBlock));
ok('satellite 超时不重载', /跳过重载：首屏仍在加载/.test(satBlock));

if (failures.length) {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
console.log(`\n${passed} passed, 0 failed`);
