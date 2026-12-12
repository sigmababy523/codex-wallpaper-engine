import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');

// 动画中彻底不画玻璃（逐帧 clip+backdrop 重栅格化是卡顿主因），停稳后淡入一次
const from = `      const plate0 = document.getElementById('cwpe-plate');
      if (plate0 && c.glass && !state.native) {
        plate0.style.display = '';
        plate0.style.clipPath = 'none';
        plate0.style.webkitClipPath = 'none';
        plate0.style.borderRadius = '0 0 ' + r + 'px 0';
        plate0.style.width = sw + 'px';
        plate0.style.height = h + 'px';
      }
      return;`;
const to = `      const plate0 = document.getElementById('cwpe-plate');
      if (plate0) plate0.style.display = 'none';
      return;`;
if (!s.includes(from)) throw new Error('anchor motion plate block missing');
s = s.replace(from, to);

// 停稳后路径就位，从透明淡入，遮住那一次重栅格化
const a2 = `    const p = platePath(w, h, rTop, ch, sw, r, band, col);
    plate.style.clipPath = p;
    plate.style.webkitClipPath = p;`;
const b2 = `    const p = platePath(w, h, rTop, ch, sw, r, band, col);
    if (plate.style.display === 'none') {
      plate.style.opacity = '0';
      plate.style.display = '';
      requestAnimationFrame(function () { plate.style.opacity = '1'; });
    }
    plate.style.clipPath = p;
    plate.style.webkitClipPath = p;`;
if (!s.includes(a2)) throw new Error('anchor path apply missing');
s = s.replace(a2, b2);

// 淡入过渡
const a3 = `#cwpe-plate{position:absolute !important;`;
const b3 = `#cwpe-plate{transition: opacity 160ms ease !important;position:absolute !important;`;
if (!s.includes(a3)) throw new Error('anchor plate css missing');
s = s.replace(a3, b3);

fs.writeFileSync(p, s);
console.log('patched', s.length);