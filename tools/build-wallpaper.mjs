import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';

// 源码在 src/wallpaper-page.src.js，产物写到 server/wallpaper-page.js。
// 这样仓库里留可读源码，运行时加载的是压过体积的同一份逻辑。
const SRC = 'src/wallpaper-page.src.js';
const OUT = 'server/wallpaper-page.js';
const TERSER = 'data/_min/node_modules/terser/bin/terser';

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
writeFileSync('data/_min/last-build.json', JSON.stringify({ src: a, out: b, ratio: +(b / a).toFixed(4) }, null, 2));
console.log('src', a, 'out', b, 'ratio', (b / a).toFixed(3));