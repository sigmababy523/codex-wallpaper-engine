// 修复「UTF-8 被按 GBK 读、再按 UTF-8 写」造成的乱码（PowerShell 5.1 的 Set-Content
// 踩出来的经典事故）。Node 只有 GBK 解码器，没有编码器，这里自己建一张反查表：
// 把所有合法双字节组合解码一遍，得到「字符 → 原始字节」，再逐个字符编回去。
//
// 用法: node tools/fix-mojibake.mjs <file> [--write]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const file = process.argv[2];
const write = process.argv.includes('--write');
if (!file || !existsSync(file)) {
  console.log('用法: node tools/fix-mojibake.mjs <file> [--write]');
  process.exit(1);
}

const decoder = new TextDecoder('gbk', { fatal: false });
const enc = new Map(); // char -> [b0, b1]
for (let lead = 0x81; lead <= 0xfe; lead++) {
  for (let trail = 0x40; trail <= 0xfe; trail++) {
    if (trail === 0x7f) continue;
    const ch = decoder.decode(Uint8Array.from([lead, trail]));
    if (ch.length === 1 && ch !== '\uFFFD' && !enc.has(ch)) enc.set(ch, [lead, trail]);
  }
}

const raw = readFileSync(file);
const text = new TextDecoder('utf-8').decode(raw).replace(/^\uFEFF/, '');

const out = [];
const lossy = [];
for (const ch of text) {
  const code = ch.codePointAt(0);
  if (code < 0x80) { out.push(code); continue; }
  if (ch === '\r' || ch === '\n') { out.push(code); continue; }
  const pair = enc.get(ch);
  if (pair) { out.push(pair[0], pair[1]); continue; }
  lossy.push(`U+${code.toString(16).toUpperCase()} ${ch}`);
  // 无法映射：退回 UTF-8 字节，至少别把内容吃掉
  for (const b of Buffer.from(ch, 'utf8')) out.push(b);
}

const fixed = Uint8Array.from(out);
const decoded = new TextDecoder('utf-8').decode(fixed);
const mojibake = (decoded.match(/锛|鐨|涓€|鑹叉|鍚庣/g) || []).length;
const replacement = (decoded.match(/\uFFFD/g) || []).length;

console.log(`bytes ${raw.length} -> ${fixed.length}`);
console.log(`mojibake leftovers: ${mojibake}, U+FFFD: ${replacement}, unmappable chars: ${lossy.length}`);
if (lossy.length) console.log('unmappable sample:', lossy.slice(0, 10).join(' | '));
console.log('--- 前 6 行 ---');
console.log(decoded.split('\n').slice(0, 6).join('\n'));

if (write) {
  const target = file + '.fixed';
  writeFileSync(target, fixed);
  console.log('wrote', target);
}