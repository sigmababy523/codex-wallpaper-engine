import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');
const a = "      it.addEventListener('click', () => selectWallpaper(w.id));";
const b = "      it.addEventListener('click', (ev) => {\n        if (ev.target.closest('button')) return;   // 星标/删除自己处理，不切壁纸\n        selectWallpaper(w.id);\n      });";
if (!s.includes(a)) throw new Error('item listener anchor missing');
s = s.replace(a, b);
fs.writeFileSync(p, s);
console.log('ok', s.length);