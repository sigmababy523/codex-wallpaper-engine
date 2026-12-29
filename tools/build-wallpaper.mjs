import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// 源码在 src/wallpaper-page.src.js，产物写到 server/wallpaper-page.js。
// 这样仓库里留可读源码，运行时加载的是压过体积的同一份逻辑。
const SRC = 'src/wallpaper-page.src.js';
const OUT = 'server/wallpaper-page.js';

// terser 解析顺序：显式环境变量 → 仓库根 devDependencies → 旧的本地缓存（data/_min）。
const TERSER_CANDIDATES = [
  process.env.TERSER_BIN || '',
  resolve('node_modules/terser/bin/terser'),
  resolve('data/_min/node_modules/terser/bin/terser'),
];
const TERSER = TERSER_CANDIDATES.find((p) => p && existsSync(p));
if (!TERSER) {
  console.error('[build-wallpaper] 找不到 terser。在仓库根目录执行 npm install（devDependencies 里有 terser），或设置 TERSER_BIN 指向 terser 的 bin。');
  process.exit(1);
}

execFileSync(
  process.execPath,
  [
    TERSER, SRC,
    '-c', 'passes=3,dead_code=true,drop_debugger=true,unused=true,join_vars=true,sequences=true,conditionals=true,collapse_vars=true,reduce_vars=true,booleans=true,evaluate=true,if_return=true,negate_iife=false,hoist_funs=true,hoist_vars=false',
    '-m',
    '--comments', 'false',
    '-o', OUT,
  ],
  { stdio: 'inherit' },
);

const a = statSync(SRC).size;
const b = statSync(OUT).size;
// 构建报告是开发产物：目录可能不存在（干净克隆），建了再写。
mkdirSync('data/_min', { recursive: true });
writeFileSync('data/_min/last-build.json', JSON.stringify({ src: a, out: b, ratio: +(b / a).toFixed(4) }, null, 2));
console.log('src', a, 'out', b, 'ratio', (b / a).toFixed(3));