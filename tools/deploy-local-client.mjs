import fs from 'node:fs';
import zlib from 'node:zlib';

const src = fs.readFileSync(new URL('../server/wallpaper-page.js', import.meta.url));
const dst = 'E:/CodexWallpaper/server/wallpaper-page.js.br';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
if (fs.existsSync(dst)) fs.copyFileSync(dst, `${dst}.bak-${stamp}`);
const out = zlib.brotliCompressSync(src, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
fs.writeFileSync(dst, out);
console.log('deployed', out.length, 'bak', stamp);
