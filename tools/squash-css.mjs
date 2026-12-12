import fs from 'node:fs';

// 把 cssText() 里的模板字面量压缩成等价的紧凑 CSS：
// 只动字面量里的空白，不碰 ${...} 插值表达式。
const p = 'src/wallpaper-page.src.js';
let s = fs.readFileSync(p, 'utf8');

const startTag = 'function cssText() {';
const start = s.indexOf(startTag);
if (start < 0) throw new Error('cssText not found');
const tplStart = s.indexOf('return `', start);
if (tplStart < 0) throw new Error('return template not found');
let i = tplStart + 'return `'.length;
let end = -1;
let depth = 0;
for (; i < s.length; i++) {
  const ch = s[i];
  if (ch === '\\') { i++; continue; }
  if (ch === '$' && s[i + 1] === '{') { depth++; i++; continue; }
  if (ch === '}' && depth) { depth--; continue; }
  if (ch === '`' && depth === 0) { end = i; break; }
}
if (end < 0) throw new Error('template end not found');

const head = s.slice(0, tplStart + 'return `'.length);
const body = s.slice(tplStart + 'return `'.length, end);
const tail = s.slice(end);

// 1. 插值占位，避免压缩动到表达式
const exprs = [];
const masked = body.replace(/\$\{([^{}]*)\}/g, (m) => {
  exprs.push(m);
  return '\u0000' + (exprs.length - 1) + '\u0000';
});

// 2. 压空白（对占位安全：占位里没有空白）
let tight = masked
  .replace(/\r?\n\s*/g, '')
  .replace(/\s*([{};:,>])\s*/g, '$1')
  .replace(/\s*!\s*important/g, ' !important')
  .replace(/\s{2,}/g, ' ')
  .replace(/;}/g, '}');

// 3. 还原插值
tight = tight.replace(/\u0000(\d+)\u0000/g, (m, n) => exprs[Number(n)]);

if (tight.length >= body.length) {
  console.log('no gain', body.length, tight.length);
  process.exit(0);
}
fs.writeFileSync(p, head + tight + tail);
console.log('css', body.length, '->', tight.length, '(-' + (body.length - tight.length) + ') bytes(char)');