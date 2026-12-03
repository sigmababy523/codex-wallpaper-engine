// catalog-guard.mjs —— 修补 Codex++ 写坏的模型目录。
//
// 背景：每次从 Codex++ 启动 Codex，它都会用网关的模型表重写
// ~/.codex/model-catalogs/codex-plus-gateway.json；普通 GO CODEX 组的
// additional_speed_tiers / service_tiers 会写成 [null, "fast"] / [null, {...}]。
// Codex 用 Rust 按 Vec<String> / Vec<ServiceTier> 反序列化，遇到 null 直接拒整个文件，
// 启动即弹「无法加载 ChatGPT 配置」，页面是黑的，壁纸自然也看不见。
//
// 这里盯着这个文件：写坏了就立刻把数组里的裸 null 摘掉。逐行删是为了只在必要时
// 动文件、且不改其它字段的排版；改完必须能 JSON.parse，否则回滚不写。
//
// 用法：node catalog-guard.mjs          （常驻，由 supervisor 拉起）
//      node catalog-guard.mjs --once   （修一次就退出）

import { readFileSync, writeFileSync, renameSync, watch, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, '..', 'catalog-guard.log');
const log = (m) => {
  const line = new Date().toISOString() + ' ' + m + '\n';
  try { appendFileSync(LOG, line); } catch { /* ignore */ }
};

const CATALOG_DIR = join(homedir(), '.codex', 'model-catalogs');
const TARGET = join(CATALOG_DIR, 'codex-plus-gateway.json');

// 只检查这两个数组：它们是 Catalog 里唯一被声明成「字符串/结构体列表」的字段，
// 其它 null（max_context_window、upgrade 之类）Codex 本来就接受。
const ARRAYS = ['additional_speed_tiers', 'service_tiers'];

function hasBareNull(model) {
  const hit = [];
  for (const k of ARRAYS) {
    const v = model && model[k];
    if (Array.isArray(v) && v.some((x) => x === null)) hit.push(k);
  }
  return hit;
}

function scan(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { return { parseFailed: true, bad: [] }; }
  const bad = [];
  for (const m of doc.models || []) {
    for (const k of hasBareNull(m)) bad.push(m.slug + '.' + k);
  }
  return { parseFailed: false, bad };
}

function repairOnce() {
  if (!existsSync(TARGET)) return 'missing';
  let text;
  try { text = readFileSync(TARGET, 'utf8'); } catch (e) { return 'read-failed: ' + e.message; }

  const before = scan(text);
  if (before.parseFailed) return 'parse-failed (left untouched)';
  if (!before.bad.length) return null; // 健康

  const crlf = text.includes('\r\n');
  const lines = text.split(/\r?\n/);
  const kept = lines.filter((l) => !/^\s*null,\s*$/.test(l));
  const out = kept.join(crlf ? '\r\n' : '\n');

  const after = scan(out);
  if (after.parseFailed || after.bad.length) return 'repair-would-fail (left untouched)';

  const tmp = TARGET + '.guard.tmp';
  try {
    writeFileSync(tmp, out, 'utf8');
    renameSync(tmp, TARGET);
  } catch (e) {
    return 'write-failed: ' + e.message;
  }
  return 'repaired ' + before.bad.join(', ') + ' (removed ' + (lines.length - kept.length) + ' null line(s))';
}

// ── once 模式 ──────────────────────────────────────────────────────────────
if (process.argv.includes('--once')) {
  const r = repairOnce();
  if (r && r !== 'missing') log(r);
  console.log(r || 'ok (nothing to do)');
  process.exit(0);
}

// ── 常驻模式 ───────────────────────────────────────────────────────────────
let stamp = '';
const stampOf = () => {
  try {
    const s = statSync(TARGET);
    return s.size + ':' + s.mtimeMs;
  } catch { return 'none'; }
};

let timer = 0;
function check(why) {
  const now = stampOf();
  if (now === stamp) return;
  stamp = now;
  const r = repairOnce();
  if (r && r !== 'missing') log(why + ' -> ' + r);
}

function kick(why) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => check(why), 150);
}

log('guard started, watching ' + TARGET);
check('startup');
try {
  watch(CATALOG_DIR, { persistent: true }, (_ev, file) => {
    if (!file || /codex-plus-gateway\.json/.test(String(file))) kick('watch');
  });
} catch (e) {
  log('watch unavailable: ' + e.message);
}
// fs.watch 在部分卷/编辑器原子替换下会漏事件，补一条低频轮询兜底。
setInterval(() => check('poll'), 1500);