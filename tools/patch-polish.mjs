import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');
const rep = (from, to, tag) => {
  if (!s.includes(from)) throw new Error('anchor missing: ' + tag);
  s = s.replace(from, to);
};

// 1. 动画中保留近似玻璃（矩形 + 圆角），不做逐帧重算，也不消失
rep(`      const plate0 = document.getElementById('cwpe-plate');
      if (plate0) plate0.style.display = 'none';
      return;`,
`      const plate0 = document.getElementById('cwpe-plate');
      if (plate0 && c.glass && !state.native) {
        plate0.style.display = '';
        plate0.style.clipPath = 'none';
        plate0.style.webkitClipPath = 'none';
        plate0.style.borderRadius = '0 0 ' + r + 'px 0';
        plate0.style.width = sw + 'px';
        plate0.style.height = h + 'px';
      }
      return;`, 'motion rect');

// 2. 删除按钮常显（半透明），悬停到封面时更亮
rep(`.cwpe-del{position: absolute !important;right: 6px !important;bottom: 6px !important;z-index: 4 !important;width: 22px !important;height: 22px !important;padding: 0 !important;border: 0 !important;border-radius: 6px !important;display: grid !important;place-items: center !important;background: rgba(8,8,12,.66) !important;color: #fff !important;cursor: pointer !important;opacity: 0 !important;transition: opacity 120ms ease, background 120ms ease !important;}`,
`.cwpe-del{position: absolute !important;right: 6px !important;bottom: 6px !important;z-index: 4 !important;width: 22px !important;height: 22px !important;padding: 0 !important;border: 0 !important;border-radius: 6px !important;display: grid !important;place-items: center !important;background: rgba(8,8,12,.52) !important;color: #fff !important;cursor: pointer !important;opacity: .62 !important;transition: opacity 120ms ease, background 120ms ease !important;}`,
'del always');

// 3. 回到顶部改成和原生按钮一致的方形圆角
rep(`  width: 34px !important;height: 34px !important;padding: 0 !important;border-radius: 50% !important;cursor: pointer !important;`,
`  width: 34px !important;height: 34px !important;padding: 0 !important;border-radius: 10px !important;cursor: pointer !important;`,
'totop radius');

fs.writeFileSync(p, s);
console.log('patched', s.length);